"use client";

import * as React from "react";
import {
  ClipboardList,
  EyeOff,
  ImagePlus,
  Languages,
  Loader2,
  Sparkles,
  Upload,
  Wand2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import type {
  AiAssistAction,
  GenerationParamsFillResponse,
  MediaUploadResponse,
  PromptCategory,
  PromptItemDTO,
  TagDTO,
  TargetExtractMode,
  TargetPoint,
  Visibility,
} from "@/types/api";
import { VISIBILITIES } from "@/types/api";
import { cn } from "@/lib/utils";
import { api, errorMessage } from "@/hooks/api";
import { filterNsfwTags, isNsfwTagName } from "@/lib/nsfw";
import { useAuth } from "@/components/auth-provider";
import { useNsfw } from "@/components/nsfw-provider";
import { useCategoryCatalog } from "@/components/category-catalog";
import { VISIBILITY_META } from "@/components/labels";
import { UploadDisclaimer } from "@/components/upload-disclaimer";
import {
  fileToDataUrl,
  streamAiAssist,
} from "@/components/ai/stream-assist-client";
import {
  INITIAL_STREAMING_ASSIST_STATE,
  StreamingAssistPanel,
  type StreamingAssistState,
} from "@/components/ai/streaming-assist-panel";
import {
  TargetExtractControls,
  TargetPointOverlay,
} from "@/components/ai/target-extract-controls";
import { QUICK_TAGS_BY_CATEGORY } from "./quick-tags";
import { Button } from "@/components/ui/button";
import { Input, Field } from "@/components/ui/input";
import { ResizeHandle, usePersistedSize } from "@/components/ui/resizable-panel";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { ReferenceEditorDraft } from "./events";

const ASPECT_PRESETS = ["1:1", "3:4", "4:5", "2:3", "9:16", "4:3", "16:9"];

export function ReferenceEditorModal({
  open,
  onOpenChange,
  editing,
  initialDraft,
  suggestedTags,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing: PromptItemDTO | null;
  initialDraft?: ReferenceEditorDraft | null;
  suggestedTags: TagDTO[];
  onSaved: (item: PromptItemDTO, mode: "create" | "edit") => void;
}) {
  const { site, isAdmin } = useAuth();
  const { showNsfw } = useNsfw();
  const { categories, meta: categoryMeta } = useCategoryCatalog();
  const categoryKeys = categories.map(({ key }) => key);
  const isEdit = Boolean(editing);

  const [title, setTitle] = React.useState("");
  const [category, setCategory] = React.useState<PromptCategory>("POSE");
  const [visibility, setVisibility] = React.useState<Visibility>("PRIVATE");
  const [promptZh, setPromptZh] = React.useState("");
  const [promptEn, setPromptEn] = React.useState("");
  const [negativePrompt, setNegativePrompt] = React.useState("");
  const [modelHint, setModelHint] = React.useState("");
  const [aspectRatio, setAspectRatio] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [isFeatured, setIsFeatured] = React.useState(false);
  const [isNsfw, setIsNsfw] = React.useState(false);

  const [tags, setTags] = React.useState<string[]>([]);
  const [tagInput, setTagInput] = React.useState("");

  const [coverMediaId, setCoverMediaId] = React.useState<string | null>(null);
  const [pendingFile, setPendingFile] = React.useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = React.useState<string | null>(null);
  const [sourceType, setSourceType] = React.useState<"MANUAL" | "GENERATED">(
    "MANUAL"
  );
  const [generationJobId, setGenerationJobId] = React.useState<string | null>(
    null
  );
  const [uploading, setUploading] = React.useState(false);
  const [dragging, setDragging] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [aiBusy, setAiBusy] = React.useState<AiAssistAction | null>(null);
  const [fillingParams, setFillingParams] = React.useState(false);
  const [extractMode, setExtractMode] = React.useState<TargetExtractMode>("FULL");
  const [targetPoint, setTargetPoint] = React.useState<TargetPoint | null>(null);
  const [targetHint, setTargetHint] = React.useState("");
  const [assistState, setAssistState] = React.useState<StreamingAssistState>(
    INITIAL_STREAMING_ASSIST_STATE
  );
  const fileRef = React.useRef<HTMLInputElement>(null);
  const objectUrlRef = React.useRef<string | null>(null);
  const assistAbortRef = React.useRef<AbortController | null>(null);
  const lastAssistActionRef = React.useRef<AiAssistAction>("caption");
  const editorLeftWidth = usePersistedSize("refbox.editorLeftW", 240, 180, 420);

  const revokePendingObjectUrl = React.useCallback(() => {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
  }, []);

  React.useEffect(() => {
    return () => {
      revokePendingObjectUrl();
      assistAbortRef.current?.abort();
    };
  }, [revokePendingObjectUrl]);

  React.useEffect(() => {
    if (!open) {
      revokePendingObjectUrl();
      setPendingFile(null);
      assistAbortRef.current?.abort();
      setAssistState(INITIAL_STREAMING_ASSIST_STATE);
      return;
    }
    revokePendingObjectUrl();
    setPendingFile(null);
    assistAbortRef.current?.abort();
    setAssistState(INITIAL_STREAMING_ASSIST_STATE);
    setExtractMode("FULL");
    setTargetPoint(null);
    setTargetHint("");
    if (editing) {
      setTitle(editing.title);
      setCategory(editing.category);
      setVisibility(editing.visibility);
      setPromptZh(editing.promptZh);
      setPromptEn(editing.promptEn);
      setNegativePrompt(editing.negativePrompt);
      setModelHint(editing.modelHint ?? "");
      setAspectRatio(editing.aspectRatio ?? "");
      setNotes(editing.notes);
      setIsFeatured(editing.isFeatured);
      setIsNsfw(Boolean(editing.isNsfw));
      setTags(editing.tags.map((t) => t.name));
      setCoverMediaId(editing.coverMediaId);
      setPreviewUrl(
        editing.coverMedia?.thumbUrl ||
          (editing.coverMediaId
            ? `/api/media/${editing.coverMediaId}?variant=thumb`
            : null)
      );
      setSourceType("MANUAL");
      setGenerationJobId(null);
    } else if (initialDraft) {
      setTitle(initialDraft.title ?? "");
      setCategory(initialDraft.category ?? "FULL");
      setVisibility(initialDraft.visibility ?? site?.defaultVisibility ?? "PRIVATE");
      setPromptZh(initialDraft.promptZh ?? "");
      setPromptEn(initialDraft.promptEn ?? "");
      setNegativePrompt(initialDraft.negativePrompt ?? "");
      setModelHint(initialDraft.modelHint ?? "");
      setAspectRatio(initialDraft.aspectRatio ?? "3:4");
      setNotes(initialDraft.notes ?? "");
      setIsFeatured(false);
      setIsNsfw(false);
      setTags(initialDraft.tags ?? []);
      setCoverMediaId(initialDraft.coverMediaId ?? null);
      setPreviewUrl(
        initialDraft.previewUrl ??
          (initialDraft.coverMediaId
            ? `/api/media/${initialDraft.coverMediaId}?variant=thumb`
            : null)
      );
      setSourceType(initialDraft.sourceType ?? "MANUAL");
      setGenerationJobId(initialDraft.generationJobId ?? null);
    } else {
      setTitle("");
      setCategory("POSE");
      setVisibility(site?.defaultVisibility ?? "PRIVATE");
      setPromptZh("");
      setPromptEn("");
      setNegativePrompt("");
      setModelHint("");
      setAspectRatio("3:4");
      setNotes("");
      setIsFeatured(false);
      setIsNsfw(false);
      setTags([]);
      setCoverMediaId(null);
      setPreviewUrl(null);
      setSourceType("MANUAL");
      setGenerationJobId(null);
    }
    setTagInput("");
  }, [open, editing, initialDraft, site?.defaultVisibility, revokePendingObjectUrl]);

  const handleFile = (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("请选择 PNG / JPEG / WebP / GIF 图片文件");
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      toast.error("图片不能超过 15 MB");
      return;
    }
    revokePendingObjectUrl();
    const localUrl = URL.createObjectURL(file);
    objectUrlRef.current = localUrl;
    setPendingFile(file);
    setCoverMediaId(null);
    setPreviewUrl(localUrl);
    setTargetPoint(null);
    setAssistState(INITIAL_STREAMING_ASSIST_STATE);

    const img = new Image();
    img.onload = () => {
      if (objectUrlRef.current !== localUrl) return;
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        const g = (a: number, b: number): number => (b === 0 ? a : g(b, a % b));
        const d = g(img.naturalWidth, img.naturalHeight);
        const w = Math.round(img.naturalWidth / d);
        const h = Math.round(img.naturalHeight / d);
        if (w <= 21 && h <= 21) {
          setAspectRatio((cur) => cur || `${w}:${h}`);
        }
      }
    };
    img.src = localUrl;
    toast.success("已选择参考图，发布时自动上传");
  };

  const runAiAssist = async (action: AiAssistAction, overrideHint?: string) => {
    if (action === "caption" && !coverMediaId && !pendingFile) {
      toast.error("请先选择参考图片再执行反推");
      return;
    }
    if (
      action !== "caption" &&
      !promptZh.trim() &&
      !promptEn.trim()
    ) {
      toast.error("请先填写中文或英文提示词");
      return;
    }

    assistAbortRef.current?.abort();
    const controller = new AbortController();
    assistAbortRef.current = controller;
    lastAssistActionRef.current = action;

    setAiBusy(action);
    setAssistState({
      status: "running",
      action,
      step: "正在连接 AI 助手…",
      streamText: "",
    });
    try {
      const imageDataUrl =
        action === "caption" && !coverMediaId && pendingFile
          ? await fileToDataUrl(pendingFile)
          : undefined;
      await streamAiAssist(
        {
          action,
          category,
          promptZh: promptZh.trim() || undefined,
          promptEn: promptEn.trim() || undefined,
          mediaId: action === "caption" ? (coverMediaId ?? undefined) : undefined,
          imageDataUrl,
          extractMode: action === "caption" ? extractMode : undefined,
          targetPoint:
            action === "caption" && extractMode !== "FULL" ? targetPoint : undefined,
          targetHint:
            action === "caption" && extractMode !== "FULL"
              ? (overrideHint ?? targetHint).trim() || undefined
              : undefined,
          existingFields: {
            title: title.trim() || undefined,
            category,
            promptZh: promptZh.trim() || undefined,
            promptEn: promptEn.trim() || undefined,
            negativePrompt: negativePrompt.trim() || undefined,
            tags,
          },
        },
        {
          signal: controller.signal,
          onEvent: (event) => {
            if (event.type === "step") {
              setAssistState((prev) => ({
                ...prev,
                step: event.step,
                detail: event.detail,
              }));
            } else if (event.type === "insight") {
              setAssistState((prev) => ({ ...prev, insight: event.insight }));
            } else if (event.type === "delta") {
              setAssistState((prev) => ({
                ...prev,
                streamText: prev.streamText + event.text,
              }));
            } else if (event.type === "clarify") {
              setAssistState((prev) => ({
                ...prev,
                status: "clarify",
                insight: event.insight ?? prev.insight,
                clarification: {
                  question: event.question,
                  candidates: event.candidates,
                },
              }));
            } else if (event.type === "result") {
              const res = event.data;
              setAssistState((prev) => ({
                ...prev,
                status: "ready",
                insight: res.insight ?? prev.insight,
                clarification: undefined,
                draft: {
                  title: res.title,
                  category: res.category,
                  promptZh: res.promptZh,
                  promptEn: res.promptEn,
                  negativePrompt: res.negativePrompt,
                  tagsText: res.tags?.join("、"),
                  modelId: res.modelId,
                  providerName: res.providerName,
                },
              }));
            } else if (event.type === "error") {
              setAssistState((prev) => ({
                ...prev,
                status: "error",
                error: event.message,
              }));
            }
          },
        }
      );
    } catch (err) {
      if ((err as Error)?.name === "AbortError") {
        setAssistState(INITIAL_STREAMING_ASSIST_STATE);
        toast.message("已取消本次 AI 解析");
      } else {
        const msg = errorMessage(err, "AI 助手调用失败");
        setAssistState((prev) => ({
          ...prev,
          status: "error",
          error: msg,
        }));
      }
    } finally {
      if (assistAbortRef.current === controller) {
        setAiBusy(null);
      }
    }
  };

  const adoptAssistDraft = () => {
    const draft = assistState.draft;
    if (!draft) return;
    if (draft.title?.trim() && (!title.trim() || assistState.action === "caption")) {
      setTitle(draft.title.trim());
    }
    if (draft.category && !isEdit) {
      setCategory(draft.category);
    }
    if (draft.promptZh.trim()) setPromptZh(draft.promptZh.trim());
    if (draft.promptEn.trim()) setPromptEn(draft.promptEn.trim());
    if (draft.negativePrompt !== undefined) {
      setNegativePrompt(draft.negativePrompt.trim());
    }
    if (draft.tagsText?.trim()) {
      const nextTags = draft.tagsText
        .split(/[,，、\n]/)
        .map((t) => t.trim().replace(/^#/, ""))
        .filter(Boolean);
      setTags((prev) => {
        const merged = [...prev];
        for (const t of nextTags) {
          if (!merged.some((x) => x.toLowerCase() === t.toLowerCase())) {
            merged.push(t);
          }
        }
        return merged.slice(0, 20);
      });
    }
    setAssistState(INITIAL_STREAMING_ASSIST_STATE);
    toast.success("已采用 AI 建议稿");
  };

  const handleFillGenerationParams = async () => {
    setFillingParams(true);
    try {
      const endpoint = generationJobId
        ? `/api/ai/jobs/${encodeURIComponent(generationJobId)}/params`
        : "/api/ai/jobs/latest/params";
      const res = await api<GenerationParamsFillResponse>(endpoint);
      if (
        res.title &&
        (!title.trim() || title.trim() === "工作台生成作品")
      ) {
        setTitle(res.title);
      }
      if (res.promptZh) setPromptZh(res.promptZh);
      if (res.promptEn) setPromptEn(res.promptEn);
      if (res.negativePrompt) setNegativePrompt(res.negativePrompt);
      if (res.modelHint) setModelHint(res.modelHint);
      if (res.aspectRatio) setAspectRatio(res.aspectRatio);
      if (res.notes) setNotes(res.notes);
      if (res.tags.length > 0) {
        setTags((prev) => {
          const merged = [...prev];
          for (const t of res.tags) {
            if (!merged.some((x) => x.toLowerCase() === t.toLowerCase())) {
              merged.push(t);
            }
          }
          return merged.slice(0, 20);
        });
      }
      toast.success(
        res.matchedSlotCount > 0
          ? `已一键填入生图参数（融合了 ${res.matchedSlotCount} 个参考槽位提示词与标签）`
          : "已一键填入生图参数"
      );
    } catch (err) {
      toast.error(errorMessage(err, "获取生图参数失败"));
    } finally {
      setFillingParams(false);
    }
  };

  const addTag = (raw: string) => {
    const clean = raw.trim().replace(/^#/, "");
    if (!clean) return;
    if (tags.length >= 20) {
      toast.message("最多添加 20 个标签");
      return;
    }
    if (!tags.some((t) => t.toLowerCase() === clean.toLowerCase())) {
      setTags((prev) => [...prev, clean]);
    }
    setTagInput("");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      toast.error("请填写参考标题");
      return;
    }
    const cleanCategory = category.trim();
    if (!cleanCategory) {
      toast.error("请填写分类名称");
      return;
    }
    setSaving(true);
    try {
      let resolvedCoverMediaId = coverMediaId;
      if (pendingFile) {
        setUploading(true);
        try {
          const fd = new FormData();
          fd.append("file", pendingFile);
          fd.append("visibility", visibility);
          const uploaded = await api<MediaUploadResponse>("/api/media/upload", {
            method: "POST",
            body: fd,
          });
          resolvedCoverMediaId = uploaded.asset.id;
          setCoverMediaId(uploaded.asset.id);
          setPendingFile(null);
          revokePendingObjectUrl();
          setPreviewUrl(uploaded.asset.thumbUrl);
        } finally {
          setUploading(false);
        }
      }

      const payload = {
        title: title.trim(),
        category: cleanCategory,
        visibility,
        promptZh: promptZh.trim(),
        promptEn: promptEn.trim(),
        negativePrompt: negativePrompt.trim(),
        notes: notes.trim(),
        modelHint: modelHint.trim() || null,
        aspectRatio: aspectRatio.trim() || null,
        coverMediaId: resolvedCoverMediaId,
        tags,
        isNsfw,
        ...(isAdmin ? { isFeatured } : {}),
        ...(!isEdit && sourceType === "GENERATED"
          ? { sourceType: "GENERATED" as const, generationJobId }
          : {}),
      };
      const res =
        isEdit && editing
          ? await api<{ item: PromptItemDTO }>(`/api/prompts/${editing.id}`, {
              method: "PATCH",
              json: payload,
            })
          : await api<{ item: PromptItemDTO }>("/api/prompts", {
              method: "POST",
              json: payload,
            });
      toast.success(isEdit ? "已保存修改" : "参考已发布");
      onSaved(res.item, isEdit ? "edit" : "create");
      onOpenChange(false);
    } catch (err) {
      toast.error(errorMessage(err, isEdit ? "保存失败" : "创建失败"));
    } finally {
      setSaving(false);
    }
  };

  const visibleSuggestedTags = showNsfw ? suggestedTags : filterNsfwTags(suggestedTags);
  const availableSuggestions = visibleSuggestedTags
    .filter((t) => !tags.some((cur) => cur.toLowerCase() === t.name.toLowerCase()))
    .slice(0, 8);

  const quickCategoryTags = (QUICK_TAGS_BY_CATEGORY[category] ?? []).filter(
    (name) =>
      (showNsfw || !isNsfwTagName(name)) &&
      !tags.some((cur) => cur.toLowerCase() === name.toLowerCase()) &&
      !availableSuggestions.some((s) => s.name.toLowerCase() === name.toLowerCase())
  );

  return (
    <Dialog open={open} onOpenChange={(o) => !saving && onOpenChange(o)}>
      <DialogContent size="xl">
        <DialogHeader>
          <DialogTitle>
            {isEdit
              ? "编辑参考卡片"
              : sourceType === "GENERATED"
                ? "收录生成作品至参考库"
                : "新建视觉参考"}
          </DialogTitle>
          <DialogDescription>
            上传参考图并填写提示词，支持 AI 反推、润色与互译。
          </DialogDescription>
        </DialogHeader>

        <UploadDisclaimer className="shrink-0 border-x-0 border-t-0 px-6 py-2" />

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <DialogBody
            className="grid grid-cols-1 gap-6 md:grid-cols-[var(--editor-left-w,240px)_1fr]"
            style={
              {
                "--editor-left-w": `${editorLeftWidth.size}px`,
              } as React.CSSProperties
            }
          >
            {/* Image Dropzone */}
            <div className="relative flex flex-col gap-3">
              <ResizeHandle
                axis="x"
                edge="right"
                onDelta={editorLeftWidth.adjustBy}
                onReset={editorLeftWidth.reset}
                className="hidden md:block"
              />
              <span className="swiss-mono">参考图片</span>
              <div
                role={previewUrl && extractMode !== "FULL" ? undefined : "button"}
                tabIndex={previewUrl && extractMode !== "FULL" ? undefined : 0}
                onClick={() => {
                  if (!(previewUrl && extractMode !== "FULL")) {
                    fileRef.current?.click();
                  }
                }}
                onKeyDown={(e) => {
                  if (previewUrl && extractMode !== "FULL") return;
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    fileRef.current?.click();
                  }
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  handleFile(e.dataTransfer.files?.[0]);
                }}
                className={cn(
                  "group relative flex aspect-[3/4] w-full flex-col items-center justify-center overflow-hidden border border-dashed text-center transition-colors",
                  dragging
                    ? "border-accent bg-g2"
                    : "border-line bg-g0 hover:border-subtle hover:bg-g2"
                )}
              >
                {previewUrl ? (
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={previewUrl} alt="预览" className="size-full object-cover" />
                    <TargetPointOverlay
                      active={extractMode !== "FULL"}
                      point={targetPoint}
                      onSelectPoint={setTargetPoint}
                      disabled={Boolean(aiBusy) || saving}
                    />
                    {extractMode === "FULL" && (
                      <div className="absolute inset-0 flex items-center justify-center bg-black/60 opacity-0 transition-opacity group-hover:opacity-100">
                        <span className="inline-flex items-center gap-1.5 bg-accent px-3 py-1.5 font-mono text-xs font-bold text-black">
                          <Upload className="size-3.5" />
                          更换图片
                        </span>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="flex flex-col items-center gap-2 px-4">
                    <div className="flex size-11 items-center justify-center border border-line bg-g2 text-accent">
                      {uploading ? (
                        <Loader2 className="size-5 animate-spin" />
                      ) : (
                        <ImagePlus className="size-5" />
                      )}
                    </div>
                    <p className="text-xs font-medium text-fg">
                      {uploading ? "正在上传并生成缩略图…" : "拖拽或点击上传参考图"}
                    </p>
                    <p className="font-mono text-[11px] text-muted">PNG / JPEG / WebP / GIF · MAX 15MB</p>
                  </div>
                )}
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="hidden"
                  onChange={(e) => {
                    handleFile(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
              </div>

              {previewUrl && (
                <TargetExtractControls
                  mode={extractMode}
                  onModeChange={(next) => {
                    setExtractMode(next);
                    if (next === "FULL") setTargetPoint(null);
                  }}
                  targetPoint={targetPoint}
                  onClearPoint={() => setTargetPoint(null)}
                  targetHint={targetHint}
                  onTargetHintChange={setTargetHint}
                  clarification={
                    assistState.status === "clarify"
                      ? assistState.clarification
                      : null
                  }
                  onPickCandidate={(cand) => {
                    setTargetHint(cand);
                    void runAiAssist("caption", cand);
                  }}
                  disabled={Boolean(aiBusy) || saving}
                />
              )}

              {(coverMediaId || pendingFile) && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="h-8 border-accent text-xs text-accent hover:bg-g2"
                  loading={aiBusy === "caption"}
                  disabled={Boolean(aiBusy) || saving}
                  onClick={() => void runAiAssist("caption")}
                >
                  <Sparkles className="size-3.5" />
                  {extractMode === "FULL"
                    ? "AI 反推提示词与打标"
                    : extractMode === "PERSON"
                      ? "按人物解析与补全"
                      : "按物体解析与补全"}
                </Button>
              )}

              {previewUrl && (
                <div className="grid grid-cols-2 gap-1.5">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-8 text-xs text-muted"
                    disabled={saving}
                    onClick={() => fileRef.current?.click()}
                  >
                    <Upload className="size-3.5" />
                    更换图片
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-8 text-xs text-muted"
                    disabled={saving}
                    onClick={() => {
                      revokePendingObjectUrl();
                      setPendingFile(null);
                      setCoverMediaId(null);
                      setPreviewUrl(null);
                      setTargetPoint(null);
                      setTargetHint("");
                      setAssistState(INITIAL_STREAMING_ASSIST_STATE);
                    }}
                  >
                    <X className="size-3.5" />
                    移除封面图
                  </Button>
                </div>
              )}

              <div className="flex items-center justify-between border border-line bg-g0 px-3.5 py-3">
                <div className="flex items-center gap-2">
                  <EyeOff className="size-4 text-danger" />
                  <span className="text-xs font-medium text-fg">标记为 NSFW 敏感内容</span>
                </div>
                <Switch checked={isNsfw} onCheckedChange={setIsNsfw} />
              </div>

              {isAdmin && (
                <div className="flex items-center justify-between border border-line bg-g0 px-3.5 py-3">
                  <div className="flex items-center gap-2">
                    <Sparkles className="size-4 text-accent" />
                    <span className="text-xs font-medium text-fg">设为精选</span>
                  </div>
                  <Switch checked={isFeatured} onCheckedChange={setIsFeatured} />
                </div>
              )}
            </div>

            {/* Form fields */}
            <div className="flex flex-col gap-4">
              <Field label="标题" required htmlFor="ref-title">
                <Input
                  id="ref-title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="例如：侧身回眸 · 暖调胶片棚拍"
                  maxLength={120}
                  required
                />
              </Field>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="分类">
                  <div className="flex flex-col gap-2">
                    <Select
                      value={
                        categoryKeys.includes(category)
                          ? category
                          : "__CUSTOM__"
                      }
                      onValueChange={(v) => {
                        if (v === "__CUSTOM__") {
                          if (categoryKeys.includes(category)) {
                            setCategory("");
                          }
                        } else {
                          setCategory(v);
                        }
                      }}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {categories.map(({ key: c, label }) => (
                          <SelectItem key={c} value={c}>
                            {label}{categoryMeta(c).en ? ` (${categoryMeta(c).en})` : ""}
                          </SelectItem>
                        ))}
                        <SelectItem value="__CUSTOM__">自定义分类…</SelectItem>
                      </SelectContent>
                    </Select>
                    {!categoryKeys.includes(category) && (
                      <Input
                        value={category}
                        onChange={(e) => setCategory(e.target.value)}
                        placeholder="输入新分类名称，如 光影、道具、画风"
                        maxLength={40}
                      />
                    )}
                  </div>
                </Field>

                <Field label="可见性">
                  <Select value={visibility} onValueChange={(v) => setVisibility(v as Visibility)}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {VISIBILITIES.map((v) => (
                        <SelectItem key={v} value={v}>
                          {VISIBILITY_META[v].label} · {VISIBILITY_META[v].desc}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border border-line bg-g0 px-3 py-2">
                <span className="swiss-mono">
                  快捷填充与 AI 辅助
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant={generationJobId ? "secondary" : "ghost"}
                    className={cn(
                      "h-7 px-2.5 text-xs",
                      generationJobId
                        ? "border-accent text-accent"
                        : "text-fg"
                    )}
                    loading={fillingParams}
                    disabled={Boolean(aiBusy) || fillingParams}
                    onClick={() => void handleFillGenerationParams()}
                  >
                    <ClipboardList className="size-3.5" />
                    {generationJobId ? "一键填入生图参数" : "填入最近生图参数"}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2.5 text-xs text-accent"
                    loading={aiBusy === "enhance"}
                    disabled={Boolean(aiBusy) || fillingParams}
                    onClick={() => void runAiAssist("enhance")}
                  >
                    <Wand2 className="size-3.5" />
                    AI 润色补全
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2.5 text-xs"
                    loading={aiBusy === "translate"}
                    disabled={Boolean(aiBusy) || fillingParams}
                    onClick={() => void runAiAssist("translate")}
                  >
                    <Languages className="size-3.5" />
                    中英互译
                  </Button>
                </div>
              </div>

              <Field label="中文提示词" htmlFor="ref-zh">
                <Textarea
                  id="ref-zh"
                  rows={3}
                  value={promptZh}
                  onChange={(e) => setPromptZh(e.target.value)}
                  placeholder="描述姿势、光影、服装材质、镜头感等中文提示词…"
                  className="font-mono text-[13px]"
                />
              </Field>

              <Field label="English Prompt" htmlFor="ref-en">
                <Textarea
                  id="ref-en"
                  rows={3}
                  value={promptEn}
                  onChange={(e) => setPromptEn(e.target.value)}
                  placeholder="Editorial portrait, over-the-shoulder pose, warm studio rim lighting..."
                  className="font-mono text-[13px]"
                />
              </Field>

              <StreamingAssistPanel
                state={assistState}
                mode="full"
                categories={categories}
                onChangeDraft={(patch) =>
                  setAssistState((prev) =>
                    prev.draft
                      ? { ...prev, draft: { ...prev.draft, ...patch } }
                      : prev
                  )
                }
                onCancel={() => assistAbortRef.current?.abort()}
                onRegenerate={() => void runAiAssist(lastAssistActionRef.current)}
                onDiscard={() => setAssistState(INITIAL_STREAMING_ASSIST_STATE)}
                onAdopt={adoptAssistDraft}
                onPickClarification={(cand) => {
                  setTargetHint(cand);
                  void runAiAssist("caption", cand);
                }}
              />

              <Field label="负面提示词 Negative Prompt" htmlFor="ref-neg">
                <Textarea
                  id="ref-neg"
                  rows={2}
                  value={negativePrompt}
                  onChange={(e) => setNegativePrompt(e.target.value)}
                  placeholder="lowres, bad anatomy, extra fingers, watermark..."
                  className="min-h-14 font-sans text-[12.5px]"
                />
              </Field>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="推荐模型" htmlFor="ref-model">
                  <Input
                    id="ref-model"
                    value={modelHint}
                    onChange={(e) => setModelHint(e.target.value)}
                    placeholder="如 Flux.1 / Gemini 2.5 / GPT-Image"
                  />
                </Field>
                <Field label="画面比例" htmlFor="ref-ratio">
                  <div className="flex flex-col gap-1.5">
                    <Input
                      id="ref-ratio"
                      value={aspectRatio}
                      onChange={(e) => setAspectRatio(e.target.value)}
                      placeholder="如 3:4"
                    />
                    <div className="flex flex-wrap gap-1">
                      {ASPECT_PRESETS.map((r) => (
                        <button
                          key={r}
                          type="button"
                          onClick={() => setAspectRatio(r)}
                          className={cn(
                            "border px-1.5 py-0.5 font-mono text-[10.5px] transition-colors",
                            aspectRatio === r
                              ? "border-accent bg-accent font-semibold text-black"
                              : "border-line bg-g0 text-muted hover:text-fg"
                          )}
                        >
                          {r}
                        </button>
                      ))}
                    </div>
                  </div>
                </Field>
              </div>

              {/* Tags */}
              <Field label="标签" hint="输入后按 Enter 或逗号添加">
                <div className="flex flex-wrap items-center gap-1.5 border border-line bg-g0 px-2.5 py-2 focus-within:border-accent">
                  {tags.map((t) => (
                    <span
                      key={t}
                      className="inline-flex items-center gap-1 border border-line bg-g2 px-2 py-0.5 font-mono text-[11px] text-fg"
                    >
                      #{t}
                      <button
                        type="button"
                        onClick={() => setTags((prev) => prev.filter((x) => x !== t))}
                        className="text-muted hover:text-fg"
                        aria-label={`移除标签 ${t}`}
                      >
                        <X className="size-3" />
                      </button>
                    </span>
                  ))}
                  <input
                    value={tagInput}
                    onChange={(e) => setTagInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === ",") {
                        e.preventDefault();
                        addTag(tagInput);
                      } else if (e.key === "Backspace" && !tagInput && tags.length > 0) {
                        setTags((prev) => prev.slice(0, -1));
                      }
                    }}
                    placeholder={tags.length === 0 ? "添加标签，如 棚拍、复古、逆光" : "继续添加…"}
                    className="min-w-24 flex-1 bg-transparent text-sm text-fg placeholder:text-subtle outline-none"
                  />
                </div>
                {availableSuggestions.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1 pt-1">
                    <span className="swiss-mono text-subtle">常用：</span>
                    {availableSuggestions.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => addTag(t.name)}
                        className="border border-line bg-g0 px-2 py-0.5 font-mono text-[11px] text-muted transition-colors hover:border-subtle hover:text-fg"
                      >
                        + {t.name}
                      </button>
                    ))}
                  </div>
                )}
                {quickCategoryTags.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1 pt-1">
                    <span className="swiss-mono text-subtle">快速选择：</span>
                    {quickCategoryTags.map((name) => (
                      <button
                        key={name}
                        type="button"
                        onClick={() => addTag(name)}
                        className="border border-accent px-2 py-0.5 font-mono text-[11px] text-accent transition-colors hover:bg-accent hover:text-black"
                      >
                        + {name}
                      </button>
                    ))}
                  </div>
                )}
              </Field>

              <Field label="创作笔记" htmlFor="ref-notes">
                <Textarea
                  id="ref-notes"
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="补充布光建议、机位参数或穿搭搭配思路…"
                  className="min-h-14"
                />
              </Field>
            </div>
          </DialogBody>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={saving}>
              取消
            </Button>
            <Button type="submit" variant="primary" loading={saving} disabled={uploading}>
              {uploading ? "正在上传图片…" : isEdit ? "保存修改" : "发布参考"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
