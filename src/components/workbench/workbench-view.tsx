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
import { useNsfw } from "@/components/nsfw-provider";
import { copyText, formatRelative } from "@/components/labels";
import { LoginRequiredGate, SectionHero } from "@/components/studio";
import { openCreateReferenceWithDraft } from "@/components/gallery/events";
import { streamAiAssist } from "@/components/ai/stream-assist-client";
import {
  INITIAL_STREAMING_ASSIST_STATE,
  StreamingAssistPanel,
  type StreamingAssistState,
} from "@/components/ai/streaming-assist-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ResizeHandle, usePersistedOptionalSize, usePersistedSize } from "@/components/ui/resizable-panel";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { AnimatePresence, motion } from "motion/react";
import { cn } from "@/lib/utils";
import { DURATION, EASE_EXIT, EASE_INDUSTRIAL } from "@/lib/motion";
import { BeforeAfterSlider } from "./before-after-slider";
import { GeneratingStage } from "./generating-stage";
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
  const { showNsfw } = useNsfw();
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
  const [assistState, setAssistState] = React.useState<StreamingAssistState>(
    INITIAL_STREAMING_ASSIST_STATE
  );
  const [assistPrimaryLang, setAssistPrimaryLang] = React.useState<"en" | "zh">("en");
  const assistAbortRef = React.useRef<AbortController | null>(null);
  const lastAssistActionRef = React.useRef<AiAssistAction>("enhance");

  React.useEffect(() => {
    return () => {
      assistAbortRef.current?.abort();
    };
  }, []);

  // Canvas & History
  const [jobs, setJobs] = React.useState<GenerationJobDTO[]>([]);
  const [activeJob, setActiveJob] = React.useState<GenerationJobDTO | null>(
    null
  );
  const [viewMode, setViewMode] = React.useState<"single" | "compare">("single");
  const [compareIdx, setCompareIdx] = React.useState(0);
  const [copiedPrompt, setCopiedPrompt] = React.useState(false);
  const leftWidth = usePersistedSize("refbox.wbLeftW", 320, 240, 480);
  const rightWidth = usePersistedSize("refbox.wbRightW", 360, 280, 500);
  const stageHeight = usePersistedSize("refbox.wbStageH", 520, 360, 780);
  const presetHeight = usePersistedOptionalSize("refbox.wbPresetH", 72, 320);
  const promptHeight = usePersistedOptionalSize("refbox.wbPromptH", 160, 560);
  const presetBoxRef = React.useRef<HTMLDivElement | null>(null);
  const promptBoxRef = React.useRef<HTMLDivElement | null>(null);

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
    void loadJobs();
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

    api<{ item: PromptItemDTO }>(
      `/api/prompts/${encodeURIComponent(loadPromptId)}${showNsfw ? "?includeNsfw=1" : ""}`
    )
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
        description="登录后可使用多槽位参考组合生图、改图与前后对比。"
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

    assistAbortRef.current?.abort();
    const controller = new AbortController();
    assistAbortRef.current = controller;
    lastAssistActionRef.current = action;

    const hasChinese = /[\u4e00-\u9fa5]/.test(sourceText);
    const defaultLang: "en" | "zh" =
      action === "translate" ? (hasChinese ? "en" : "zh") : "en";
    setAssistPrimaryLang(defaultLang);

    setAssistBusy(action);
    setAssistState({
      status: "running",
      action,
      step: "正在连接 AI 助手…",
      streamText: "",
    });
    try {
      await streamAiAssist(
        {
          action,
          prompt: action === "caption" ? prompt.trim() || undefined : sourceText,
          mediaId: action === "caption" ? firstMedia : undefined,
          contextFragments: fragments.map((f) => ({
            roleKey: f.roleKey,
            roleLabel: f.roleLabel,
            detail: f.detail,
            hasImage: Boolean(f.media),
          })),
          existingFields: {
            promptZh: hasChinese && prompt.trim() ? prompt.trim() : undefined,
            promptEn: !hasChinese && prompt.trim() ? prompt.trim() : undefined,
            negativePrompt: negativePrompt.trim() || undefined,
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
                draft: {
                  promptZh: res.promptZh,
                  promptEn: res.promptEn,
                  negativePrompt:
                    action === "translate" ? undefined : res.negativePrompt,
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
        toast.message("已取消本次 AI 辅助");
      } else {
        setAssistState((prev) => ({
          ...prev,
          status: "error",
          error: errorMessage(err, "AI 辅助调用失败"),
        }));
      }
    } finally {
      if (assistAbortRef.current === controller) {
        setAssistBusy(null);
      }
    }
  };

  const adoptWorkbenchAssist = () => {
    const draft = assistState.draft;
    if (!draft) return;
    const chosen =
      assistPrimaryLang === "zh"
        ? draft.promptZh || draft.promptEn
        : draft.promptEn || draft.promptZh;
    if (chosen.trim()) {
      setPrompt(chosen.trim());
    }
    if (draft.negativePrompt?.trim()) {
      setNegativePrompt(draft.negativePrompt.trim());
    }
    setAssistState(INITIAL_STREAMING_ASSIST_STATE);
    toast.success("已采用 AI 建议提示词");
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
      const sourceIdx = res.job.references.findIndex((r) => r.roleKey === "source");
      if (res.job.mode === "EDIT" && sourceIdx >= 0) {
        setViewMode("compare");
        setCompareIdx(sourceIdx);
      } else {
        setViewMode("single");
        setCompareIdx(0);
      }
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

  const SLOT_LETTERS = "ABCDEFGHIJKL";
  const SLOT_BG = ["bg-g1", "bg-g2", "bg-g3", "bg-g4", "bg-g5"] as const;
  const progressPercent = generating ? Math.min(92, 18 + elapsedSec * 5) : activeJob?.status === "SUCCEEDED" ? 100 : 0;

  return (
    <div className="flex w-full flex-1 flex-col bg-g0">
      <SectionHero
        number="02"
        eyebrow="Workbench / 工作台"
        title="组合参考，生成画面。"
        actions={
          <div className="flex flex-wrap items-center gap-3">
            {(user.role === "ADMIN" || user.permissions?.batchImport) && (
              <Button asChild variant="secondary">
                <Link href="/workbench/batch">
                  <Layers />
                  批量暂存
                </Link>
              </Button>
            )}
            {quota && (
              <div className="flex h-11 items-center gap-2.5 border border-line bg-g1 px-4">
                <span className="swiss-mono">Quota</span>
                <span
                  className={cn(
                    "font-mono text-xs font-bold tabular-nums",
                    !quota.unlimited && quota.remainingToday === 0
                      ? "text-danger"
                      : "text-accent"
                  )}
                >
                  {quota.unlimited || quota.dailyQuota < 0
                    ? `${quota.usedToday} / ∞`
                    : `${quota.usedToday} / ${quota.dailyQuota}`}
                </span>
              </div>
            )}
            <Button
              type="button"
              variant="secondary"
              disabled={generating || !canResetWorkbench}
              onClick={handleNewSession}
              title="清空当前提示词与参考图，并隐藏上一个生图结果"
            >
              清空
            </Button>
            <Button
              type="button"
              variant="primary"
              loading={generating}
              disabled={providers.length === 0 || !finalPrompt.trim()}
              onClick={() => void handleGenerate()}
            >
              {generating ? `生成中 ${elapsedSec}s` : "生成 ▸"}
            </Button>
          </div>
        }
      />

      {/* Empty Provider Onboarding Banner */}
      {providersLoaded && providers.length === 0 && (
        <div className="flex flex-col items-start justify-between gap-4 border-b border-line bg-g1 px-6 py-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 size-5 shrink-0 text-accent" />
            <div>
              <h3 className="text-sm font-semibold text-fg">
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
        </div>
      )}

      {/* Main 3-column Swiss Industrial Workbench (desktop resizable) */}
      <div
        className="grid flex-1 grid-cols-1 border-b border-line xl:grid-cols-[var(--wb-left-w,320px)_1fr_var(--wb-right-w,360px)]"
        style={
          {
            "--wb-left-w": `${leftWidth.size}px`,
            "--wb-right-w": `${rightWidth.size}px`,
            "--wb-stage-h": `${stageHeight.size}px`,
          } as React.CSSProperties
        }
      >
        {/* Column 1: Slots / 参考槽 */}
        <div className="relative flex flex-col border-b border-line bg-g0 xl:border-r xl:border-b-0">
          <ResizeHandle
            axis="x"
            edge="right"
            decorated
            onDelta={leftWidth.adjustBy}
            onReset={leftWidth.reset}
            className="hidden xl:block"
          />
          <div className="flex h-11 items-center justify-between border-b border-line bg-g2 px-5">
            <span className="swiss-mono">Slots / 参考槽</span>
            <span className="font-mono text-[11px] tabular-nums text-muted">
              {fragments.length} / {MAX_FRAGMENTS}
            </span>
          </div>

          {/* Preset quick-add tag bar */}
          <div
            ref={presetBoxRef}
            className="relative flex flex-col gap-2.5 border-b border-line bg-g1 p-3.5"
            style={
              presetHeight.size ? { minHeight: `${presetHeight.size}px` } : undefined
            }
          >
            <ResizeHandle
              axis="y"
              edge="bottom"
              onDelta={(d) =>
                presetHeight.adjustBy(
                  d,
                  presetBoxRef.current?.getBoundingClientRect().height ?? 108
                )
              }
              onReset={presetHeight.reset}
              className="hidden xl:block"
            />
            <div className="flex flex-wrap gap-1">
              {REFERENCE_ROLE_PRESETS.map((preset) => (
                <button
                  key={preset.key}
                  type="button"
                  disabled={fragments.length >= MAX_FRAGMENTS}
                  onClick={() => addFragment(preset.key, preset.label)}
                  className="inline-flex items-center gap-1 border border-line bg-g0 px-2 py-1 font-mono text-[11px] text-fg transition-colors hover:border-accent hover:text-accent disabled:opacity-40"
                >
                  <Plus className="size-3" />
                  {preset.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1.5">
              <div className="relative flex-1">
                <Tag className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-subtle" />
                <Input
                  value={customRoleInput}
                  onChange={(e) => setCustomRoleInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddCustomRole();
                    }
                  }}
                  placeholder="自定义片段标签…"
                  maxLength={20}
                  className="h-8 pl-8 text-xs"
                />
              </div>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="h-8 px-2.5 text-xs"
                disabled={fragments.length >= MAX_FRAGMENTS}
                onClick={handleAddCustomRole}
              >
                添加
              </Button>
            </div>
          </div>

          {/* Slot list */}
          {fragments.length === 0 ? (
            <div className="grid grid-cols-[72px_1fr] border-b border-line bg-g1">
              <div className="swiss-empty-hatch h-[88px] border-r border-line" />
              <div className="flex flex-col justify-center px-4 py-3">
                <span className="swiss-mono">A · 空槽</span>
                <span className="mt-1 text-xs text-subtle">点击上方标签添加参考维度</span>
              </div>
            </div>
          ) : (
            <div className="flex flex-col">
              <AnimatePresence initial={false}>
                {fragments.map((frag, idx) => {
                  const preset = getReferenceRolePreset(frag.roleKey);
                  const isExpanded = expandedUid === frag.uid;
                  const isEditingThis = editingRoleUid === frag.uid;
                  const letter = SLOT_LETTERS[idx] ?? String(idx + 1);
                  const bgClass = SLOT_BG[Math.min(idx, SLOT_BG.length - 1)];
                  const summaryText =
                    frag.detail.trim() ||
                    (frag.media
                      ? frag.mediaLabel || "已挂载参考图"
                      : "+ 填写描述或添加参考");

                  return (
                    <motion.div
                      key={frag.uid}
                      initial={{ opacity: 0, y: -6 }}
                      animate={{
                        opacity: 1,
                        y: 0,
                        transition: { duration: DURATION.base, ease: EASE_INDUSTRIAL },
                      }}
                      exit={{
                        opacity: 0,
                        y: -4,
                        transition: { duration: DURATION.fast, ease: EASE_EXIT },
                      }}
                      className={cn(
                        "border-b border-line transition-[background-color,border-color,box-shadow] duration-150 ease-[var(--ease-press)]",
                        isExpanded ? "bg-g2 shadow-[inset_0_0_0_1px_var(--accent)]" : bgClass
                      )}
                    >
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
                      className="grid cursor-pointer grid-cols-[72px_1fr]"
                    >
                      <div className="relative h-[88px] border-r border-line bg-g0">
                        {frag.media ? (
                          <LoadingImage
                            src={frag.media.thumbUrl}
                            alt={frag.mediaLabel || frag.roleLabel}
                            imageClassName="object-cover"
                            compact
                            retry={false}
                          />
                        ) : (
                          <div className="swiss-empty-hatch size-full" />
                        )}
                      </div>

                      <div className="flex min-w-0 flex-col justify-between px-4 py-2.5">
                        <div className="flex items-center justify-between gap-1">
                          <span
                            className={cn(
                              "font-mono text-[11px] uppercase tracking-[0.08em]",
                              isExpanded ? "text-accent" : "text-muted"
                            )}
                          >
                            {letter} · {frag.roleLabel}
                          </span>
                          <div className="flex items-center gap-0.5">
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
                              className="p-0.5 text-muted hover:text-danger"
                            >
                              <X className="size-3.5" />
                            </button>
                          </div>
                        </div>

                        <div className="truncate text-[13px] font-semibold text-fg">
                          {summaryText}
                        </div>

                        <div className="flex items-center gap-1">
                          <span className="inline-block border border-line px-1.5 py-0.5 font-mono text-[10px] uppercase text-muted">
                            {frag.roleKey.toUpperCase()}-{String(idx + 1).padStart(2, "0")}
                          </span>
                          {frag.media && (
                            <span className="inline-block border border-accent px-1.5 py-0.5 font-mono text-[10px] text-accent">
                              IMG
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="flex flex-col gap-2.5 border-t border-line bg-g1 p-3.5">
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
                              className="w-36 border border-accent bg-g0 px-2 py-0.5 font-mono text-[11px] text-fg outline-none"
                            />
                          ) : (
                            <button
                              type="button"
                              title="点击修改标签名称"
                              onClick={() => {
                                setEditingRoleUid(frag.uid);
                                setEditingRoleText(frag.roleLabel);
                              }}
                              className="font-mono text-[11px] text-muted underline-offset-4 hover:text-accent hover:underline"
                            >
                              标签：{frag.roleLabel}（改名）
                            </button>
                          )}

                          {frag.media ? (
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => openFragmentImagePicker(frag)}
                                className="inline-flex items-center gap-1 font-mono text-[11px] text-muted hover:text-accent"
                              >
                                <RefreshCw className="size-3" />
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
                                className="inline-flex items-center gap-1 font-mono text-[11px] text-muted hover:text-danger"
                              >
                                <X className="size-3" />
                                移除
                              </button>
                            </div>
                          ) : (
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              className="h-7 px-2.5 text-[11px]"
                              onClick={() => openFragmentImagePicker(frag)}
                            >
                              <ImageIcon className="size-3" />
                              选图 / 上传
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
                                className="border border-line bg-g0 px-2 py-0.5 font-mono text-[10.5px] text-muted hover:border-accent hover:text-fg"
                              >
                                + {chip}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                    </motion.div>
                  );
                })}
              </AnimatePresence>
            </div>
          )}

          {fragments.length > 0 && (
            <div className="mt-auto flex items-center justify-between border-t border-line bg-g0 px-5 py-2.5">
              <span className="swiss-mono">{modeBadgeLabel}</span>
              <button
                type="button"
                onClick={() => {
                  setFragments([]);
                  setExpandedUid(null);
                }}
                className="font-mono text-[11px] uppercase text-muted hover:text-danger"
              >
                清空槽位
              </button>
            </div>
          )}
        </div>

        {/* Column 2: Output Canvas / 输出画布 */}
        <div className="flex min-w-0 flex-col border-b border-line bg-g1 xl:border-r xl:border-b-0">
          {/* Output Top Header */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-6 pt-6 pb-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="swiss-mono">Output / 输出</span>
              {activeJob && (
                <span className="font-mono text-[11px] text-muted">
                  {MODE_LABELS[activeJob.mode]} · {activeJob.modelId}
                  {activeJob.durationMs != null ? ` · ${(activeJob.durationMs / 1000).toFixed(1)}s` : ""}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[11px] text-muted">
                {activeJob?.aspectRatio || aspectRatio}
              </span>
              {activeJob?.outputMedia && activeJobRefs.length > 0 && (
                <>
                  {viewMode === "compare" && activeJobRefs.length > 1 && (
                    <div className="flex items-center border border-line bg-g0">
                      {activeJobRefs.map((ref, idx) => (
                        <button
                          key={`${ref.roleKey}-${idx}`}
                          type="button"
                          onClick={() => setCompareIdx(idx)}
                          className={cn(
                            "border-r border-line px-2 py-1 font-mono text-[11px] last:border-r-0",
                            compareIdx === idx
                              ? "bg-accent font-semibold text-black"
                              : "text-muted hover:text-fg"
                          )}
                        >
                          {ref.roleLabel}
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center border border-line bg-g0">
                    <button
                      type="button"
                      onClick={() => setViewMode("single")}
                      className={cn(
                        "inline-flex items-center gap-1 border-r border-line px-2.5 py-1 font-mono text-[11px]",
                        viewMode === "single"
                          ? "bg-g2 text-fg"
                          : "text-muted hover:text-fg"
                      )}
                    >
                      <ImageIcon className="size-3" />
                      单图
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode("compare")}
                      className={cn(
                        "inline-flex items-center gap-1 px-2.5 py-1 font-mono text-[11px]",
                        viewMode === "compare"
                          ? "bg-accent font-semibold text-black"
                          : "text-muted hover:text-fg"
                      )}
                    >
                      <Columns2 className="size-3" />
                      对比
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Checkerboard Stage with 4 corner brackets */}
          <div className="px-6 pb-6">
            <div className="swiss-checker relative flex min-h-[360px] w-full items-center justify-center border border-line p-4 sm:p-6 xl:h-[var(--wb-stage-h,520px)]">
              <ResizeHandle
                axis="y"
                edge="bottom"
                decorated
                onDelta={stageHeight.adjustBy}
                onReset={stageHeight.reset}
                className="hidden xl:block"
              />
              <span aria-hidden="true" className="pointer-events-none absolute -top-px -left-px z-10 size-[14px] border-t-2 border-l-2 border-accent" />
              <span aria-hidden="true" className="pointer-events-none absolute -top-px -right-px z-10 size-[14px] border-t-2 border-r-2 border-accent" />
              <span aria-hidden="true" className="pointer-events-none absolute -bottom-px -left-px z-10 size-[14px] border-b-2 border-l-2 border-accent" />
              <span aria-hidden="true" className="pointer-events-none absolute -bottom-px -right-px z-10 size-[14px] border-b-2 border-r-2 border-accent" />

              {generating ? (
                <GeneratingStage
                  modelId={modelId}
                  modeLabel={modeBadgeLabel}
                  aspectRatio={aspectRatio}
                  elapsedSec={elapsedSec}
                  progressPercent={progressPercent}
                  refCount={attachedImageFragments.length}
                />
              ) : activeJob?.status === "FAILED" ? (
                <div className="flex max-w-md flex-col items-center gap-3 border border-danger bg-g0 p-6 text-center">
                  <AlertCircle className="size-7 text-danger" />
                  <div className="text-sm font-semibold text-danger">
                    本次生成失败
                  </div>
                  <p className="text-xs leading-relaxed text-muted">
                    {activeJob.errorMessage || "上游接口返回异常"}
                  </p>
                </div>
              ) : activeJob?.outputMedia ? (
                <div className="relative flex h-[min(58dvh,520px)] w-full items-center justify-center xl:h-full">
                  {viewMode === "compare" && activeBeforeRef ? (
                    <BeforeAfterSlider
                      beforeUrl={activeBeforeRef.media.url}
                      afterUrl={activeJob.outputMedia.url}
                      beforeLabel={
                        activeBeforeRef.roleKey === "source"
                          ? "原图"
                          : `${activeBeforeRef.roleLabel}参考`
                      }
                      afterLabel={
                        activeBeforeRef.roleKey === "source"
                          ? "改后"
                          : "After · 生成成图"
                      }
                    />
                  ) : (
                    <>
                      <LoadingImage
                        key={activeJob.outputMedia.url}
                        src={activeJob.outputMedia.url}
                        alt="生成结果"
                      />
                      <a
                        href={activeJob.outputMedia.url}
                        target="_blank"
                        rel="noreferrer"
                        className="absolute bottom-2 right-2 inline-flex size-8 items-center justify-center border border-line bg-g0 text-fg hover:border-accent hover:text-accent"
                        title="在新标签页查看原图"
                      >
                        <Maximize2 className="size-3.5" />
                      </a>
                    </>
                  )}
                </div>
              ) : (
                <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
                  <div className="flex size-14 items-center justify-center border border-line bg-g1 text-accent">
                    <Layers className="size-6" />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-fg">
                      {jobs.length > 0 ? "全新画布 · 准备就绪" : "准备就绪 · 等待首次生成"}
                    </h3>
                    <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-muted">
                      在右侧输入提示词或从左侧添加参考槽，点击「生成 ▸」开始创作。
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Canvas Bottom Action Bar */}
          {activeJob?.outputMedia && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-g0 px-6 py-3">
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
                  variant="secondary"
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
                      <Check className="size-3.5 text-accent" />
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

          {/* Generation History Strip */}
          <div className="mt-auto border-t border-line bg-g0 p-4">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <History className="size-3.5 text-accent" />
                <span className="swiss-mono text-fg">生图历史回溯 ({jobs.length})</span>
              </div>
              <div className="flex items-center gap-2">
                <Link href="/workbench/history" className="swiss-mono hover:text-accent">
                  全部历史 →
                </Link>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-xs"
                  onClick={() => void loadJobs()}
                >
                  <RotateCcw className="size-3" />
                  刷新
                </Button>
              </div>
            </div>

            {jobs.length === 0 ? (
              <p className="py-4 text-center font-mono text-[11px] text-subtle">
                暂无历史生成记录
              </p>
            ) : (
              <div className="no-scrollbar flex gap-0 overflow-x-auto border border-line">
                {jobs.map((job, idx) => {
                  const selected = activeJob?.id === job.id;
                  return (
                    <div
                      key={job.id}
                      className={cn(
                        "group relative flex w-32 shrink-0 flex-col border-r border-line last:border-r-0",
                        selected ? "bg-g2 shadow-[inset_0_0_0_1px_var(--accent)]" : SLOT_BG[idx % 5]
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setActiveJob(job);
                          const sourceIdx = job.references.findIndex(
                            (r) => r.roleKey === "source"
                          );
                          if (job.mode === "EDIT" && sourceIdx >= 0) {
                            setViewMode("compare");
                            setCompareIdx(sourceIdx);
                          } else {
                            setViewMode("single");
                            setCompareIdx(0);
                          }
                        }}
                        className="relative aspect-[3/4] w-full overflow-hidden bg-g0 text-left"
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
                          <div className="flex size-full flex-col items-center justify-center gap-1 p-2 text-center font-mono text-[11px] text-danger">
                            <AlertCircle className="size-4" />
                            <span>
                              {job.status === "FAILED" ? "FAILED" : job.status}
                            </span>
                          </div>
                        )}
                        <span className="absolute top-0 left-0 border-r border-b border-line bg-g0 px-1.5 py-0.5 font-mono text-[10px] text-fg">
                          {MODE_LABELS[job.mode]}
                        </span>
                      </button>

                      <div className="flex items-center justify-between gap-1 border-t border-line px-2 py-1.5">
                        <span className="truncate font-mono text-[10px] text-muted">
                          {formatRelative(job.createdAt)}
                        </span>
                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            title="恢复本次参数到控制台"
                            onClick={() => handleReloadJobParams(job)}
                            className="p-0.5 text-muted hover:text-fg"
                          >
                            <RotateCcw className="size-3" />
                          </button>
                          <button
                            type="button"
                            title="删除记录"
                            onClick={() => void handleDeleteJob(job.id)}
                            className="p-0.5 text-muted hover:text-danger"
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
          </div>
        </div>

        {/* Column 3: Prompt + Parameters + Status */}
        <div className="relative flex flex-col bg-g0">
          <ResizeHandle
            axis="x"
            edge="left"
            decorated
            onDelta={(delta) => rightWidth.adjustBy(-delta)}
            onReset={rightWidth.reset}
            className="hidden xl:block"
          />
          <div className="flex h-11 items-center justify-between border-b border-line bg-g0 px-5">
            <span className="swiss-mono">Prompt / 提示词</span>
            <div className="flex items-center gap-1">
              {attachedImageFragments.length > 0 && (
                <button
                  type="button"
                  disabled={Boolean(assistBusy) || generating}
                  onClick={() => void handleAssist("caption")}
                  className="px-1.5 py-0.5 font-mono text-[11px] text-accent hover:bg-g2 disabled:opacity-40"
                >
                  反推
                </button>
              )}
              <button
                type="button"
                disabled={Boolean(assistBusy) || generating}
                onClick={() => void handleAssist("enhance")}
                className="px-1.5 py-0.5 font-mono text-[11px] text-muted hover:bg-g2 hover:text-fg disabled:opacity-40"
              >
                润色
              </button>
              <button
                type="button"
                disabled={Boolean(assistBusy) || generating}
                onClick={() => void handleAssist("translate")}
                className="px-1.5 py-0.5 font-mono text-[11px] text-muted hover:bg-g2 hover:text-fg disabled:opacity-40"
              >
                EN | 中
              </button>
            </div>
          </div>

          <div
            ref={promptBoxRef}
            className="relative flex flex-col gap-3 p-4"
            style={
              promptHeight.size ? { minHeight: `${promptHeight.size}px` } : undefined
            }
          >
            <ResizeHandle
              axis="y"
              edge="bottom"
              onDelta={(d) =>
                promptHeight.adjustBy(
                  d,
                  promptBoxRef.current?.getBoundingClientRect().height ?? 200
                )
              }
              onReset={promptHeight.reset}
              className="hidden xl:block"
            />
            <Textarea
              rows={5}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={
                hasSourceFragment
                  ? "填写整体补充与画面要求（基准原图片段可在左侧细化）…"
                  : activeFragmentPromptCount > 0
                    ? "可选：补充整体构图、画风、氛围等全局描述…"
                    : "必填：输入画面描述（支持中英文），或点击左侧添加片段…"
              }
              className="min-h-28 flex-1 font-mono text-[12.5px]"
              required={activeFragmentPromptCount === 0}
            />

            <StreamingAssistPanel
              state={assistState}
              mode="single"
              primaryLang={assistPrimaryLang}
              onChangePrimaryLang={setAssistPrimaryLang}
              onChangeDraft={(patch) =>
                setAssistState((prev) =>
                  prev.draft
                    ? { ...prev, draft: { ...prev.draft, ...patch } }
                    : prev
                )
              }
              onCancel={() => assistAbortRef.current?.abort()}
              onRegenerate={() => void handleAssist(lastAssistActionRef.current)}
              onDiscard={() => setAssistState(INITIAL_STREAMING_ASSIST_STATE)}
              onAdopt={adoptWorkbenchAssist}
            />

            <button
              type="button"
              onClick={() => setShowNegative((v) => !v)}
              className="flex items-center justify-between text-left font-mono text-[11px] uppercase text-muted hover:text-fg"
            >
              <span className="flex items-center gap-1.5">
                <SlidersHorizontal className="size-3" />
                Negative Prompt
              </span>
              {showNegative ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
            </button>
            {showNegative && (
              <Textarea
                rows={2}
                value={negativePrompt}
                onChange={(e) => setNegativePrompt(e.target.value)}
                placeholder="lowres, bad anatomy, extra fingers, watermark..."
                className="min-h-14 font-mono text-[12px]"
              />
            )}
          </div>

          {/* PARAMETERS */}
          <div className="flex h-11 items-center justify-between border-y border-line bg-g2 px-5">
            <span className="swiss-mono">Parameters</span>
            <Link
              href={isAdmin ? "/admin?tab=ai" : "/profile"}
              className="inline-flex items-center gap-1 font-mono text-[11px] text-muted hover:text-accent"
            >
              <Settings2 className="size-3" />
              模型管理
            </Link>
          </div>

          <div className="flex flex-col">
            <div className="flex min-h-[44px] items-center justify-between gap-3 border-b border-line bg-g1 px-5 py-2">
              <span className="text-xs text-muted">渠道</span>
              <Select
                value={providerId}
                onValueChange={setProviderId}
                disabled={providers.length === 0}
              >
                <SelectTrigger className="h-8 w-48 border-line bg-g0 font-mono text-xs">
                  <SelectValue placeholder="暂无渠道" />
                </SelectTrigger>
                <SelectContent>
                  {providers.map((p) => (
                    <SelectItem key={p.id} value={p.id} className="text-xs">
                      {p.name} ({p.scope === "USER" ? "个人" : "全局"})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex min-h-[44px] items-center justify-between gap-3 border-b border-line bg-g2 px-5 py-2">
              <span className="text-xs text-muted">模型</span>
              <Select
                value={modelId}
                onValueChange={setModelId}
                disabled={!selectedProvider}
              >
                <SelectTrigger className="h-8 w-48 border-line bg-g0 font-mono text-xs">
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

            <div className="flex min-h-[44px] items-center justify-between gap-2 border-b border-line bg-g3 px-5 py-2">
              <span className="text-xs text-muted">比例</span>
              <div className="flex flex-wrap justify-end gap-1">
                {ASPECT_OPTIONS.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setAspectRatio(r)}
                    className={cn(
                      "border px-2 py-0.5 font-mono text-[11px] transition-colors",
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

            <div className="flex min-h-[44px] items-center justify-between gap-3 border-b border-line bg-g4 px-5 py-2">
              <span className="text-xs text-muted">模式</span>
              <span className="font-mono text-xs text-fg">{modeBadgeLabel}</span>
            </div>
          </div>

          {/* STATUS */}
          <div className="mt-5 flex h-11 items-center justify-between border-y border-line bg-g2 px-5">
            <span className="swiss-mono">Status</span>
            <span className="font-mono text-[11px] tabular-nums text-accent">
              {generating ? `${progressPercent}%` : activeJob?.status ?? "READY"}
            </span>
          </div>

          <div className="px-5 pt-4">
            <div className="h-1 w-full overflow-hidden bg-line">
              <div
                className="h-full w-full origin-left bg-accent transition-transform duration-300 ease-[var(--ease-out-expo)]"
                style={{
                  transform: `scaleX(${Math.max(0, Math.min(100, progressPercent)) / 100})`,
                }}
              />
            </div>
            <p className="mt-3 font-mono text-[11px] uppercase text-muted">
              {generating
                ? `生成中 · 已耗时 ${elapsedSec}S`
                : activeFragmentPromptCount > 0
                  ? `已就绪 · 将自动合并 ${activeFragmentPromptCount} 个片段`
                  : finalPrompt.trim()
                    ? "已就绪 · 点击生成"
                    : "请输入画面描述或添加参考片段"}
            </p>
          </div>

          <div className="mt-auto p-5">
            <Button
              type="button"
              variant="primary"
              size="lg"
              className="w-full"
              loading={generating}
              disabled={providers.length === 0 || !finalPrompt.trim()}
              onClick={() => void handleGenerate()}
            >
              {!generating && <Sparkles />}
              {generateButtonLabel}
            </Button>
          </div>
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
