"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Check,
  CheckSquare,
  FolderOpen,
  Layers,
  Loader2,
  Pause,
  Pencil,
  Play,
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  Trash2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import type {
  AiProvidersResponse,
  AvailableAiProviderOption,
  BatchImportItemDTO,
  BatchImportListResponse,
  BatchImportStatus,
  TargetExtractMode,
  Visibility,
} from "@/types/api";
import { VISIBILITIES } from "@/types/api";
import { api, errorMessage } from "@/hooks/api";
import { cn } from "@/lib/utils";
import { useAuth, FullScreenLoader } from "@/components/auth-provider";
import { useCategoryCatalog } from "@/components/category-catalog";
import { VISIBILITY_META } from "@/components/labels";
import {
  ForbiddenGate,
  LoginRequiredGate,
  SectionHero,
} from "@/components/studio";
import { UploadDisclaimer } from "@/components/upload-disclaimer";
import { useSectionDotFeedback } from "@/components/section-dot-field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/input";
import { LoadingImage } from "@/components/ui/loading-image";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";

const STATUS_TABS: Array<{ value: BatchImportStatus | "ALL"; label: string }> = [
  { value: "ALL", label: "全部" },
  { value: "PENDING", label: "待识图" },
  { value: "GENERATING", label: "生成中" },
  { value: "READY", label: "待发布" },
  { value: "FAILED", label: "失败" },
  { value: "PUBLISHED", label: "已入库" },
];

const STATUS_BADGE: Record<
  BatchImportStatus,
  { label: string; variant: "default" | "amber" | "success" | "danger" | "info" }
> = {
  PENDING: { label: "待识图", variant: "default" },
  GENERATING: { label: "生成中", variant: "info" },
  READY: { label: "待发布", variant: "amber" },
  FAILED: { label: "失败", variant: "danger" },
  PUBLISHED: { label: "已入库", variant: "success" },
};

const SUPPORTED_EXT_RE = /\.(png|jpe?g|webp|gif)$/i;
const STORAGE_PREFS_KEY = "refbox.batchPrefs.v1";

export function BatchWorkbench() {
  const { user, isAdmin, loading } = useAuth();
  if (loading) return <FullScreenLoader label="加载批量工作台…" />;
  if (!user) {
    return (
      <LoginRequiredGate
        title="批量暂存工作台"
        description="登录后可批量上传图片、AI 识图并审核入库。"
        next="/workbench/batch"
      />
    );
  }
  const canBatch = isAdmin || Boolean(user.permissions?.batchImport);
  if (!canBatch) {
    return <ForbiddenGate description="当前账号无批量导入权限，请联系管理员开启。" />;
  }
  return <BatchWorkbenchInner key={user.id} />;
}

