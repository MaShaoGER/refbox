"use client";

import * as React from "react";
import { LoadingImage } from "@/components/ui/loading-image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Columns2,
  Copy,
  Download,
  ExternalLink,
  History,
  ImageIcon,
  Languages,
  Layers,
  Loader2,
  Maximize2,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Tag,
  Trash2,
  Wand2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import type {
  AiAssistAction,
  AiAssistResponse,
  AiProvidersResponse,
  AvailableAiProviderOption,
  GenerateImageResponse,
  GenerationJobDTO,
  GenerationJobsListResponse,
  GenerationMode,
  MediaAssetDTO,
  PromptCategory,
  PromptItemDTO,
  UserQuotaSummary,
} from "@/types/api";
import { api, errorMessage } from "@/hooks/api";
import {
  buildAutoBasePromptLine,
  getReferenceRolePreset,
  REFERENCE_ROLE_PRESETS,
} from "@/lib/ai/reference-presets";
import { useAuth, FullScreenLoader } from "@/components/auth-provider";
import { copyText, formatRelative } from "@/components/labels";
import { LoginRequiredGate, PageHeader } from "@/components/studio";
import { openCreateReferenceWithDraft } from "@/components/gallery/events";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { BeforeAfterSlider } from "./before-after-slider";
import { ReferencePickerModal } from "./reference-picker-modal";

const MAX_FRAGMENTS = 12;
const MAX_REFERENCE_IMAGES = 8;
const ASPECT_OPTIONS = ["1:1", "3:4", "4:3", "9:16", "16:9"] as const;

const EDIT_QUICK_CHIPS = [
  "改为暖色调棚拍逆光，增强胶片颗粒感",
  "将背景替换为极简水泥摄影棚，保留人物与穿搭",
  "把服装面料质感升级为高级羊绒，细节更清晰",
  "调整为电影感冷暖对比色调，浅景深虚化背景",
];

const MODE_LABELS: Record<GenerationMode, string> = {
  COMPOSE: "多图融合",
  TEXT2IMG: "纯文生图",
  EDIT: "原图精修",
};

interface WorkbenchFragment {
  uid: string;
  roleKey: string;
  roleLabel: string;
  detail: string;
  media?: MediaAssetDTO | null;
  mediaLabel?: string;
  promptId?: string | null;
}

interface PickerRequest {
  targetUid: string;
  roleKey: string;
  roleLabel: string;
  defaultCategory: PromptCategory | "ALL" | "NONE";
}