function BatchWorkbenchInner() {
  const { user, isAdmin } = useAuth();
  const { categories, meta: categoryMeta } = useCategoryCatalog();

  const [statusFilter, setStatusFilter] = React.useState<BatchImportStatus | "ALL">("ALL");
  const [search, setSearch] = React.useState("");
  const [data, setData] = React.useState<BatchImportListResponse | null>(null);
  const [loadingList, setLoadingList] = React.useState(true);

  // Providers for AI captioning
  const [providers, setProviders] = React.useState<AvailableAiProviderOption[]>([]);
  const [providerId, setProviderId] = React.useState("");
  const [modelId, setModelId] = React.useState("");
  const [extractMode, setExtractMode] = React.useState<TargetExtractMode>("FULL");
  const [defaultCategory, setDefaultCategory] = React.useState("FULL");
  const [defaultVisibility, setDefaultVisibility] = React.useState<Visibility>("PRIVATE");
  const [concurrency, setConcurrency] = React.useState(2);
  const [extraInstruction, setExtraInstruction] = React.useState("");

  // Upload queue state
  const [dragging, setDragging] = React.useState(false);
  const [uploadProgress, setUploadProgress] = React.useState<{
    total: number;
    done: number;
    added: number;
    skippedDup: number;
    failed: number;
  } | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const folderInputRef = React.useRef<HTMLInputElement>(null);

  // AI generation queue state
  const [runningAi, setRunningAi] = React.useState(false);
  const [dotFeedback, signalDots] = useSectionDotFeedback();
  const [pausedAi, setPausedAi] = React.useState(false);
  const pausedRef = React.useRef(false);
  const cancelRunRef = React.useRef(false);

  // Selection & bulk actions
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(new Set());
  const [bulkCategory, setBulkCategory] = React.useState("");
  const [bulkVisibility, setBulkVisibility] = React.useState<string>("");
  const [bulkAddTags, setBulkAddTags] = React.useState("");
  const [bulkBusy, setBulkBusy] = React.useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = React.useState(false);

  // Single item editor
  const [editingItem, setEditingItem] = React.useState<BatchImportItemDTO | null>(null);

  const allowedVisibilities = React.useMemo(() => {
    if (isAdmin) return VISIBILITIES;
    return VISIBILITIES.filter((v) => {
      if (v === "PRIVATE") return Boolean(user?.permissions?.createPrivate);
      if (v === "AUTH_ONLY") return Boolean(user?.permissions?.publishAuthOnly);
      if (v === "PUBLIC") return Boolean(user?.permissions?.publishPublic);
      return false;
    });
  }, [isAdmin, user]);

  React.useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_PREFS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<{
          extractMode: TargetExtractMode;
          defaultCategory: string;
          defaultVisibility: Visibility;
          concurrency: number;
          extraInstruction: string;
        }>;
        if (parsed.extractMode) setExtractMode(parsed.extractMode);
        if (parsed.defaultCategory) setDefaultCategory(parsed.defaultCategory);
        if (parsed.defaultVisibility) setDefaultVisibility(parsed.defaultVisibility);
        if (typeof parsed.concurrency === "number") {
          setConcurrency(Math.min(4, Math.max(1, parsed.concurrency)));
        }
        if (typeof parsed.extraInstruction === "string") {
          setExtraInstruction(parsed.extraInstruction);
        }
      }
    } catch {
      /* ignore */
    }
  }, []);

  React.useEffect(() => {
    try {
      window.localStorage.setItem(
        STORAGE_PREFS_KEY,
        JSON.stringify({
          extractMode,
          defaultCategory,
          defaultVisibility,
          concurrency,
          extraInstruction,
        })
      );
    } catch {
      /* ignore */
    }
  }, [extractMode, defaultCategory, defaultVisibility, concurrency, extraInstruction]);

  const loadList = React.useCallback(async () => {
    setLoadingList(true);
    try {
      const qs = new URLSearchParams({
        status: statusFilter,
        pageSize: "120",
      });
      if (search.trim()) qs.set("q", search.trim());
      const res = await api<BatchImportListResponse>(`/api/batch/items?${qs}`);
      setData(res);
    } catch (err) {
      toast.error(errorMessage(err, "加载暂存队列失败"));
    } finally {
      setLoadingList(false);
    }
  }, [statusFilter, search]);

  React.useEffect(() => {
    void loadList();
  }, [loadList]);

  React.useEffect(() => {
    api<AiProvidersResponse>("/api/ai/providers?task=CHAT")
      .then((res) => {
        setProviders(res.available);
        if (res.available.length > 0) {
          const def = res.available.find((p) => p.isDefault) ?? res.available[0]!;
          setProviderId(def.id);
          setModelId(def.defaultModel || def.models[0] || "");
        }
      })
      .catch(() => {
        /* ignore */
      });
  }, []);

  const currentProvider = React.useMemo(
    () => providers.find((p) => p.id === providerId) ?? providers[0] ?? null,
    [providers, providerId]
  );

  const items = React.useMemo(() => data?.items ?? [], [data]);

  const handleFilesSelected = async (fileList: FileList | File[]) => {
    const candidates = Array.from(fileList).filter((f) => {
      if (f.type.startsWith("image/")) return true;
      return SUPPORTED_EXT_RE.test(f.name);
    });
    if (candidates.length === 0) {
      toast.error("未检测到支持的图片文件（PNG/JPEG/WebP/GIF）");
      return;
    }

    const batchId = `web-${Date.now().toString(36)}`;
    let done = 0;
    let added = 0;
    let skippedDup = 0;
    let failed = 0;
    setUploadProgress({
      total: candidates.length,
      done: 0,
      added: 0,
      skippedDup: 0,
      failed: 0,
    });

    const uploadQueue = [...candidates];
    const workerCount = Math.min(3, uploadQueue.length);

    const worker = async () => {
      while (uploadQueue.length > 0) {
        const file = uploadQueue.shift();
        if (!file) break;
        try {
          const form = new FormData();
          form.set("file", file);
          form.set("filename", file.name);
          const rel = (file as File & { webkitRelativePath?: string })
            .webkitRelativePath;
          if (rel) form.set("relativePath", rel);
          form.set("batchId", batchId);
          form.set("category", defaultCategory);
          form.set("visibility", defaultVisibility);
          form.set("extractMode", extractMode);

          const res = await api<{
            duplicate: boolean;
            item: BatchImportItemDTO | null;
          }>("/api/batch/items", {
            method: "POST",
            body: form,
          });
          if (res.duplicate) skippedDup += 1;
          else added += 1;
        } catch {
          failed += 1;
        } finally {
          done += 1;
          setUploadProgress({
            total: candidates.length,
            done,
            added,
            skippedDup,
            failed,
          });
        }
      }
    };

    await Promise.all(Array.from({ length: workerCount }, () => worker()));
    toast.success(
      `上传完成：新增 ${added} 项${skippedDup > 0 ? `，去重跳过 ${skippedDup} 项` : ""}${failed > 0 ? `，失败 ${failed} 项` : ""}`
    );
    setUploadProgress(null);
    signalDots(failed > 0 ? "error" : "success");
    await loadList();
  };

  const runAiQueue = async (targetIds: string[]) => {
    if (targetIds.length === 0) {
      toast.message("没有需要 AI 识图的条目");
      return;
    }
    if (providers.length === 0) {
      toast.error("请先在后台或个人中心配置对话/识图 AI 渠道");
      return;
    }

    setRunningAi(true);
    setPausedAi(false);
    pausedRef.current = false;
    cancelRunRef.current = false;

    const queue = [...targetIds];
    let okCount = 0;
    let errCount = 0;

    const waitWhilePaused = async () => {
      while (pausedRef.current && !cancelRunRef.current) {
        await new Promise((r) => setTimeout(r, 250));
      }
    };

    const worker = async () => {
      while (queue.length > 0 && !cancelRunRef.current) {
        await waitWhilePaused();
        if (cancelRunRef.current) break;
        const id = queue.shift();
        if (!id) break;

        setData((prev) =>
          prev
            ? {
                ...prev,
                items: prev.items.map((it) =>
                  it.id === id ? { ...it, status: "GENERATING" } : it
                ),
              }
            : prev
        );

        try {
          const res = await api<{ item: BatchImportItemDTO }>(
            `/api/batch/items/${encodeURIComponent(id)}/generate`,
            {
              method: "POST",
              json: {
                providerId: providerId || undefined,
                modelId: modelId || undefined,
                extractMode,
                extraInstruction: extraInstruction.trim() || undefined,
              },
            }
          );
          okCount += 1;
          setData((prev) =>
            prev
              ? {
                  ...prev,
                  items: prev.items.map((it) =>
                    it.id === id ? res.item : it
                  ),
                }
              : prev
          );
        } catch (err) {
          errCount += 1;
          const msg = errorMessage(err, "识图失败");
          setData((prev) =>
            prev
              ? {
                  ...prev,
                  items: prev.items.map((it) =>
                    it.id === id
                      ? { ...it, status: "FAILED", errorMessage: msg }
                      : it
                  ),
                }
              : prev
          );
        }
      }
    };

    await Promise.all(
      Array.from({ length: Math.min(concurrency, queue.length) }, () => worker())
    );

    setRunningAi(false);
    setPausedAi(false);
    pausedRef.current = false;
    toast.success(`批量识图结束：成功 ${okCount} 项，失败 ${errCount} 项`);
    if (!cancelRunRef.current) signalDots(errCount > 0 ? "error" : "success");
    await loadList();
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllVisible = () => {
    const visibleIds = items.filter((i) => i.status !== "PUBLISHED").map((i) => i.id);
    const allSelected =
      visibleIds.length > 0 && visibleIds.every((id) => selectedIds.has(id));
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(visibleIds));
    }
  };

  const applyBulkPatch = async (patch: {
    category?: string;
    visibility?: Visibility;
    isNsfw?: boolean;
    addTags?: string[];
  }) => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setBulkBusy(true);
    try {
      await api("/api/batch/items/bulk", {
        method: "POST",
        json: { action: "update", ids, ...patch },
      });
      toast.success(`已批量更新 ${ids.length} 项`);
      setBulkCategory("");
      setBulkVisibility("");
      setBulkAddTags("");
      await loadList();
    } catch (err) {
      toast.error(errorMessage(err, "批量更新失败"));
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkDelete = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setBulkBusy(true);
    try {
      const res = await api<{ deletedIds: string[]; cleanedMediaCount: number }>(
        "/api/batch/items/bulk",
        {
          method: "POST",
          json: { action: "delete", ids },
        }
      );
      toast.success(
        `已删除 ${res.deletedIds.length} 项（同步清理 ${res.cleanedMediaCount} 个孤立文件）`
      );
      setSelectedIds(new Set());
      await loadList();
    } catch (err) {
      toast.error(errorMessage(err, "删除失败"));
    } finally {
      setBulkBusy(false);
    }
  };

  const handlePublish = async (ids: string[]) => {
    if (ids.length === 0) return;
    setBulkBusy(true);
    try {
      const res = await api<{ publishedPromptIds: string[] }>(
        "/api/batch/items/publish",
        {
          method: "POST",
          json: { ids },
        }
      );
      toast.success(`已正式入库 ${res.publishedPromptIds.length} 条参考卡片`);
      setSelectedIds(new Set());
      await loadList();
    } catch (err) {
      toast.error(errorMessage(err, "发布失败"));
    } finally {
      setBulkBusy(false);
    }
  };

  const pendingIds = items
    .filter((i) => i.status === "PENDING")
    .map((i) => i.id);
  const failedIds = items
    .filter((i) => i.status === "FAILED")
    .map((i) => i.id);
  const readyIds = items
    .filter((i) => i.status === "READY")
    .map((i) => i.id);
  const selectedUnpublishedIds = Array.from(selectedIds).filter((id) =>
    items.some((i) => i.id === id && i.status !== "PUBLISHED")
  );

  return (
    <div className="flex w-full flex-1 flex-col bg-g0">
      <SectionHero
        number="02"
        dotsActive={Boolean(uploadProgress) || (runningAi && !pausedAi)}
        dotFeedback={dotFeedback}
        eyebrow="Batch Staging"
        eyebrowZh="批量审核工作台"
        title="批量上传、识图与审核入库。"
        stats={[
          { label: "队列总计", value: data?.counts.ALL ?? 0 },
          { label: "待识图", value: data?.counts.PENDING ?? 0 },
          { label: "待发布", value: data?.counts.READY ?? 0 },
          { label: "已入库", value: data?.counts.PUBLISHED ?? 0 },
        ]}
        actions={
          <div className="flex items-center gap-2">
            <Button asChild variant="secondary">
              <Link href="/workbench">
                <ArrowLeft className="size-4" />
                返回工作台
              </Link>
            </Button>
          </div>
        }
      />

      <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-5 p-6">
        {/* Top panel: Upload Zone + AI Config */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.15fr_1fr]">
          {/* Drag & Drop / Folder picker */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              if (e.dataTransfer.files?.length) {
                void handleFilesSelected(e.dataTransfer.files);
              }
            }}
            className={cn(
              "flex flex-col justify-between gap-4 border border-dashed p-5 transition-colors",
              dragging
                ? "border-accent bg-g2"
                : "border-line bg-g1"
            )}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="swiss-mono text-accent">01 / UPLOAD STAGING</div>
                <h2 className="mt-1 text-base font-bold text-fg">
                  拖拽多图或选择文件夹上传至暂存区
                </h2>
                <p className="mt-1 text-xs text-muted">
                  暂存图默认私有且不进入公开画廊，上传自动按 SHA-256 去重。
                </p>
                <UploadDisclaimer className="mt-2.5" />
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={Boolean(uploadProgress)}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload className="size-3.5" />
                  选择多图
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="primary"
                  disabled={Boolean(uploadProgress)}
                  onClick={() => folderInputRef.current?.click()}
                >
                  <FolderOpen className="size-3.5" />
                  选择文件夹
                </Button>
              </div>
            </div>

            {uploadProgress ? (
              <div className="border border-line bg-g0 p-3">
                <div className="flex items-center justify-between font-mono text-[11px] text-fg">
                  <span>
                    上传进度 {uploadProgress.done} / {uploadProgress.total}
                  </span>
                  <span>
                    新增 {uploadProgress.added} · 去重 {uploadProgress.skippedDup}
                    {uploadProgress.failed > 0 ? ` · 失败 ${uploadProgress.failed}` : ""}
                  </span>
                </div>
                <div className="mt-2 h-1 w-full bg-g3">
                  <div
                    className="h-full origin-left bg-accent transition-transform duration-150"
                    style={{
                      transform: `scaleX(${uploadProgress.done / Math.max(1, uploadProgress.total)})`,
                    }}
                  />
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between border border-line bg-g0 px-3 py-2 font-mono text-[11px] text-subtle">
                <span>PNG / JPEG / WebP / GIF · MAX 15MB</span>
                <span>ISOLATED // PRIVATE</span>
              </div>
            )}

            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) void handleFilesSelected(e.target.files);
                e.target.value = "";
              }}
            />
            <input
              ref={folderInputRef}
              type="file"
              multiple
              webkitdirectory=""
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) void handleFilesSelected(e.target.files);
                e.target.value = "";
              }}
            />
          </div>

          {/* AI Config & Queue Controls */}
          <div className="flex flex-col justify-between gap-3 border border-line bg-g1 p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="swiss-mono text-accent">02 / AI PIPELINE</div>
              <div className="flex items-center gap-1.5">
                {runningAi ? (
                  <>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        const next = !pausedRef.current;
                        pausedRef.current = next;
                        setPausedAi(next);
                      }}
                    >
                      {pausedAi ? (
                        <>
                          <Play className="size-3.5" />
                          继续
                        </>
                      ) : (
                        <>
                          <Pause className="size-3.5" />
                          暂停
                        </>
                      )}
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => {
                        cancelRunRef.current = true;
                        pausedRef.current = false;
                      }}
                    >
                      停止
                    </Button>
                  </>
                ) : (
                  <>
                    <Button
                      size="sm"
                      variant="primary"
                      disabled={pendingIds.length === 0}
                      onClick={() => void runAiQueue(pendingIds)}
                    >
                      <Sparkles className="size-3.5" />
                      开始识图 ({pendingIds.length})
                    </Button>
                    {failedIds.length > 0 && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => void runAiQueue(failedIds)}
                      >
                        <RotateCcw className="size-3.5" />
                        重试失败 ({failedIds.length})
                      </Button>
                    )}
                  </>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <Field label="AI 渠道" className="col-span-2">
                <Select
                  value={providerId}
                  onValueChange={(v) => {
                    setProviderId(v);
                    const p = providers.find((x) => x.id === v);
                    if (p) setModelId(p.defaultModel || p.models[0] || "");
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="选择识图渠道" />
                  </SelectTrigger>
                  <SelectContent>
                    {providers.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name} ({p.scope === "USER" ? "个人" : "共享"})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="模型" className="col-span-2">
                <Select value={modelId} onValueChange={setModelId}>
                  <SelectTrigger>
                    <SelectValue placeholder="默认模型" />
                  </SelectTrigger>
                  <SelectContent>
                    {(currentProvider?.models ?? []).map((m) => (
                      <SelectItem key={m} value={m}>
                        {m}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="提取模式">
                <Select
                  value={extractMode}
                  onValueChange={(v) => setExtractMode(v as TargetExtractMode)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="FULL">整图</SelectItem>
                    <SelectItem value="PERSON">人物</SelectItem>
                    <SelectItem value="OBJECT">物体</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field label="默认分类">
                <Select value={defaultCategory} onValueChange={setDefaultCategory}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {categories.map((c) => (
                      <SelectItem key={c.key} value={c.key}>
                        {c.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="默认可见性">
                <Select
                  value={defaultVisibility}
                  onValueChange={(v) => setDefaultVisibility(v as Visibility)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {allowedVisibilities.map((v) => (
                      <SelectItem key={v} value={v}>
                        {VISIBILITY_META[v].label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="并发数">
                <Select
                  value={String(concurrency)}
                  onValueChange={(v) => setConcurrency(Number(v) || 2)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="1">1 并发</SelectItem>
                    <SelectItem value="2">2 并发</SelectItem>
                    <SelectItem value="3">3 并发</SelectItem>
                    <SelectItem value="4">4 并发</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            </div>

            <Input
              value={extraInstruction}
              onChange={(e) => setExtraInstruction(e.target.value)}
              placeholder="附加识图指令（可选，如：重点描述服装材质与站姿）"
            />
          </div>
        </div>

        {/* Filter & Toolbar */}
        <div className="flex flex-col gap-3 border border-line bg-g1 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1">
              {STATUS_TABS.map((t) => {
                const active = statusFilter === t.value;
                const count = data?.counts[t.value] ?? 0;
                return (
                  <button
                    key={t.value}
                    type="button"
                    onClick={() => setStatusFilter(t.value)}
                    className={cn(
                      "inline-flex h-8 items-center gap-1.5 border px-2.5 font-mono text-[11px] uppercase transition-colors",
                      active
                        ? "border-accent bg-accent font-semibold text-black"
                        : "border-line bg-g0 text-muted hover:text-fg"
                    )}
                  >
                    <span>{t.label}</span>
                    <span className="tabular-nums opacity-80">{count}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="搜索文件名 / 标题 / 提示词…"
                className="h-8 w-52 text-xs"
              />
              <Button size="sm" variant="ghost" onClick={selectAllVisible}>
                <CheckSquare className="size-3.5" />
                全选未发布
              </Button>
              <Button size="sm" variant="secondary" onClick={() => void loadList()}>
                <RefreshCw className="size-3.5" />
                刷新
              </Button>
              {readyIds.length > 0 && (
                <Button
                  size="sm"
                  variant="primary"
                  loading={bulkBusy}
                  onClick={() => void handlePublish(readyIds)}
                >
                  <Send className="size-3.5" />
                  一键发布待发布 ({readyIds.length})
                </Button>
              )}
            </div>
          </div>

          {selectedUnpublishedIds.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
              <span className="swiss-mono text-accent">
                已选 {selectedUnpublishedIds.length} 项
              </span>
              <Button
                size="sm"
                variant="secondary"
                disabled={runningAi}
                onClick={() => void runAiQueue(selectedUnpublishedIds)}
              >
                <Sparkles className="size-3.5" />
                仅生成选中
              </Button>

              <Select
                value={bulkCategory}
                onValueChange={(v) => {
                  setBulkCategory(v);
                  void applyBulkPatch({ category: v });
                }}
              >
                <SelectTrigger className="h-8 w-32 text-xs">
                  <SelectValue placeholder="批量改分类" />
                </SelectTrigger>
                <SelectContent>
                  {categories.map((c) => (
                    <SelectItem key={c.key} value={c.key}>
                      {c.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select
                value={bulkVisibility}
                onValueChange={(v) => {
                  setBulkVisibility(v);
                  void applyBulkPatch({ visibility: v as Visibility });
                }}
              >
                <SelectTrigger className="h-8 w-32 text-xs">
                  <SelectValue placeholder="批量改可见性" />
                </SelectTrigger>
                <SelectContent>
                  {allowedVisibilities.map((v) => (
                    <SelectItem key={v} value={v}>
                      {VISIBILITY_META[v].label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <div className="flex items-center gap-1">
                <Input
                  value={bulkAddTags}
                  onChange={(e) => setBulkAddTags(e.target.value)}
                  placeholder="批量加标签（逗号分隔）"
                  className="h-8 w-40 text-xs"
                />
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!bulkAddTags.trim() || bulkBusy}
                  onClick={() =>
                    void applyBulkPatch({
                      addTags: bulkAddTags
                        .split(/[,，]/)
                        .map((s) => s.trim())
                        .filter(Boolean),
                    })
                  }
                >
                  加标签
                </Button>
              </div>

              <Button
                size="sm"
                variant="secondary"
                disabled={bulkBusy}
                onClick={() => void applyBulkPatch({ isNsfw: true })}
              >
                标为 NSFW
              </Button>

              <Button
                size="sm"
                variant="primary"
                loading={bulkBusy}
                onClick={() => void handlePublish(selectedUnpublishedIds)}
              >
                <Send className="size-3.5" />
                发布选中
              </Button>

              <Button
                size="sm"
                variant="danger"
                disabled={bulkBusy}
                onClick={() => setConfirmDeleteOpen(true)}
              >
                <Trash2 className="size-3.5" />
                丢弃选中
              </Button>
            </div>
          )}
        </div>

        {/* Grid */}
        {loadingList && !data ? (
          <div className="flex min-h-48 items-center justify-center border border-line bg-g1">
            <Loader2 className="size-5 animate-spin text-accent" />
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 border border-dashed border-line bg-g1 py-16 text-center">
            <Layers className="size-6 text-accent" />
            <p className="text-sm text-fg">暂存队列为空</p>
            <p className="text-xs text-muted">
              上传本地图片或使用外部同步工具推入草稿后，将在此集中审核。
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-0 border-t border-l border-line sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {items.map((item) => {
              const checked = selectedIds.has(item.id);
              const badge = STATUS_BADGE[item.status];
              const isPublished = item.status === "PUBLISHED";
              return (
                <div
                  key={item.id}
                  className={cn(
                    "flex flex-col border-r border-b border-line bg-g1",
                    checked && "outline outline-2 -outline-offset-2 outline-accent"
                  )}
                >
                  <div className="relative aspect-[4/3] w-full overflow-hidden bg-g0">
                    {item.media && (
                      <LoadingImage
                        src={item.media.thumbUrl}
                        alt={item.title || item.originalFilename}
                        imageClassName="object-cover"
                        loading="lazy"
                        compact
                      />
                    )}
                    <div className="absolute top-2 left-2 flex items-center gap-1.5">
                      {!isPublished && (
                        <button
                          type="button"
                          onClick={() => toggleSelect(item.id)}
                          aria-label="选择条目"
                          className="flex size-6 items-center justify-center border border-line bg-g0/90 text-fg hover:border-accent"
                        >
                          {checked ? (
                            <Check className="size-3.5 text-accent" />
                          ) : (
                            <Square className="size-3.5 text-muted" />
                          )}
                        </button>
                      )}
                      <Badge variant={badge.variant} size="sm">
                        {badge.label}
                      </Badge>
                    </div>
                    <div className="absolute top-2 right-2 flex items-center gap-1">
                      {item.isNsfw && (
                        <Badge variant="danger" size="sm">
                          NSFW
                        </Badge>
                      )}
                      <Badge variant="default" size="sm">
                        {categoryMeta(item.category).zh}
                      </Badge>
                    </div>
                  </div>

                  <div className="flex flex-1 flex-col justify-between gap-3 p-3.5">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="line-clamp-1 text-sm font-semibold text-fg">
                          {item.title || item.originalFilename}
                        </h3>
                        <span className="shrink-0 font-mono text-[10px] text-muted">
                          {VISIBILITY_META[item.visibility].label}
                        </span>
                      </div>
                      <p className="mt-1 line-clamp-2 text-xs text-muted">
                        {item.promptZh || item.promptEn || item.errorMessage || item.originalFilename}
                      </p>
                      {item.tags.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1">
                          {item.tags.slice(0, 5).map((t) => (
                            <span
                              key={t}
                              className="border border-line bg-g0 px-1.5 py-0.5 font-mono text-[10px] text-muted"
                            >
                              #{t}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-1.5 border-t border-line pt-2.5">
                      {isPublished ? (
                        <span className="font-mono text-[11px] text-emerald-300">
                          已发布 · {item.publishedPromptId?.slice(0, 8)}
                        </span>
                      ) : (
                        <>
                          <div className="flex items-center gap-1">
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 px-2 text-xs"
                              onClick={() => setEditingItem(item)}
                            >
                              <Pencil className="size-3" />
                              编辑
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 px-2 text-xs"
                              disabled={runningAi}
                              onClick={() => void runAiQueue([item.id])}
                            >
                              <Sparkles className="size-3" />
                              识图
                            </Button>
                          </div>
                          <Button
                            size="sm"
                            variant="primary"
                            className="h-7 px-2.5 text-xs"
                            disabled={!item.promptZh.trim() && !item.promptEn.trim()}
                            onClick={() => void handlePublish([item.id])}
                          >
                            发布
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <BatchItemEditDialog
        item={editingItem}
        categories={categories}
        allowedVisibilities={allowedVisibilities}
        onClose={() => setEditingItem(null)}
        onSaved={(updated) => {
          setData((prev) =>
            prev
              ? {
                  ...prev,
                  items: prev.items.map((x) =>
                    x.id === updated.id ? updated : x
                  ),
                }
              : prev
          );
          setEditingItem(null);
        }}
      />

      <ConfirmDialog
        open={confirmDeleteOpen}
        onOpenChange={setConfirmDeleteOpen}
        title={`丢弃选中的 ${selectedUnpublishedIds.length} 条草稿？`}
        description="将同步删除未被引用的原图与缩略图缓存。"
        confirmLabel="确认丢弃"
        onConfirm={handleBulkDelete}
      />
    </div>
  );
}

function BatchItemEditDialog({
  item,
  categories,
  allowedVisibilities,
  onClose,
  onSaved,
}: {
  item: BatchImportItemDTO | null;
  categories: Array<{ key: string; label: string }>;
  allowedVisibilities: readonly Visibility[];
  onClose: () => void;
  onSaved: (updated: BatchImportItemDTO) => void;
}) {
  const [title, setTitle] = React.useState("");
  const [category, setCategory] = React.useState("FULL");
  const [visibility, setVisibility] = React.useState<Visibility>("PRIVATE");
  const [promptZh, setPromptZh] = React.useState("");
  const [promptEn, setPromptEn] = React.useState("");
  const [negativePrompt, setNegativePrompt] = React.useState("");
  const [tagsText, setTagsText] = React.useState("");
  const [isNsfw, setIsNsfw] = React.useState(false);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (!item) return;
    setTitle(item.title);
    setCategory(item.category);
    setVisibility(item.visibility);
    setPromptZh(item.promptZh);
    setPromptEn(item.promptEn);
    setNegativePrompt(item.negativePrompt);
    setTagsText(item.tags.join(", "));
    setIsNsfw(item.isNsfw);
  }, [item]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!item) return;
    setSaving(true);
    try {
      const tags = tagsText
        .split(/[,，\n]/)
        .map((s) => s.trim().replace(/^#+/, ""))
        .filter(Boolean);
      const res = await api<{ item: BatchImportItemDTO }>(
        `/api/batch/items/${encodeURIComponent(item.id)}`,
        {
          method: "PATCH",
          json: {
            title,
            category,
            visibility,
            promptZh,
            promptEn,
            negativePrompt,
            tags,
            isNsfw,
          },
        }
      );
      toast.success("草稿已保存");
      onSaved(res.item);
    } catch (err) {
      toast.error(errorMessage(err, "保存失败"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={Boolean(item)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>编辑暂存草稿</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSave} className="flex min-h-0 flex-1 flex-col">
          <DialogBody className="flex flex-col gap-4">
            <Field label="标题" required>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </Field>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="分类">
                <Select value={category} onValueChange={setCategory}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {categories.map((c) => (
                      <SelectItem key={c.key} value={c.key}>
                        {c.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="可见性">
                <Select
                  value={visibility}
                  onValueChange={(v) => setVisibility(v as Visibility)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {allowedVisibilities.map((v) => (
                      <SelectItem key={v} value={v}>
                        {VISIBILITY_META[v].label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>
            <Field label="中文提示词">
              <Textarea
                rows={3}
                value={promptZh}
                onChange={(e) => setPromptZh(e.target.value)}
              />
            </Field>
            <Field label="English Prompt">
              <Textarea
                rows={3}
                value={promptEn}
                onChange={(e) => setPromptEn(e.target.value)}
              />
            </Field>
            <Field label="负面提示词">
              <Input
                value={negativePrompt}
                onChange={(e) => setNegativePrompt(e.target.value)}
              />
            </Field>
            <Field label="标签（逗号分隔）">
              <Input
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
              />
            </Field>
            <div className="flex items-center justify-between border border-line bg-g0 px-3.5 py-2.5">
              <span className="text-xs text-fg">标记 NSFW</span>
              <Switch checked={isNsfw} onCheckedChange={setIsNsfw} />
            </div>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              取消
            </Button>
            <Button type="submit" variant="primary" loading={saving}>
              保存草稿
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