function makeUid(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function composeFinalPrompt(
  fragments: WorkbenchFragment[],
  scenePrompt: string
): string {
  const roleCounts = new Map<string, number>();
  const lines: string[] = [];

  for (const frag of fragments) {
    const mapKey = `${frag.roleKey}::${frag.roleLabel}`;
    const count = (roleCounts.get(mapKey) ?? 0) + 1;
    roleCounts.set(mapKey, count);

    const detail = frag.detail.trim();
    if (detail) {
      if (detail.startsWith("【")) {
        lines.push(detail);
      } else {
        const tag =
          count > 1 ? `【${frag.roleLabel} #${count}】` : `【${frag.roleLabel}】`;
        lines.push(`${tag}${detail}`);
      }
    } else if (frag.media) {
      lines.push(buildAutoBasePromptLine(frag.roleKey, frag.roleLabel, count));
    }
  }

  const trimmedScene = scenePrompt.trim();
  if (trimmedScene) {
    lines.push(trimmedScene);
  }
  return lines.join("\n");
}

export function WorkbenchView() {
  const { user, loading: authLoading, isAdmin } = useAuth();
  const searchParams = useSearchParams();
  const loadPromptId = searchParams.get("loadPromptId");
  const requestedMode = searchParams.get("mode");

  const [providers, setProviders] = React.useState<AvailableAiProviderOption[]>(
    []
  );
  const [quota, setQuota] = React.useState<UserQuotaSummary | null>(null);
  const [providersLoaded, setProvidersLoaded] = React.useState(false);

  const [providerId, setProviderId] = React.useState("");
  const [modelId, setModelId] = React.useState("");

  // Modular prompt fragments (with optional reference image, 0..12)
  const [fragments, setFragments] = React.useState<WorkbenchFragment[]>([]);
  const [expandedUid, setExpandedUid] = React.useState<string | null>(null);
  const [customRoleInput, setCustomRoleInput] = React.useState("");
  const [editingRoleUid, setEditingRoleUid] = React.useState<string | null>(null);
  const [editingRoleText, setEditingRoleText] = React.useState("");

  // Overall scene prompt + params
  const [prompt, setPrompt] = React.useState("");
  const [negativePrompt, setNegativePrompt] = React.useState("");
  const [showNegative, setShowNegative] = React.useState(false);
  const [aspectRatio, setAspectRatio] = React.useState<string>("3:4");

  const [pickerReq, setPickerReq] = React.useState<PickerRequest | null>(null);
  const [generating, setGenerating] = React.useState(false);
  const [elapsedSec, setElapsedSec] = React.useState(0);
  const [assistBusy, setAssistBusy] = React.useState<AiAssistAction | null>(
    null
  );

  // Canvas & History
  const [jobs, setJobs] = React.useState<GenerationJobDTO[]>([]);
  const [activeJob, setActiveJob] = React.useState<GenerationJobDTO | null>(
    null
  );
  const [viewMode, setViewMode] = React.useState<"single" | "compare">("compare");
  const [compareIdx, setCompareIdx] = React.useState(0);
  const [copiedPrompt, setCopiedPrompt] = React.useState(false);

  const attachedImageFragments = React.useMemo(
    () =>
      fragments.filter(
        (f): f is WorkbenchFragment & { media: MediaAssetDTO } => Boolean(f.media)
      ),
    [fragments]
  );
  const hasSourceImage = attachedImageFragments.some(
    (f) => f.roleKey === "source"
  );
  const hasSourceFragment = fragments.some((f) => f.roleKey === "source");
  const inferredMode: GenerationMode = hasSourceImage
    ? "EDIT"
    : attachedImageFragments.length > 0
      ? "COMPOSE"
      : "TEXT2IMG";

  const finalPrompt = React.useMemo(
    () => composeFinalPrompt(fragments, prompt),
    [fragments, prompt]
  );
  const activeFragmentPromptCount = React.useMemo(
    () => fragments.filter((f) => Boolean(f.detail.trim() || f.media)).length,
    [fragments]
  );

  // Timer during generation
  React.useEffect(() => {
    if (!generating) {
      setElapsedSec(0);
      return;
    }
    const id = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [generating]);

  const loadProviders = React.useCallback(async () => {
    try {
      const res = await api<AiProvidersResponse>("/api/ai/providers?capability=IMAGE");
      setProviders(res.available);
      setQuota(res.quota);
      if (res.available.length > 0) {
        const preferred =
          res.available.find(
            (p) => p.scope === "USER" && p.capability === "IMAGE" && p.isDefault
          ) ??
          res.available.find((p) => p.scope === "USER" && p.capability === "IMAGE") ??
          res.available.find((p) => p.scope === "USER" && p.isDefault) ??
          res.available.find((p) => p.scope === "USER") ??
          res.available.find((p) => p.capability === "IMAGE" && p.isDefault) ??
          res.available.find((p) => p.capability === "IMAGE") ??
          res.available.find((p) => p.isDefault) ??
          res.available[0];
        setProviderId((prev) =>
          prev && res.available.some((a) => a.id === prev) ? prev : preferred.id
        );
      }
    } catch {
      // non-blocking
    } finally {
      setProvidersLoaded(true);
    }
  }, []);

  const loadJobs = React.useCallback(
    async (options?: { autoSelect?: boolean }) => {
      try {
        const res = await api<GenerationJobsListResponse>(
          "/api/ai/jobs?page=1&pageSize=20"
        );
        setJobs(res.items);
        if (options?.autoSelect) {
          setActiveJob((prev) => {
            if (prev) return prev;
            return (
              res.items.find((j) => j.status === "SUCCEEDED" && j.outputMedia) ??
              res.items[0] ??
              null
            );
          });
        }
      } catch {
        // non-blocking
      }
    },
    []
  );

  React.useEffect(() => {
    if (!user) return;
    void loadProviders();
    void loadJobs({ autoSelect: true });
  }, [user, loadProviders, loadJobs]);

  const selectedProvider = React.useMemo(
    () => providers.find((p) => p.id === providerId) ?? null,
    [providers, providerId]
  );

  React.useEffect(() => {
    if (!selectedProvider) {
      setModelId("");
      return;
    }
    if (!modelId || !selectedProvider.models.includes(modelId)) {
      setModelId(
        selectedProvider.defaultModel ?? selectedProvider.models[0] ?? ""
      );
    }
  }, [selectedProvider, modelId]);

  // Load reference from ?loadPromptId=<id>&mode=edit
  const loadedIdRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!user || !loadPromptId) return;
    const loadKey = `${loadPromptId}:${requestedMode ?? ""}`;
    if (loadedIdRef.current === loadKey) return;
    loadedIdRef.current = loadKey;

    api<{ item: PromptItemDTO }>(`/api/prompts/${encodeURIComponent(loadPromptId)}`)
      .then(({ item }) => {
        const combinedPrompt = item.promptEn || item.promptZh || "";
        if (item.coverMedia) {
          const roleKey =
            requestedMode === "edit"
              ? "source"
              : item.category === "SUBJECT"
                ? "subject"
                : item.category === "EXPRESSION"
                  ? "expression"
                  : item.category === "HAIR"
                    ? "hair_makeup"
                    : item.category === "POSE"
                      ? "pose"
                      : item.category === "OUTFIT"
                        ? "outfit"
                        : item.category === "SCENE"
                          ? "scene"
                          : "pose";
          const preset = getReferenceRolePreset(roleKey);
          const roleLabel = preset?.label ?? "参考";
          const uid = makeUid();

          setFragments((prev) => {
            if (prev.length >= MAX_FRAGMENTS) return prev;
            const nextItem: WorkbenchFragment = {
              uid,
              roleKey,
              roleLabel,
              detail: requestedMode !== "edit" ? combinedPrompt : "",
              media: item.coverMedia!,
              mediaLabel: item.title,
              promptId: item.id,
            };
            return [...prev, nextItem];
          });
          setExpandedUid(uid);
        } else if (requestedMode !== "edit" && combinedPrompt) {
          setPrompt((prev) =>
            prev.trim() ? `${prev.trim()}\n${combinedPrompt}` : combinedPrompt
          );
        }

        if (item.negativePrompt) setNegativePrompt(item.negativePrompt);
        if (
          item.aspectRatio &&
          (ASPECT_OPTIONS as readonly string[]).includes(item.aspectRatio)
        ) {
          setAspectRatio(item.aspectRatio);
        }
        toast.success(`已将「${item.title}」载入工作台`);
      })
      .catch(() => {
        /* ignore invalid prompt id */
      });
  }, [user, loadPromptId, requestedMode]);

  React.useEffect(() => {
    setCompareIdx(0);
  }, [activeJob?.id]);

  if (authLoading) return <FullScreenLoader label="加载生图工作台…" />;
  if (!user) {
    return (
      <LoginRequiredGate
        title="AI 生图工作台"
        description="登录后即可组合标签式提示词片段与可选参考图，配合画面提示词完成生成、改图与前后对比。"
        next="/workbench"
      />
    );
  }

  const addFragment = (roleKey: string, roleLabel: string) => {
    if (fragments.length >= MAX_FRAGMENTS) {
      toast.message(`最多同时添加 ${MAX_FRAGMENTS} 个提示词片段`);
      return;
    }
    const uid = makeUid();
    setFragments((prev) => [
      ...prev,
      {
        uid,
        roleKey,
        roleLabel,
        detail: "",
        media: null,
      },
    ]);
    setExpandedUid(uid);
  };

  const handleAddCustomRole = () => {
    const clean = customRoleInput.trim();
    if (!clean) {
      toast.message("请先输入自定义标签名称，例如：道具、配饰、背景");
      return;
    }
    if (clean.length > 20) {
      toast.error("片段标签最多 20 个字");
      return;
    }
    const matchedPreset = REFERENCE_ROLE_PRESETS.find(
      (p) => p.label === clean || p.key === clean.toLowerCase()
    );
    setCustomRoleInput("");
    addFragment(matchedPreset?.key ?? "custom", matchedPreset?.label ?? clean);
  };

  const openFragmentImagePicker = (frag: WorkbenchFragment) => {
    if (!frag.media && attachedImageFragments.length >= MAX_REFERENCE_IMAGES) {
      toast.message(`最多同时挂载 ${MAX_REFERENCE_IMAGES} 张参考图`);
      return;
    }
    const preset = getReferenceRolePreset(frag.roleKey);
    setPickerReq({
      targetUid: frag.uid,
      roleKey: frag.roleKey,
      roleLabel: frag.roleLabel,
      defaultCategory: preset?.defaultCategory ?? "NONE",
    });
  };

  const attachReferenceMedia = (
    media: MediaAssetDTO,
    mediaLabel: string,
    promptId?: string | null,
    itemPrompt?: string
  ) => {
    if (!pickerReq) return;
    setFragments((prev) =>
      prev.map((frag) => {
        if (frag.uid !== pickerReq.targetUid) return frag;
        const nextDetail =
          frag.detail.trim() || !itemPrompt?.trim()
            ? frag.detail
            : itemPrompt.trim();
        return {
          ...frag,
          media,
          mediaLabel,
          promptId: promptId ?? null,
          detail: nextDetail,
        };
      })
    );
  };

  const handleAssist = async (action: AiAssistAction) => {
    const firstMedia = attachedImageFragments[0]?.media.id;
    if (action === "caption" && !firstMedia) {
      toast.error("请先为至少一个片段添加参考图再反推");
      return;
    }
    const sourceText = prompt.trim() || finalPrompt.trim();
    if (action !== "caption" && !sourceText) {
      toast.error("请先在片段或画面提示词中输入灵感或草稿");
      return;
    }

    setAssistBusy(action);
    try {
      const res = await api<AiAssistResponse>("/api/ai/assist", {
        method: "POST",
        json: {
          action,
          prompt: action === "caption" ? prompt.trim() || undefined : sourceText,
          mediaId: action === "caption" ? firstMedia : undefined,
        },
      });
      if (action === "translate") {
        const hasChinese = /[\u4e00-\u9fa5]/.test(sourceText);
        setPrompt(
          hasChinese
            ? res.promptEn || res.promptZh
            : res.promptZh || res.promptEn
        );
        toast.success(`已完成互译 (${res.modelId})`);
      } else {
        setPrompt(res.promptEn || res.promptZh);
        if (res.negativePrompt && !negativePrompt.trim()) {
          setNegativePrompt(res.negativePrompt);
        }
        toast.success(
          action === "caption"
            ? `已反推生成提示词 (${res.modelId})`
            : `已润色并扩写提示词 (${res.modelId})`
        );
      }
    } catch (err) {
      toast.error(errorMessage(err, "AI 辅助调用失败"));
    } finally {
      setAssistBusy(null);
    }
  };

  const handleGenerate = async () => {
    if (!providerId) {
      toast.error("请先配置并选择一个可用的 AI 生图渠道");
      return;
    }
    if (!finalPrompt.trim()) {
      toast.error("请先填写画面提示词或任意片段内容");
      return;
    }

    setGenerating(true);
    try {
      const res = await api<GenerateImageResponse>("/api/ai/generate", {
        method: "POST",
        json: {
          providerId,
          modelId: modelId || undefined,
          mode: inferredMode,
          prompt: finalPrompt,
          negativePrompt: negativePrompt.trim(),
          aspectRatio,
          references: attachedImageFragments.map((f) => ({
            mediaId: f.media.id,
            roleKey: f.roleKey,
            roleLabel: f.roleLabel,
            label: f.mediaLabel || f.detail.trim() || f.roleLabel,
            promptId: f.promptId ?? null,
          })),
        },
      });
      setQuota(res.quota);
      setActiveJob(res.job);
      setJobs((prev) => [res.job, ...prev.filter((j) => j.id !== res.job.id)]);
      setViewMode(res.job.references.length > 0 ? "compare" : "single");
      toast.success(
        `生图完成${res.job.durationMs ? ` (${(res.job.durationMs / 1000).toFixed(1)}s)` : ""}`
      );
    } catch (err) {
      toast.error(errorMessage(err, "生图请求失败"));
      void loadJobs();
    } finally {
      setGenerating(false);
    }
  };

  const handleContinueEdit = (job: GenerationJobDTO) => {
    if (!job.outputMedia) return;
    const uid = makeUid();
    const nextFrag: WorkbenchFragment = {
      uid,
      roleKey: "source",
      roleLabel: "基准原图",
      detail: buildAutoBasePromptLine("source", "基准原图", 1),
      media: job.outputMedia,
      mediaLabel: `成图 #${job.id.slice(0, 6)}`,
    };
    setFragments([nextFrag]);
    setExpandedUid(uid);
    setPrompt("");
    toast.message("已将当前成图设为「基准原图」，请在片段中补充要修改的内容");
  };

  const handleSaveToLibrary = (job: GenerationJobDTO) => {
    if (!job.outputMedia) return;
    const isZh = /[\u4e00-\u9fa5]/.test(job.prompt);
    openCreateReferenceWithDraft({
      title: job.prompt ? job.prompt.split("\n")[0]!.slice(0, 36) : "工作台生成作品",
      category: "FULL",
      promptZh: isZh ? job.prompt : "",
      promptEn: isZh ? "" : job.prompt,
      negativePrompt: job.negativePrompt,
      modelHint: job.modelId,
      aspectRatio: job.aspectRatio ?? "3:4",
      coverMediaId: job.outputMedia.id,
      previewUrl: job.outputMedia.thumbUrl,
      sourceType: "GENERATED",
      generationJobId: job.id,
      notes: `由 RefBox 工作台生成（${MODE_LABELS[job.mode]} · ${job.modelId}）`,
    });
  };

  const handleReloadJobParams = (job: GenerationJobDTO) => {
    setPrompt(job.prompt);
    setNegativePrompt(job.negativePrompt);
    if (job.aspectRatio) setAspectRatio(job.aspectRatio);
    setFragments(
      job.references.map((r) => ({
        uid: makeUid(),
        roleKey: r.roleKey,
        roleLabel: r.roleLabel,
        detail: "",
        media: r.media,
        mediaLabel: r.label || `${r.roleLabel}参考`,
      }))
    );
    setExpandedUid(null);
    toast.success("已恢复该次生成的所有参考图与参数");
  };

  const handleDeleteJob = async (jobId: string) => {
    try {
      await api(`/api/ai/jobs/${encodeURIComponent(jobId)}`, {
        method: "DELETE",
      });
      setJobs((prev) => {
        const next = prev.filter((j) => j.id !== jobId);
        if (activeJob?.id === jobId) {
          setActiveJob(next[0] ?? null);
        }
        return next;
      });
      toast.success("已删除历史记录");
    } catch (err) {
      toast.error(errorMessage(err, "删除失败"));
    }
  };

  const canResetWorkbench =
    Boolean(activeJob) ||
    Boolean(prompt.trim()) ||
    Boolean(negativePrompt.trim()) ||
    fragments.length > 0 ||
    Boolean(customRoleInput.trim());

  const handleNewSession = () => {
    if (generating) return;
    setActiveJob(null);
    setPrompt("");
    setNegativePrompt("");
    setShowNegative(false);
    setFragments([]);
    setExpandedUid(null);
    setCustomRoleInput("");
    setEditingRoleUid(null);
    setEditingRoleText("");
    setCompareIdx(0);
    setCopiedPrompt(false);
    toast.message("已新建空白画布并清空提示词");
  };

  const activeJobRefs = activeJob?.references ?? [];
  const activeBeforeRef = activeJobRefs[compareIdx] ?? activeJobRefs[0] ?? null;

  const modeBadgeLabel = hasSourceImage
    ? attachedImageFragments.length > 1
      ? `原图精修 + ${attachedImageFragments.length - 1} 参考`
      : "原图精修"
    : attachedImageFragments.length > 0
      ? `多图融合 · ${attachedImageFragments.length} 张参考`
      : "纯文生图";

  const generateButtonLabel = generating
    ? `正在生成中… (${elapsedSec}s)`
    : hasSourceImage
      ? "执行 AI 改图"
      : attachedImageFragments.length > 0
        ? `融合生成（${attachedImageFragments.length} 张参考）`
        : "开始文生图";

  return (
    <div className="mx-auto flex w-full max-w-[1600px] flex-1 flex-col gap-6 px-4 py-6 sm:px-6 lg:py-8">
      <PageHeader
        eyebrow="Posewear Studio"
        title="AI 视觉生成工作台"
        description="点击添加「人物、姿势、服装、表情、场景、光影」等提示词片段，点开即可细化描述或按需挂载参考图。"
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            <Button asChild size="sm" variant="secondary">
              <Link href="/workbench/materials"><ImageIcon /> 素材生成与入库</Link>
            </Button>
            <Button asChild size="sm" variant="secondary">
              <Link href="/workbench/history"><History /> 生图历史</Link>
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={generating || !canResetWorkbench}
              onClick={handleNewSession}
              title="清空当前提示词与参考图，并隐藏上一个生图结果"
            >
              <Plus className="size-3.5" />
              新建
            </Button>
            {quota && (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-white/[0.08] bg-surface px-3.5 py-2 text-xs">
                <span className="text-muted">今日全局配额</span>
                <Badge
                  variant={quota.remainingToday === 0 ? "danger" : "amber"}
                  size="sm"
                  className="tabular-nums"
                >
                  {quota.usedToday} / {quota.dailyQuota}
                </Badge>
                <Link
                  href={isAdmin ? "/admin?tab=ai" : "/profile"}
                  className="text-[11px] text-muted underline-offset-4 hover:text-ivory hover:underline"
                >
                  管理渠道
                </Link>
              </div>
            )}
          </div>
        }
      />

      {/* Empty Provider Onboarding Banner */}
      {providersLoaded && providers.length === 0 && (
        <Card className="flex flex-col items-start justify-between gap-4 border-amber/30 bg-amber/[0.06] p-5 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 size-5 shrink-0 text-amber" />
            <div>
              <h3 className="text-sm font-semibold text-ivory">
                尚未配置可用的 AI 生图渠道
              </h3>
              <p className="mt-1 text-xs text-muted">
                请先添加 Google Gemini / Imagen 或 OpenAI 兼容 API（支持自动拉取 NewAPI 中转站模型清单）后即可开始生图。
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            {isAdmin && (
              <Button asChild size="sm" variant="accent">
                <Link href="/admin?tab=ai">前往后台配置全局渠道</Link>
              </Button>
            )}
            <Button asChild size="sm" variant="secondary">
              <Link href="/profile">配置个人专属渠道</Link>
            </Button>
          </div>
        </Card>
      )}

      {/* Main 2-column Unified Studio */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[460px_1fr] xl:grid-cols-[500px_1fr]">
        {/* Left Control Column */}
        <div className="flex flex-col gap-4">
          {/* 1. Provider & Model Selector */}
          <Card className="p-4">
            <div className="mb-2.5 flex items-center justify-between">
              <span className="text-xs font-medium text-ivory">
                生图渠道与模型
              </span>
              <Link
                href={isAdmin ? "/admin?tab=ai" : "/profile"}
                className="inline-flex items-center gap-1 text-[11px] text-muted transition-colors hover:text-amber"
              >
                <Settings2 className="size-3" />
                拉取 / 增删模型
              </Link>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Select
                value={providerId}
                onValueChange={setProviderId}
                disabled={providers.length === 0}
              >
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue placeholder="暂无可用渠道" />
                </SelectTrigger>
                <SelectContent>
                  {providers.map((p) => (
                    <SelectItem key={p.id} value={p.id} className="text-xs">
                      {p.name} ({p.scope === "USER" ? "个人" : "全局"})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select
                value={modelId}
                onValueChange={setModelId}
                disabled={!selectedProvider}
              >
                <SelectTrigger className="h-9 font-mono text-xs">
                  <SelectValue placeholder="选择模型" />
                </SelectTrigger>
                <SelectContent>
                  {(selectedProvider?.models ?? []).map((m) => (
                    <SelectItem key={m} value={m} className="font-mono text-xs">
                      {m}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </Card>

          {/* 2. Modular Prompt Fragments & Optional Reference Images */}
          <Card className="flex flex-col gap-3 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-ivory">
                  提示词片段与参考（{fragments.length}/{MAX_FRAGMENTS}）
                </span>
                <Badge variant="amber" size="sm">
                  {modeBadgeLabel}
                </Badge>
              </div>
              {fragments.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setFragments([]);
                    setExpandedUid(null);
                  }}
                  className="rounded px-1.5 py-0.5 text-[11px] text-muted transition-colors hover:text-red-300"
                >
                  清空全部
                </button>
              )}
            </div>

            {/* Preset quick-add tag pills */}
            <div className="flex flex-wrap gap-1.5">
              {REFERENCE_ROLE_PRESETS.map((preset) => (
                <button
                  key={preset.key}
                  type="button"
                  disabled={fragments.length >= MAX_FRAGMENTS}
                  onClick={() => addFragment(preset.key, preset.label)}
                  className="inline-flex items-center gap-1 rounded-full border border-white/[0.1] bg-white/[0.03] px-2.5 py-1 text-[11.5px] font-medium text-ivory/90 transition-all hover:border-amber/45 hover:bg-amber/10 hover:text-amber active:scale-95 disabled:opacity-40"
                >
                  <Plus className="size-3" />
                  {preset.label}
                </button>
              ))}
            </div>

            {/* Custom role tag input */}
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Tag className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted" />
                <Input
                  value={customRoleInput}
                  onChange={(e) => setCustomRoleInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddCustomRole();
                    }
                  }}
                  placeholder="自定义标签，如：配饰、道具、双人-人物B…"
                  maxLength={20}
                  className="h-8 pl-8 text-xs"
                />
              </div>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="h-8 px-3 text-xs"
                disabled={fragments.length >= MAX_FRAGMENTS}
                onClick={handleAddCustomRole}
              >
                <Plus className="size-3.5" />
                添加片段
              </Button>
            </div>

            {/* Fragment Cards (Click to expand & edit details / optional image) */}
            {fragments.length === 0 ? (
              <p className="rounded-xl border border-dashed border-white/[0.08] bg-white/[0.015] px-3 py-3 text-center text-[11.5px] text-muted">
                点击上方标签（或输入自定义标签）即可先添加片段，再点开列表项细化提示词或可选上传参考图。
              </p>
            ) : (
              <div className="flex flex-col gap-2">
                {fragments.map((frag) => {
                  const preset = getReferenceRolePreset(frag.roleKey);
                  const isExpanded = expandedUid === frag.uid;
                  const isEditingThis = editingRoleUid === frag.uid;
                  const summaryText =
                    frag.detail.trim() ||
                    (frag.media
                      ? frag.mediaLabel || "已挂载参考图（点击可补充描述）"
                      : "点击展开填写该维度提示词或添加参考图…");

                  return (
                    <div
                      key={frag.uid}
                      className={cn(
                        "rounded-xl border bg-surface-2/80 transition-colors",
                        isExpanded
                          ? "border-amber/40 bg-surface-2"
                          : "border-white/[0.1] hover:border-white/[0.18]"
                      )}
                    >
                      {/* Collapsed / Header Row */}
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() =>
                          setExpandedUid((prev) =>
                            prev === frag.uid ? null : frag.uid
                          )
                        }
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setExpandedUid((prev) =>
                              prev === frag.uid ? null : frag.uid
                            );
                          }
                        }}
                        className="flex cursor-pointer items-center gap-2.5 px-3 py-2"
                      >
                        {frag.media ? (
                          <LoadingImage
                            src={frag.media.thumbUrl}
                            alt={frag.mediaLabel || frag.roleLabel}
                            className="size-8 shrink-0 rounded-md border border-white/10"
                            imageClassName="object-cover" compact retry={false}
                          />
                        ) : (
                          <span className="inline-flex h-8 shrink-0 items-center justify-center rounded-md border border-dashed border-white/15 bg-white/[0.02] px-1.5 text-[10px] text-muted">
                            无图
                          </span>
                        )}

                        <span
                          className={cn(
                            "inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[10.5px] font-medium",
                            preset?.badgeClass ??
                              "border-white/15 bg-white/[0.06] text-ivory"
                          )}
                        >
                          {frag.roleLabel}
                        </span>

                        <span
                          className={cn(
                            "min-w-0 flex-1 truncate text-xs",
                            frag.detail.trim() || frag.media
                              ? "text-ivory/85"
                              : "text-muted"
                          )}
                        >
                          {summaryText}
                        </span>

                        <div className="flex shrink-0 items-center gap-1">
                          {isExpanded ? (
                            <ChevronUp className="size-3.5 text-muted" />
                          ) : (
                            <ChevronDown className="size-3.5 text-muted" />
                          )}
                          <button
                            type="button"
                            title="移除片段"
                            onClick={(e) => {
                              e.stopPropagation();
                              setFragments((prev) =>
                                prev.filter((item) => item.uid !== frag.uid)
                              );
                              setExpandedUid((prev) =>
                                prev === frag.uid ? null : prev
                              );
                            }}
                            className="rounded p-1 text-muted transition-colors hover:bg-red-500/15 hover:text-red-300"
                          >
                            <X className="size-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Expanded Editor Body */}
                      {isExpanded && (
                        <div className="flex flex-col gap-2.5 border-t border-white/[0.06] px-3 py-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            {isEditingThis ? (
                              <input
                                autoFocus
                                value={editingRoleText}
                                onChange={(e) =>
                                  setEditingRoleText(e.target.value)
                                }
                                onBlur={() => {
                                  const clean = editingRoleText.trim();
                                  if (clean) {
                                    setFragments((prev) =>
                                      prev.map((item) =>
                                        item.uid === frag.uid
                                          ? { ...item, roleLabel: clean }
                                          : item
                                      )
                                    );
                                  }
                                  setEditingRoleUid(null);
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    (e.target as HTMLInputElement).blur();
                                  } else if (e.key === "Escape") {
                                    setEditingRoleUid(null);
                                  }
                                }}
                                className="w-36 rounded border border-amber/50 bg-black/40 px-2 py-0.5 text-[11px] text-ivory outline-none"
                              />
                            ) : (
                              <button
                                type="button"
                                title="点击修改标签名称"
                                onClick={() => {
                                  setEditingRoleUid(frag.uid);
                                  setEditingRoleText(frag.roleLabel);
                                }}
                                className="text-[11px] text-muted underline-offset-4 hover:text-amber hover:underline"
                              >
                                标签：{frag.roleLabel}（点击改名）
                              </button>
                            )}

                            {frag.media ? (
                              <div className="flex items-center gap-2">
                                <LoadingImage
                                  src={frag.media.thumbUrl}
                                  alt={frag.mediaLabel || frag.roleLabel}
                                  className="size-12 shrink-0 rounded-lg border border-white/10"
                                  imageClassName="object-cover" compact retry={false}
                                />
                                <div className="flex flex-col gap-0.5">
                                  <span className="max-w-32 truncate text-[11px] text-ivory/85">
                                    {frag.mediaLabel || "参考图"}
                                  </span>
                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        openFragmentImagePicker(frag)
                                      }
                                      className="inline-flex items-center gap-0.5 text-[10.5px] text-muted hover:text-amber"
                                    >
                                      <RefreshCw className="size-2.5" />
                                      换图
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setFragments((prev) =>
                                          prev.map((item) =>
                                            item.uid === frag.uid
                                              ? {
                                                  ...item,
                                                  media: null,
                                                  mediaLabel: undefined,
                                                  promptId: null,
                                                }
                                              : item
                                          )
                                        )
                                      }
                                      className="inline-flex items-center gap-0.5 text-[10.5px] text-muted hover:text-red-300"
                                    >
                                      <X className="size-2.5" />
                                      移除图
                                    </button>
                                  </div>
                                </div>
                              </div>
                            ) : (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-7 px-2.5 text-[11px]"
                                onClick={() => openFragmentImagePicker(frag)}
                              >
                                <ImageIcon className="size-3" />
                                选图 / 上传参考图（可选）
                              </Button>
                            )}
                          </div>

                          <Textarea
                            rows={3}
                            value={frag.detail}
                            onChange={(e) => {
                              const val = e.target.value;
                              setFragments((prev) =>
                                prev.map((item) =>
                                  item.uid === frag.uid
                                    ? { ...item, detail: val }
                                    : item
                                )
                              );
                            }}
                            placeholder={
                              preset?.placeholderZh ??
                              "填写该维度的具体提示词片段（纯文字或配合参考图均可）…"
                            }
                            className="min-h-18 font-mono text-[12px]"
                          />

                          {frag.roleKey === "source" && (
                            <div className="flex flex-wrap gap-1">
                              {EDIT_QUICK_CHIPS.map((chip) => (
                                <button
                                  key={chip}
                                  type="button"
                                  onClick={() =>
                                    setFragments((prev) =>
                                      prev.map((item) =>
                                        item.uid === frag.uid
                                          ? {
                                              ...item,
                                              detail: item.detail.trim()
                                                ? `${item.detail.trim()}；${chip}`
                                                : chip,
                                            }
                                          : item
                                      )
                                    )
                                  }
                                  className="rounded-full border border-white/[0.08] bg-white/[0.025] px-2 py-0.5 text-[10.5px] text-muted transition-colors hover:border-amber/40 hover:text-ivory"
                                >
                                  + {chip}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          {/* 3. Overall Scene Prompt & Generation Controls */}
          <Card className="flex flex-col gap-3.5 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-semibold text-ivory">
                  画面提示词
                </span>
                {activeFragmentPromptCount === 0 && (
                  <span className="text-xs font-semibold text-red-400">*</span>
                )}
                <Badge variant="muted" size="sm" className="text-[10px]">
                  {activeFragmentPromptCount > 0 ? "整体补充 · 可选" : "必选"}
                </Badge>
              </div>
              <div className="flex flex-wrap items-center gap-1">
                {attachedImageFragments.length > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-[11px] text-amber"
                    loading={assistBusy === "caption"}
                    disabled={Boolean(assistBusy) || generating}
                    onClick={() => void handleAssist("caption")}
                  >
                    <Sparkles className="size-3" />
                    反推参考图
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-[11px]"
                  loading={assistBusy === "enhance"}
                  disabled={Boolean(assistBusy) || generating}
                  onClick={() => void handleAssist("enhance")}
                >
                  <Wand2 className="size-3" />
                  AI 润色
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-[11px]"
                  loading={assistBusy === "translate"}
                  disabled={Boolean(assistBusy) || generating}
                  onClick={() => void handleAssist("translate")}
                >
                  <Languages className="size-3" />
                  互译
                </Button>
              </div>
            </div>

            <Textarea
              rows={5}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={
                hasSourceFragment
                  ? "填写整体补充与画面要求（基准原图片段的具体修改要求可在上方片段中填写）…"
                  : activeFragmentPromptCount > 0
                    ? "可选：补充整体构图、画风、氛围等全局描述；上方已填写的片段会自动合并…"
                    : "必填：输入画面描述（支持中英文），或点击上方标签按片段组合提示词…"
              }
              className="font-mono text-[13px]"
              required={activeFragmentPromptCount === 0}
            />

            {/* Aspect Ratio Pills */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-muted">画面比例</span>
              <div className="flex flex-wrap gap-1.5">
                {ASPECT_OPTIONS.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setAspectRatio(r)}
                    className={cn(
                      "rounded-lg border px-2.5 py-1 font-mono text-xs transition-colors",
                      aspectRatio === r
                        ? "border-amber/50 bg-amber/15 text-amber"
                        : "border-white/[0.08] bg-white/[0.03] text-muted hover:text-ivory"
                    )}
                  >
                    {r}
                  </button>
                ))}
              </div>
            </div>

            {/* Collapsible Negative Prompt */}
            <div>
              <button
                type="button"
                onClick={() => setShowNegative((v) => !v)}
                className="flex items-center gap-1.5 text-xs text-muted transition-colors hover:text-ivory"
              >
                <SlidersHorizontal className="size-3.5" />
                负面提示词 Negative Prompt
                {showNegative ? (
                  <ChevronUp className="size-3.5" />
                ) : (
                  <ChevronDown className="size-3.5" />
                )}
              </button>
              {showNegative && (
                <Textarea
                  rows={2}
                  value={negativePrompt}
                  onChange={(e) => setNegativePrompt(e.target.value)}
                  placeholder="lowres, bad anatomy, extra fingers, deformed hands, watermark..."
                  className="mt-2 min-h-14 font-mono text-[12px]"
                />
              )}
            </div>

            {activeFragmentPromptCount > 0 && (
              <p className="text-[11px] text-amber/85">
                生图时将自动合并 {activeFragmentPromptCount} 个片段提示词与当前补充描述
              </p>
            )}

            <Button
              type="button"
              variant="accent"
              size="lg"
              className="mt-1 w-full font-semibold"
              loading={generating}
              disabled={providers.length === 0 || !finalPrompt.trim()}
              onClick={() => void handleGenerate()}
            >
              {!generating && <Sparkles />}
              {generateButtonLabel}
            </Button>
            {providers.length > 0 && !finalPrompt.trim() && (
              <p className="text-center text-[11px] text-muted">
                请至少在一个提示词片段或「画面提示词」中填写描述后再生成。
              </p>
            )}
          </Card>
        </div>

        {/* Right Preview Canvas + History Strip */}
        <div className="flex min-w-0 flex-col gap-5">
          <Card className="flex min-h-[520px] flex-col overflow-hidden">
            {/* Canvas Top Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-ivory">
                  生成画布
                </span>
                {activeJob && (
                  <>
                    <Badge variant="amber" size="sm">
                      {MODE_LABELS[activeJob.mode]}
                    </Badge>
                    <Badge variant="muted" size="sm" className="font-mono">
                      {activeJob.modelId}
                    </Badge>
                    {activeJob.durationMs != null && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-muted tabular-nums">
                        <Clock className="size-3" />
                        {(activeJob.durationMs / 1000).toFixed(1)}s
                      </span>
                    )}
                  </>
                )}
              </div>

              {activeJob && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {activeJob.outputMedia && activeJobRefs.length > 0 && (
                    <>
                      {viewMode === "compare" && activeJobRefs.length > 1 && (
                        <div className="no-scrollbar mr-1 flex max-w-full items-center gap-1 overflow-x-auto rounded-lg border border-white/[0.08] bg-white/[0.03] p-0.5">
                          {activeJobRefs.map((ref, idx) => (
                            <button
                              key={`${ref.roleKey}-${idx}`}
                              type="button"
                              onClick={() => setCompareIdx(idx)}
                              className={cn(
                                "shrink-0 rounded-md px-2 py-1 text-[11px] transition-colors",
                                compareIdx === idx
                                  ? "bg-amber/20 text-amber"
                                  : "text-muted hover:text-ivory"
                              )}
                            >
                              {ref.roleLabel}
                            </button>
                          ))}
                        </div>
                      )}

                      <div className="flex items-center rounded-lg border border-white/[0.08] bg-white/[0.03] p-0.5">
                        <button
                          type="button"
                          onClick={() => setViewMode("single")}
                          className={cn(
                            "inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs transition-colors",
                            viewMode === "single"
                              ? "bg-white/[0.1] text-ivory"
                              : "text-muted hover:text-ivory"
                          )}
                        >
                          <ImageIcon className="size-3.5" />
                          单图
                        </button>
                        <button
                          type="button"
                          onClick={() => setViewMode("compare")}
                          className={cn(
                            "inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs transition-colors",
                            viewMode === "compare"
                              ? "bg-amber/20 text-amber"
                              : "text-muted hover:text-ivory"
                          )}
                        >
                          <Columns2 className="size-3.5" />
                          对比滑块
                        </button>
                      </div>
                    </>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-xs text-muted hover:text-ivory"
                    disabled={generating}
                    onClick={handleNewSession}
                    title="清空当前提示词与参考图，隐藏当前结果"
                  >
                    <Plus className="size-3.5" />
                    新建
                  </Button>
                </div>
              )}
            </div>

            {/* Canvas Viewport */}
            <div className="relative flex flex-1 items-center justify-center bg-[#060608] p-4 sm:p-6">
              {generating ? (
                <div className="flex flex-col items-center gap-3 text-center">
                  <div className="flex size-14 items-center justify-center rounded-2xl border border-amber/30 bg-amber/10 text-amber">
                    <Loader2 className="size-6 animate-spin" />
                  </div>
                  <div>
                    <p className="text-sm font-medium text-ivory">
                      正在调用 {modelId || "AI 模型"} 生成图像…
                    </p>
                    <p className="mt-1 text-xs text-muted tabular-nums">
                      已耗时 {elapsedSec} 秒，请稍候
                    </p>
                  </div>
                </div>
              ) : activeJob?.status === "FAILED" ? (
                <div className="flex max-w-md flex-col items-center gap-3 rounded-2xl border border-red-400/20 bg-red-400/[0.05] p-6 text-center">
                  <AlertCircle className="size-7 text-red-300" />
                  <div className="text-sm font-medium text-red-200">
                    本次生成失败
                  </div>
                  <p className="text-xs leading-relaxed text-red-200/80">
                    {activeJob.errorMessage || "上游接口返回异常"}
                  </p>
                </div>
              ) : activeJob?.outputMedia ? (
                <div className="relative flex h-[min(62dvh,560px)] w-full items-center justify-center">
                  {viewMode === "compare" && activeBeforeRef ? (
                    <BeforeAfterSlider
                      beforeUrl={activeBeforeRef.media.url}
                      afterUrl={activeJob.outputMedia.url}
                      beforeLabel={`${activeBeforeRef.roleLabel}参考`}
                      afterLabel="After · 生成成图"
                    />
                  ) : (
                    <>
                      <LoadingImage
                        key={activeJob.outputMedia.url}
                        src={activeJob.outputMedia.url}
                        alt="生成结果"
                        className="rounded-xl"
                      />
                      <a
                        href={activeJob.outputMedia.url}
                        target="_blank"
                        rel="noreferrer"
                        className="absolute bottom-3 right-3 inline-flex size-8 items-center justify-center rounded-full border border-white/10 bg-black/65 text-ivory/80 backdrop-blur transition-colors hover:bg-black/85 hover:text-white"
                        title="在新标签页查看原图"
                      >
                        <Maximize2 className="size-3.5" />
                      </a>
                    </>
                  )}
                </div>
              ) : (
                <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
                  <div className="flex size-14 items-center justify-center rounded-2xl border border-white/[0.08] bg-white/[0.03] text-amber/80">
                    <Layers className="size-6" />
                  </div>
                  <div>
                    <h3 className="text-sm font-medium text-ivory">
                      {jobs.length > 0 ? "全新画布 · 准备就绪" : "准备就绪 · 等待首次生成"}
                    </h3>
                    <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted">
                      输入画面提示词或点击左侧标签添加「人物 / 姿势 / 服装 / 表情 / 场景 / 光影 / 自定义」提示词片段，点开即可细化描述或按需挂载参考图。
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Canvas Bottom Action Bar */}
            {activeJob?.outputMedia && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] bg-surface/80 px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="accent"
                    onClick={() => handleContinueEdit(activeJob)}
                  >
                    <Wand2 className="size-3.5" />
                    继续 AI 改图
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    onClick={() => handleSaveToLibrary(activeJob)}
                  >
                    <BookmarkPlus className="size-3.5" />
                    收录至参考库
                  </Button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {activeJob.prompt && (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={async () => {
                        const ok = await copyText(activeJob.prompt);
                        if (ok) {
                          setCopiedPrompt(true);
                          toast.success("已复制提示词");
                          setTimeout(() => setCopiedPrompt(false), 1500);
                        }
                      }}
                    >
                      {copiedPrompt ? (
                        <Check className="size-3.5 text-emerald-300" />
                      ) : (
                        <Copy className="size-3.5" />
                      )}
                      复制提示词
                    </Button>
                  )}
                  <Button asChild size="sm" variant="ghost">
                    <a
                      href={activeJob.outputMedia.url}
                      download={`refbox-${activeJob.id.slice(0, 8)}.png`}
                    >
                      <Download className="size-3.5" />
                      下载
                    </a>
                  </Button>
                  <Button asChild size="sm" variant="ghost">
                    <a
                      href={activeJob.outputMedia.url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <ExternalLink className="size-3.5" />
                      原图
                    </a>
                  </Button>
                </div>
              </div>
            )}
          </Card>

          {/* Generation History Strip */}
          <Card className="p-4">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-ivory">
                <History className="size-4 text-amber" />
                生图历史回溯
                <span className="text-xs font-normal text-muted tabular-nums">
                  ({jobs.length})
                </span>
              </div>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 text-xs"
                onClick={() => void loadJobs()}
              >
                <RotateCcw className="size-3" />
                刷新
              </Button>
            </div>

            {jobs.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted">
                暂无历史生成记录，完成首次生成后可在此随时对比回溯或复用参数。
              </p>
            ) : (
              <div className="no-scrollbar flex gap-3 overflow-x-auto pb-1">
                {jobs.map((job) => {
                  const selected = activeJob?.id === job.id;
                  return (
                    <div
                      key={job.id}
                      className={cn(
                        "group relative flex w-36 shrink-0 flex-col overflow-hidden rounded-xl border bg-surface-2 transition-all",
                        selected
                          ? "border-amber/60 ring-1 ring-amber/30"
                          : "border-white/[0.08] hover:border-white/[0.18]"
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveJob(job)}
                        className="relative aspect-[3/4] w-full overflow-hidden bg-black/40 text-left"
                      >
                        {job.outputMedia ? (
                          <LoadingImage
                            src={job.outputMedia.thumbUrl}
                            alt={job.prompt || "生成记录"}
                            loading="lazy"
                            imageClassName="object-cover"
                            compact retry={false}
                          />
                        ) : (
                          <div className="flex size-full flex-col items-center justify-center gap-1 p-2 text-center text-[11px] text-red-300">
                            <AlertCircle className="size-4" />
                            <span>
                              {job.status === "FAILED" ? "生成失败" : job.status}
                            </span>
                          </div>
                        )}
                        <div className="absolute left-1.5 top-1.5">
                          <Badge
                            variant="muted"
                            size="sm"
                            className="bg-black/65 text-[10px] backdrop-blur"
                          >
                            {MODE_LABELS[job.mode]}
                          </Badge>
                        </div>
                      </button>

                      <div className="flex items-center justify-between gap-1 border-t border-white/[0.06] px-2 py-1.5">
                        <span className="truncate text-[10.5px] text-muted">
                          {formatRelative(job.createdAt)}
                        </span>
                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            title="恢复本次参数到控制台"
                            onClick={() => handleReloadJobParams(job)}
                            className="rounded p-1 text-muted hover:bg-white/[0.08] hover:text-ivory"
                          >
                            <RotateCcw className="size-3" />
                          </button>
                          <button
                            type="button"
                            title="删除记录"
                            onClick={() => void handleDeleteJob(job.id)}
                            className="rounded p-1 text-muted hover:bg-red-500/15 hover:text-red-300"
                          >
                            <Trash2 className="size-3" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      </div>

      {/* Reference Picker Modal (supports library pick + direct local upload) */}
      <ReferencePickerModal
        open={Boolean(pickerReq)}
        onOpenChange={(o) => !o && setPickerReq(null)}
        defaultCategory={pickerReq?.defaultCategory ?? "NONE"}
        slotLabel={pickerReq?.roleLabel ?? "参考"}
        onSelect={(item) => {
          if (!item.coverMedia) return;
          attachReferenceMedia(
            item.coverMedia,
            item.title,
            item.id,
            item.promptZh || item.promptEn || undefined
          );
        }}
        onUploadDirect={(asset, fileName) => {
          attachReferenceMedia(asset, fileName, null);
        }}
      />
    </div>
  );
}
