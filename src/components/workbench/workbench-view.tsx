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
  GitBranch,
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
  GenerateImageRequest,
  GenerateImageResponse,
  GenerationJobDTO,
  GenerationJobsListResponse,
  GenerationMode,
  GenerationParamsFillResponse,
  ImageModelExtraParam,
  MediaAssetDTO,
  PromptCategory,
  PromptItemDTO,
  SafeUser,
  UserQuotaSummary,
  WorkbenchFragmentPatch,
} from "@/types/api";
import { ApiError, api, errorMessage } from "@/hooks/api";
import { pollGenerationJob, submitAndPollGenerationJob } from "@/hooks/ai-generation";
import { pickImageSize } from "@/lib/ai/image-model-profiles";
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
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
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
import { SECTION_INTRO_MS, SectionGenerationDisplay, type GenerationPhase } from "./section-generation-display";
import { ReferencePickerModal } from "./reference-picker-modal";
import { WorkbenchChat, type ChatGeneration, type ChatTurn, type WorkbenchChatDraft } from "./workbench-chat";
import { CrossBatchWorkbench } from "./cross/cross-batch-workbench";

const WORKBENCH_MODE_STORAGE_KEY = "refbox.workbench.mode.v1";
const WORKBENCH_STATE_PREFIX = "refbox.workbench.state.v1:";
const WORKBENCH_CHAT_ARCHIVE_PREFIX = "refbox.workbench.chatByGroup.v1:";
const MAX_CHAT_ARCHIVE_GROUPS = 30;

interface PersistedWorkbenchState {
  providerId: string;
  modelId: string;
  fragments: WorkbenchFragment[];
  prompt: string;
  negativePrompt: string;
  showNegative: boolean;
  requestedAspectRatio?: string;
  requestedResolution?: string;
  requestedQuality?: string;
  requestedN?: number;
  extraParamValues: Record<string, string | number | boolean>;
  showAdvancedParams: boolean;
  parentBranch: { jobId: string; mediaId: string } | null;
  activeJobId: string | null;
  seriesJobId: string | null;
  centerView: "output" | "chat";
  chatTurns: ChatTurn[];
  chatGenerations: Record<string, ChatGeneration>;
  adoptedTurn: string | null;
}

interface ArchivedGroupChat {
  turns: ChatTurn[];
  generations: Record<string, ChatGeneration>;
  adoptedTurn: string | null;
  updatedAt: number;
}

function sanitizeChatTurns(turns: ChatTurn[]): ChatTurn[] {
  return turns
    .slice(-40)
    .map(({ progress: _progress, ...rest }) => rest);
}

function readPersistedWorkbenchState(userId: string): PersistedWorkbenchState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(`${WORKBENCH_STATE_PREFIX}${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedWorkbenchState>;
    if (!parsed || typeof parsed !== "object") return null;
    return {
      providerId: typeof parsed.providerId === "string" ? parsed.providerId : "",
      modelId: typeof parsed.modelId === "string" ? parsed.modelId : "",
      fragments: Array.isArray(parsed.fragments) ? parsed.fragments : [],
      prompt: typeof parsed.prompt === "string" ? parsed.prompt : "",
      negativePrompt: typeof parsed.negativePrompt === "string" ? parsed.negativePrompt : "",
      showNegative: Boolean(parsed.showNegative),
      requestedAspectRatio: typeof parsed.requestedAspectRatio === "string" ? parsed.requestedAspectRatio : undefined,
      requestedResolution: typeof parsed.requestedResolution === "string" ? parsed.requestedResolution : undefined,
      requestedQuality: typeof parsed.requestedQuality === "string" ? parsed.requestedQuality : undefined,
      requestedN: typeof parsed.requestedN === "number" ? parsed.requestedN : undefined,
      extraParamValues: parsed.extraParamValues && typeof parsed.extraParamValues === "object" ? parsed.extraParamValues : {},
      showAdvancedParams: Boolean(parsed.showAdvancedParams),
      parentBranch: parsed.parentBranch && typeof parsed.parentBranch.jobId === "string" && typeof parsed.parentBranch.mediaId === "string"
        ? parsed.parentBranch
        : null,
      activeJobId: typeof parsed.activeJobId === "string" ? parsed.activeJobId : null,
      seriesJobId: typeof parsed.seriesJobId === "string" ? parsed.seriesJobId : null,
      centerView: parsed.centerView === "chat" ? "chat" : "output",
      chatTurns: Array.isArray(parsed.chatTurns) ? parsed.chatTurns : [],
      chatGenerations: parsed.chatGenerations && typeof parsed.chatGenerations === "object" ? parsed.chatGenerations : {},
      adoptedTurn: typeof parsed.adoptedTurn === "string" ? parsed.adoptedTurn : null,
    };
  } catch {
    return null;
  }
}

function readChatArchiveForGroup(userId: string, groupId: string): ArchivedGroupChat | null {
  if (typeof window === "undefined" || !groupId) return null;
  try {
    const raw = window.localStorage.getItem(`${WORKBENCH_CHAT_ARCHIVE_PREFIX}${userId}`);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, ArchivedGroupChat>;
    const entry = map?.[groupId];
    if (!entry || !Array.isArray(entry.turns)) return null;
    return entry;
  } catch {
    return null;
  }
}

function writeChatArchiveForGroup(
  userId: string,
  groupId: string,
  entry: ArchivedGroupChat
): void {
  if (typeof window === "undefined" || !groupId) return;
  try {
    const key = `${WORKBENCH_CHAT_ARCHIVE_PREFIX}${userId}`;
    const raw = window.localStorage.getItem(key);
    const map: Record<string, ArchivedGroupChat> = raw ? JSON.parse(raw) : {};
    map[groupId] = { ...entry, turns: sanitizeChatTurns(entry.turns) };
    const entries = Object.entries(map)
      .sort((a, b) => (b[1]?.updatedAt ?? 0) - (a[1]?.updatedAt ?? 0))
      .slice(0, MAX_CHAT_ARCHIVE_GROUPS);
    window.localStorage.setItem(key, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // ignore storage quota errors
  }
}

const MAX_FRAGMENTS = 12;
const MAX_REFERENCE_IMAGES = 8;
const ASPECT_OPTIONS = ["1:1", "3:4", "4:3", "9:16", "16:9"];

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

function makeEditSource(media: MediaAssetDTO, mediaLabel?: string, uid = makeUid()): WorkbenchFragment {
  return {
    uid,
    roleKey: "source",
    roleLabel: "基准原图",
    detail: buildAutoBasePromptLine("source", "基准原图", 1),
    media,
    mediaLabel,
  };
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

type GenerationFailure = {
  message: string;
  payload: GenerateImageRequest;
  chatTurn: string | null;
  latest?: GenerateImageResponse;
  canRetry: boolean;
};

interface GenerateOverride {
  fragments: WorkbenchFragment[];
  prompt: string;
  negativePrompt: string;
  chatTurn: string;
}

function resolveVisibleExtraParams(
  extraParams: ImageModelExtraParam[] | undefined,
  op: "generate" | "edit",
  extraParamValues: Record<string, string | number | boolean>
): ImageModelExtraParam[] {
  const list = (extraParams ?? []).filter((param) => {
    if (param.visibleInWorkbench === false) return false;
    if (param.operations && !param.operations.includes(op)) return false;
    return true;
  });
  return list.filter((param) => {
    if (!param.dependsOn) return true;
    const depVal = Object.hasOwn(extraParamValues, param.dependsOn.key)
      ? extraParamValues[param.dependsOn.key]
      : list.find((p) => p.key === param.dependsOn?.key)?.defaultValue;
    return depVal === param.dependsOn.equals;
  });
}

const GENERATION_LABELS: Record<GenerationPhase, string> = {
  idle: "已就绪",
  submitting: "正在提交",
  queued: "排队中",
  running: "正在生成",
  succeeded: "生成完成",
  failed: "生成失败",
};

export function WorkbenchView() {
  const { user, loading: authLoading, isAdmin } = useAuth();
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

  return <WorkbenchWorkspace key={user.id} user={user} isAdmin={isAdmin} />;
}

function WorkbenchWorkspace({ user, isAdmin }: { user: SafeUser; isAdmin: boolean }) {
  const { showNsfw } = useNsfw();
  const searchParams = useSearchParams();
  const loadPromptId = searchParams.get("loadPromptId");
  const restoreJobId = searchParams.get("restoreJobId");
  const requestedMode = searchParams.get("mode");

  const [workbenchMode, setWorkbenchMode] = React.useState<"single" | "cross">(() => {
    if (requestedMode === "cross") return "cross";
    if (requestedMode === "edit" || loadPromptId || restoreJobId) return "single";
    if (typeof window !== "undefined") {
      try {
        if (window.localStorage.getItem(WORKBENCH_MODE_STORAGE_KEY) === "cross") {
          return "cross";
        }
      } catch {
        // ignore storage access errors
      }
    }
    return "single";
  });

  const handleChangeWorkbenchMode = React.useCallback((next: "single" | "cross") => {
    setWorkbenchMode(next);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(WORKBENCH_MODE_STORAGE_KEY, next);
      } catch {
        // ignore
      }
    }
  }, []);

  const [providers, setProviders] = React.useState<AvailableAiProviderOption[]>(
    []
  );
  const [quota, setQuota] = React.useState<UserQuotaSummary | null>(null);
  const [providersLoaded, setProvidersLoaded] = React.useState(false);
  const [providersLoadFailed, setProvidersLoadFailed] = React.useState(false);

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
  const [requestedAspectRatio, setAspectRatio] = React.useState<string>();
  const [requestedResolution, setResolution] = React.useState<string>();
  const [requestedQuality, setQuality] = React.useState<string>();
  const [requestedN, setRequestedN] = React.useState<number>();
  const [extraParamValues, setExtraParamValues] = React.useState<Record<string, string | number | boolean>>({});
  const [showAdvancedParams, setShowAdvancedParams] = React.useState(false);
  const [parentBranch, setParentBranch] = React.useState<{ jobId: string; mediaId: string } | null>(null);
  const [replayConfirm, setReplayConfirm] = React.useState<{
    job: GenerationJobDTO;
    warnings: string[];
  } | null>(null);
  const [selectingCandidate, setSelectingCandidate] = React.useState(false);
  const [seriesChainJobs, setSeriesChainJobs] = React.useState<GenerationJobDTO[]>([]);

  const [pickerReq, setPickerReq] = React.useState<PickerRequest | null>(null);
  const [generationPhase, setGenerationPhase] = React.useState<GenerationPhase>("idle");
  const [generationStartedAt, setGenerationStartedAt] = React.useState<number | null>(null);
  const [generationFailure, setGenerationFailure] = React.useState<GenerationFailure | null>(null);
  const generating = generationPhase === "submitting" || generationPhase === "queued" || generationPhase === "running";
  const [elapsedSec, setElapsedSec] = React.useState(0);
  const [assistBusy, setAssistBusy] = React.useState<AiAssistAction | null>(
    null
  );
  const [assistState, setAssistState] = React.useState<StreamingAssistState>(
    INITIAL_STREAMING_ASSIST_STATE
  );
  const [assistPrimaryLang, setAssistPrimaryLang] = React.useState<"en" | "zh">("en");
  const assistAbortRef = React.useRef<AbortController | null>(null);
  const generateAbortRef = React.useRef<AbortController | null>(null);
  const [chatGenerations, setChatGenerations] = React.useState<Record<string, ChatGeneration>>({});
  const [adoptedTurn, setAdoptedTurn] = React.useState<string | null>(null);
  const [seriesJob, setSeriesJob] = React.useState<GenerationJobDTO | null>(null);
  const [chatSession, setChatSession] = React.useState(0);
  const [initialChatTurns, setInitialChatTurns] = React.useState<ChatTurn[]>([]);
  const chatTurnsRef = React.useRef<ChatTurn[]>([]);
  const [chatTurnsVersion, setChatTurnsVersion] = React.useState(0);
  const [stateHydrated, setStateHydrated] = React.useState(false);
  const pendingRestoreIdsRef = React.useRef<{ activeJobId: string | null; seriesJobId: string | null } | null>(null);
  const [centerView, setCenterView] = React.useState<"output" | "chat">("output");
  const lastAssistActionRef = React.useRef<AiAssistAction>("enhance");

  React.useEffect(() => {
    return () => {
      assistAbortRef.current?.abort();
      generateAbortRef.current?.abort();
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
    const startedAt = performance.now();
    const id = window.setInterval(() => setElapsedSec(Math.floor((performance.now() - startedAt) / 1000)), 1000);
    return () => window.clearInterval(id);
  }, [generating]);

  React.useEffect(() => {
    if (generationPhase !== "succeeded" && generationPhase !== "failed") return;
    const holdMs = generationPhase === "succeeded" ? 760 : 1100;
    const introRemaining = generationStartedAt === null
      ? 0
      : Math.max(0, generationStartedAt + SECTION_INTRO_MS - performance.now());
    const timer = window.setTimeout(() => setGenerationPhase("idle"), holdMs + introRemaining);
    return () => window.clearTimeout(timer);
  }, [generationPhase, generationStartedAt]);

  const loadProviders = React.useCallback(async () => {
    setProvidersLoaded(false);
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
      setProvidersLoadFailed(false);
    } catch {
      setProvidersLoadFailed(true);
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
        const pending = pendingRestoreIdsRef.current;
        if (pending) {
          pendingRestoreIdsRef.current = null;
          const resolveJobById = async (id: string | null): Promise<GenerationJobDTO | null> => {
            if (!id) return null;
            const local = res.items.find((j) => j.id === id);
            if (local) return local;
            try {
              const single = await api<{ job: GenerationJobDTO }>(`/api/ai/jobs/${encodeURIComponent(id)}`);
              return single.job;
            } catch {
              return null;
            }
          };
          const [restoredActive, restoredSeries] = await Promise.all([
            resolveJobById(pending.activeJobId),
            resolveJobById(pending.seriesJobId),
          ]);
          if (restoredActive) setActiveJob((prev) => prev ?? restoredActive);
          if (restoredSeries) setSeriesJob((prev) => prev ?? restoredSeries);
        } else if (options?.autoSelect) {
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

  const hydratedUserRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!user) return;
    if (hydratedUserRef.current !== user.id) {
      hydratedUserRef.current = user.id;
      if (!loadPromptId && !restoreJobId) {
        const saved = readPersistedWorkbenchState(user.id);
        if (saved) {
          if (saved.providerId) setProviderId(saved.providerId);
          if (saved.modelId) setModelId(saved.modelId);
          setFragments(saved.fragments);
          setPrompt(saved.prompt);
          setNegativePrompt(saved.negativePrompt);
          setShowNegative(saved.showNegative);
          setAspectRatio(saved.requestedAspectRatio);
          setResolution(saved.requestedResolution);
          setQuality(saved.requestedQuality);
          setRequestedN(saved.requestedN);
          setExtraParamValues(saved.extraParamValues);
          setShowAdvancedParams(saved.showAdvancedParams);
          setParentBranch(saved.parentBranch);
          setCenterView(saved.centerView);
          setChatGenerations(saved.chatGenerations);
          setAdoptedTurn(saved.adoptedTurn);
          setInitialChatTurns(saved.chatTurns);
          chatTurnsRef.current = saved.chatTurns;
          setChatSession((s) => s + 1);
          if (saved.activeJobId || saved.seriesJobId) {
            pendingRestoreIdsRef.current = {
              activeJobId: saved.activeJobId,
              seriesJobId: saved.seriesJobId,
            };
          }
        }
      }
      setStateHydrated(true);
    }
    void loadProviders();
    void loadJobs();
  }, [user, loadPromptId, restoreJobId, loadProviders, loadJobs]);

  React.useEffect(() => {
    if (!user || !stateHydrated) return;
    const timer = window.setTimeout(() => {
      const payload: PersistedWorkbenchState = {
        providerId,
        modelId,
        fragments,
        prompt,
        negativePrompt,
        showNegative,
        requestedAspectRatio,
        requestedResolution,
        requestedQuality,
        requestedN,
        extraParamValues,
        showAdvancedParams,
        parentBranch,
        activeJobId: activeJob?.id ?? null,
        seriesJobId: seriesJob?.id ?? null,
        centerView,
        chatTurns: sanitizeChatTurns(chatTurnsRef.current),
        chatGenerations,
        adoptedTurn,
      };
      try {
        window.localStorage.setItem(
          `${WORKBENCH_STATE_PREFIX}${user.id}`,
          JSON.stringify(payload)
        );
      } catch {
        // ignore quota errors
      }
      const groupId = seriesJob?.groupId ?? activeJob?.groupId;
      if (groupId && (chatTurnsRef.current.length > 0 || Object.keys(chatGenerations).length > 0)) {
        writeChatArchiveForGroup(user.id, groupId, {
          turns: chatTurnsRef.current,
          generations: chatGenerations,
          adoptedTurn,
          updatedAt: Date.now(),
        });
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [
    user,
    stateHydrated,
    providerId,
    modelId,
    fragments,
    prompt,
    negativePrompt,
    showNegative,
    requestedAspectRatio,
    requestedResolution,
    requestedQuality,
    requestedN,
    extraParamValues,
    showAdvancedParams,
    parentBranch,
    activeJob?.id,
    activeJob?.groupId,
    seriesJob?.id,
    seriesJob?.groupId,
    centerView,
    chatTurnsVersion,
    chatGenerations,
    adoptedTurn,
  ]);

  const selectedProvider = React.useMemo(
    () => providers.find((p) => p.id === providerId) ?? null,
    [providers, providerId]
  );

  React.useEffect(() => {
    if (!providersLoaded || providersLoadFailed) return;
    if (!selectedProvider) {
      setModelId("");
      return;
    }
    if (!modelId || !selectedProvider.models.includes(modelId)) {
      setModelId(
        selectedProvider.defaultModel ?? selectedProvider.models[0] ?? ""
      );
    }
  }, [providersLoaded, providersLoadFailed, selectedProvider, modelId]);

  const profiles = selectedProvider?.imageModelProfiles;
  const imageProfile = profiles && Object.hasOwn(profiles, modelId) ? profiles[modelId] : undefined;
  const imageSize = imageProfile ? pickImageSize(imageProfile, requestedAspectRatio, requestedResolution) : undefined;
  const generalRatio = requestedAspectRatio && ASPECT_OPTIONS.includes(requestedAspectRatio)
    ? requestedAspectRatio
    : "3:4";
  const aspectRatio = imageSize?.aspectRatio ?? generalRatio;
  const ratioOptions = imageProfile ? [...new Set(imageProfile.sizes.map((size) => size.aspectRatio))] : ASPECT_OPTIONS;
  const resolutionOptions = imageProfile?.sizes.filter((size) => size.aspectRatio === aspectRatio) ?? [];
  const quality = requestedQuality && imageProfile?.qualities.includes(requestedQuality)
    ? requestedQuality
    : imageProfile?.defaultQuality;
  const referenceLimit = Math.min(imageProfile?.maxReferences ?? MAX_REFERENCE_IMAGES, MAX_REFERENCE_IMAGES);
  const maxN = imageProfile?.maxN ?? 1;
  const effectiveN = Math.min(maxN, Math.max(1, requestedN ?? imageProfile?.defaultN ?? 1));
  const currentOp: "generate" | "edit" =
    attachedImageFragments.length > 0 && imageProfile?.referenceMode === "edit" ? "edit" : "generate";
  const visibleExtraParams = React.useMemo(
    () => resolveVisibleExtraParams(imageProfile?.extraParams, currentOp, extraParamValues),
    [imageProfile?.extraParams, currentOp, extraParamValues]
  );

  const activeGroupId = activeJob?.groupId ?? seriesJob?.groupId ?? null;
  React.useEffect(() => {
    if (!user || !activeGroupId) {
      setSeriesChainJobs([]);
      return;
    }
    let cancelled = false;
    const localChain = jobs
      .filter((j) => j.groupId === activeGroupId)
      .sort((a, b) => a.createdAt - b.createdAt);
    setSeriesChainJobs(localChain);

    void api<GenerationJobsListResponse>(
      `/api/ai/jobs?groupId=${encodeURIComponent(activeGroupId)}&page=1&pageSize=50`
    )
      .then((res) => {
        if (!cancelled) {
          setSeriesChainJobs([...res.items].sort((a, b) => a.createdAt - b.createdAt));
        }
      })
      .catch(() => {
        // keep local chain fallback
      });
    return () => {
      cancelled = true;
    };
  }, [user, activeGroupId, jobs]);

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
    if (!frag.media && attachedImageFragments.length >= referenceLimit) {
      toast.message(referenceLimit === 0 ? "当前模型不支持参考图" : `当前模型最多可挂载 ${referenceLimit} 张参考图`);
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

  const buildChatSubmission = (draft: WorkbenchChatDraft) => {
    const roleKey = (role: { roleKey: string; roleLabel?: string }) =>
      role.roleKey === "custom" ? `custom:${role.roleLabel ?? ""}` : role.roleKey;
    const pickPatchDetail = (patch: WorkbenchFragmentPatch) =>
      (draft.language === "en" ? patch.detailEn || patch.detailZh : patch.detailZh || patch.detailEn || "").trim();
    const patches = draft.fragmentPatches ?? [];
    const findPatch = (fragment: { uid?: string; roleKey: string; roleLabel?: string }) => {
      if (fragment.uid) {
        const byUid = patches.find((patch) => patch.uid && patch.uid === fragment.uid);
        if (byUid) return byUid;
      }
      const targetKey = roleKey(fragment);
      return patches.find((patch) => {
        if (patch.roleLabel) {
          return roleKey(patch) === targetKey;
        }
        return patch.roleKey === fragment.roleKey;
      });
    };

    const replacementRoles = new Set(draft.references.map(roleKey));
    const retained = fragments
      .filter((fragment) =>
        !(draft.target && fragment.roleKey === "source") && !replacementRoles.has(roleKey(fragment))
      )
      .map((fragment) => {
        const patch = findPatch(fragment);
        return patch ? { ...fragment, detail: pickPatchDetail(patch) } : fragment;
      });
    const reused: WorkbenchFragment[] = draft.references.map((reference, index) => {
      const patch = findPatch(reference);
      const existing = fragments.find(
        (fragment) => roleKey(fragment) === roleKey(reference) && fragment.detail.trim().length > 0
      );
      const detail = patch
        ? pickPatchDetail(patch)
        : existing
          ? existing.detail
          : "";
      return {
        uid: `chat-${reference.mediaId}-${roleKey(reference)}-${index}`,
        roleKey: reference.roleKey,
        roleLabel: reference.roleLabel,
        detail,
        media: reference.media,
        mediaLabel: reference.label,
      };
    });
    const source = draft.target?.outputMedia
      ? [makeEditSource(draft.target.outputMedia, undefined, "chat-source")]
      : [];
    const nextFragments = [...source, ...retained, ...reused];
    const images = nextFragments.flatMap((fragment) => fragment.media
      ? [{ media: fragment.media, roleLabel: fragment.roleLabel, label: fragment.mediaLabel }]
      : []);
    const sceneText = draft.text.trim() ? draft.text : prompt;
    const fullPrompt = composeFinalPrompt(nextFragments, sceneText);
    const negative = (draft.negativePrompt ?? negativePrompt).trim();
    const error = images.length > referenceLimit
      ? `当前模型最多支持 ${referenceLimit} 张参考图。请调整工作台引用或更换模型。`
      : nextFragments.length > MAX_FRAGMENTS
        ? `工作台最多支持 ${MAX_FRAGMENTS} 个片段。请先调整工作台片段。`
        : fullPrompt.length > 10000 || negative.length > 5000
          ? "提示词超过工作台长度限制。"
          : undefined;

    return { fragments: nextFragments, prompt: fullPrompt, negativePrompt: negative, images, error };
  };

  const adoptChatDraft = (turnId: string, draft: WorkbenchChatDraft, options?: { generate?: boolean }) => {
    const submission = buildChatSubmission(draft);
    if (submission.error) return;
    setFragments(submission.fragments);
    setExpandedUid(submission.fragments[0]?.uid ?? null);
    if (draft.text.trim()) {
      setPrompt(draft.text);
    }
    setNegativePrompt(submission.negativePrompt);
    setAdoptedTurn(turnId);
    if (options?.generate) {
      void handleGenerate(undefined, {
        fragments: submission.fragments,
        prompt: submission.prompt,
        negativePrompt: submission.negativePrompt,
        chatTurn: turnId,
      });
      return;
    }
    toast.success("已回填工作台，点击「生成」提交");
  };

  const handleGenerate = async (retry?: GenerationFailure, override?: GenerateOverride) => {
    if (generateAbortRef.current) return;
    const effectiveFragments = override?.fragments ?? fragments;
    const effectiveAttachedImages = effectiveFragments.filter(
      (f): f is WorkbenchFragment & { media: MediaAssetDTO } => Boolean(f.media)
    );
    const effectiveHasSource = effectiveAttachedImages.some((f) => f.roleKey === "source");
    const effectiveMode: GenerationMode = effectiveHasSource
      ? "EDIT"
      : effectiveAttachedImages.length > 0
        ? "COMPOSE"
        : "TEXT2IMG";
    const effectivePrompt = override ? override.prompt : finalPrompt;
    const effectiveNegative = (override ? override.negativePrompt : negativePrompt).trim();

    if (!retry) {
      if (!providerId) {
        toast.error("请先配置并选择一个可用的 AI 生图渠道");
        return;
      }
      if (!effectivePrompt.trim()) {
        toast.error("请先填写画面提示词或任意片段内容");
        return;
      }
      if (effectiveAttachedImages.length > referenceLimit) {
        toast.error(referenceLimit === 0 ? "当前模型不支持参考图，请先移除参考图" : `当前模型最多可用 ${referenceLimit} 张参考图`);
        return;
      }
    }

    const effectiveOp: "generate" | "edit" =
      effectiveAttachedImages.length > 0 && imageProfile?.referenceMode === "edit" ? "edit" : "generate";
    const activeExtraParams: Record<string, string | number | boolean> = {};
    for (const p of resolveVisibleExtraParams(imageProfile?.extraParams, effectiveOp, extraParamValues)) {
      const val = Object.hasOwn(extraParamValues, p.key) ? extraParamValues[p.key] : p.defaultValue;
      if (val !== undefined && val !== "") {
        activeExtraParams[p.key] = val;
      }
    }

    const payload: GenerateImageRequest = retry?.payload ?? {
      providerId,
      modelId: modelId || undefined,
      mode: effectiveMode,
      continuationJobId: seriesJob?.id,
      parentJobId: parentBranch?.jobId ?? undefined,
      parentMediaId: parentBranch?.mediaId ?? undefined,
      startNewSeries: !seriesJob,
      n: effectiveN,
      ...(Object.keys(activeExtraParams).length > 0 ? { extraParams: activeExtraParams } : {}),
      prompt: effectivePrompt,
      negativePrompt: effectiveNegative,
      aspectRatio,
      imageSettings: imageSize
        ? {
            resolution: imageSize.resolution,
            quality,
            n: effectiveN,
            ...(Object.keys(activeExtraParams).length > 0 ? { extraParams: activeExtraParams } : {}),
          }
        : undefined,
      references: effectiveAttachedImages.map((fragment) => ({
        mediaId: fragment.media.id,
        roleKey: fragment.roleKey,
        roleLabel: fragment.roleLabel,
        label: (fragment.mediaLabel || fragment.detail.trim() || fragment.roleLabel).slice(0, 120),
        promptId: fragment.promptId ?? null,
      })),
    };

    const controller = new AbortController();
    generateAbortRef.current = controller;
    const chatTurn = retry ? retry.chatTurn : (override?.chatTurn ?? adoptedTurn);
    const previous = retry?.latest;
    const resume = previous && previous.job.status !== "FAILED" ? previous : undefined;
    const submission = previous?.job.status === "FAILED"
      ? { ...payload, continuationJobId: previous.job.id, startNewSeries: false }
      : payload;
    let latest = resume;
    const recordChatJob = (job: GenerationJobDTO, error?: string) => {
      if (chatTurn) setChatGenerations((current) => ({ ...current, [chatTurn]: { job, error } }));
    };
    const onStatus = (response: GenerateImageResponse) => {
      latest = response;
      if (response.job.status === "PENDING") setGenerationPhase("queued");
      if (response.job.status === "RUNNING") setGenerationPhase("running");
    };

    setGenerationFailure(null);
    setGenerationStartedAt(performance.now());
    setGenerationPhase("submitting");
    try {
      const res = resume
        ? await pollGenerationJob(resume, { signal: controller.signal, onStatus })
        : await submitAndPollGenerationJob(submission, {
            signal: controller.signal,
            onStatus,
            onQueued: (initial) => {
              setSeriesJob(initial.job);
              setQuota(initial.quota);
              recordChatJob(initial.job);
              if (chatTurn) setAdoptedTurn((current) => current === chatTurn ? null : current);
            },
          });
      setQuota(res.quota);
      recordChatJob(res.job);
      setSeriesJob(res.job);
      setActiveJob(res.job);
      setParentBranch(null);
      setJobs((prev) => [res.job, ...prev.filter((j) => j.id !== res.job.id)]);
      const sourceIdx = res.job.references.findIndex((r) => r.roleKey === "source");
      if (res.job.mode === "EDIT" && sourceIdx >= 0) {
        setViewMode("compare");
        setCompareIdx(sourceIdx);
      } else {
        setViewMode("single");
        setCompareIdx(0);
      }
      setGenerationPhase("succeeded");
      toast.success(
        `生图完成${res.job.durationMs ? ` (${(res.job.durationMs / 1000).toFixed(1)}s)` : ""}`
      );
    } catch (err) {
      if (controller.signal.aborted || (err instanceof Error && err.name === "AbortError")) {
        setGenerationPhase("idle");
        return;
      }
      const message = errorMessage(err, "生图请求失败");
      if (latest) {
        setSeriesJob(latest.job);
        recordChatJob(latest.job, message);
      }
      setGenerationFailure({
        message,
        payload: submission,
        chatTurn,
        latest,
        canRetry: latest?.job.status === "FAILED"
          || (!latest && err instanceof ApiError && err.status >= 400 && err.status < 500),
      });
      setGenerationPhase("failed");
      toast.error(message);
      void loadJobs();
    } finally {
      if (generateAbortRef.current === controller) generateAbortRef.current = null;
    }
  };

  const handleShowOutput = (job: GenerationJobDTO) => {
    setActiveJob(job);
    const sourceIndex = job.references.findIndex((reference) => reference.roleKey === "source");
    setViewMode(job.mode === "EDIT" && sourceIndex >= 0 ? "compare" : "single");
    setCompareIdx(Math.max(sourceIndex, 0));
    setCenterView("output");
  };

  const handleContinueEdit = (job: GenerationJobDTO, mediaOverride?: MediaAssetDTO | null) => {
    const targetMedia = mediaOverride ?? job.outputMedia;
    if (!targetMedia || generating) return;
    if (seriesJob?.groupId !== job.groupId) {
      setChatSession((session) => session + 1);
      setChatGenerations({});
    }
    setSeriesJob(job);
    setParentBranch({ jobId: job.id, mediaId: targetMedia.id });
    const source = makeEditSource(targetMedia, `成图 #${job.id.slice(0, 6)}`);
    setAdoptedTurn(null);
    setFragments([source]);
    setExpandedUid(source.uid);
    setPrompt("");
    toast.message("已将该图设为分支起点，请在片段中补充修改内容");
  };

  const handleSelectCandidate = async (job: GenerationJobDTO, candidateIndex: number) => {
    if (selectingCandidate || candidateIndex === job.selectedCandidateIndex) return;
    setSelectingCandidate(true);
    try {
      const res = await api<GenerateImageResponse>(
        `/api/ai/jobs/${encodeURIComponent(job.id)}`,
        { method: "PATCH", json: { candidateIndex } }
      );
      setActiveJob((prev) => (prev?.id === job.id ? res.job : prev));
      setSeriesJob((prev) => (prev?.id === job.id ? res.job : prev));
      setJobs((prev) => prev.map((j) => (j.id === job.id ? res.job : j)));
      toast.success(`已切换主图为候选 #${candidateIndex + 1}`);
    } catch (err) {
      toast.error(errorMessage(err, "切换候选主图失败"));
    } finally {
      setSelectingCandidate(false);
    }
  };

  const handleSaveToLibrary = (job: GenerationJobDTO, mediaOverride?: MediaAssetDTO | null) => {
    const targetMedia = mediaOverride ?? job.outputMedia;
    if (!targetMedia) return;
    const isZh = /[\u4e00-\u9fa5]/.test(job.prompt);
    openCreateReferenceWithDraft({
      title: job.prompt ? job.prompt.split("\n")[0]!.slice(0, 36) : "工作台生成作品",
      category: "FULL",
      promptZh: isZh ? job.prompt : "",
      promptEn: isZh ? "" : job.prompt,
      negativePrompt: job.negativePrompt,
      modelHint: job.modelId,
      aspectRatio: job.aspectRatio ?? "3:4",
      coverMediaId: targetMedia.id,
      previewUrl: targetMedia.thumbUrl,
      sourceType: "GENERATED",
      generationJobId: job.id,
      notes: `由 RefBox 工作台生成（${MODE_LABELS[job.mode]} · ${job.modelId}）`,
    });
  };

  const applyReloadedJobParams = React.useCallback((job: GenerationJobDTO) => {
    const groupId = job.groupId ?? job.id;
    const archivedChat = user ? readChatArchiveForGroup(user.id, groupId) : null;
    if (archivedChat) {
      setInitialChatTurns(archivedChat.turns);
      chatTurnsRef.current = archivedChat.turns;
      setChatGenerations(archivedChat.generations);
      setAdoptedTurn(archivedChat.adoptedTurn);
    } else {
      setInitialChatTurns([]);
      chatTurnsRef.current = [];
      setChatGenerations({});
      setAdoptedTurn(null);
    }
    setChatSession((session) => session + 1);
    setActiveJob(job);
    setSeriesJob(job);
    const sourceIndex = job.references.findIndex((r) => r.roleKey === "source");
    setViewMode(job.mode === "EDIT" && sourceIndex >= 0 ? "compare" : "single");
    setCompareIdx(Math.max(sourceIndex, 0));
    setCenterView("output");
    setParentBranch(
      job.parentJobId && job.parentMediaId
        ? { jobId: job.parentJobId, mediaId: job.parentMediaId }
        : null
    );
    setPrompt(job.prompt);
    setNegativePrompt(job.negativePrompt);
    setShowNegative(Boolean(job.negativePrompt));
    const historyProvider = providers.find((provider) => provider.id === job.providerId);
    const canRestoreModel = Boolean(historyProvider?.models.includes(job.modelId));
    if (historyProvider && canRestoreModel) {
      setProviderId(historyProvider.id);
      setModelId(job.modelId);
    }
    setAspectRatio(job.aspectRatio ?? undefined);
    setResolution(canRestoreModel ? job.imageSettings?.resolution : undefined);
    setQuality(canRestoreModel ? job.imageSettings?.quality : undefined);
    setRequestedN(canRestoreModel ? job.imageSettings?.n ?? job.requestedN : undefined);
    setExtraParamValues(
      canRestoreModel && job.imageSettings?.extraParams ? { ...job.imageSettings.extraParams } : {}
    );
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
    toast.success("已完整复原该次生成的提示词、参数与工作台状态");
  }, [providers, user]);

  const handleReloadJobParams = React.useCallback(async (job: GenerationJobDTO) => {
    let warnings: string[] = [];
    try {
      const fill = await api<GenerationParamsFillResponse>(
        `/api/ai/jobs/${encodeURIComponent(job.id)}/params`
      );
      warnings = fill.replayWarnings ?? [];
    } catch {
      const historyProvider = providers.find((provider) => provider.id === job.providerId);
      const canRestoreModel = Boolean(historyProvider?.models.includes(job.modelId));
      if (!canRestoreModel) {
        warnings.push("原生图模型当前不可用，将改用当前所选模型");
      } else {
        const currentProfile = historyProvider?.imageModelProfiles?.[job.modelId];
        const previousSettings = job.imageSettings;
        if (
          previousSettings &&
          (!currentProfile ||
            !currentProfile.sizes.some(
              (size) =>
                size.resolution === previousSettings.resolution &&
                size.aspectRatio === job.aspectRatio &&
                size.size === previousSettings.size
            ) ||
            (previousSettings.quality && !currentProfile.qualities.includes(previousSettings.quality)))
        ) {
          warnings.push("模型参数配置已变更，请确认恢复后的尺寸和质量");
        }
      }
    }

    if (warnings.length > 0) {
      setReplayConfirm({ job, warnings });
      return;
    }
    applyReloadedJobParams(job);
  }, [applyReloadedJobParams, providers]);

  const restoredJobIdRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!user || !providersLoaded || !restoreJobId) return;
    if (restoredJobIdRef.current === restoreJobId) return;
    restoredJobIdRef.current = restoreJobId;
    void api<{ job: GenerationJobDTO }>(`/api/ai/jobs/${encodeURIComponent(restoreJobId)}`)
      .then(({ job }) => {
        void handleReloadJobParams(job);
      })
      .catch(() => {
        toast.error("未能找到要复原的生成记录");
      });
  }, [user, providersLoaded, restoreJobId, handleReloadJobParams]);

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
      if (seriesJob?.id === jobId) {
        setSeriesJob(jobs.find((job) => job.id !== jobId && job.groupId === seriesJob.groupId) ?? null);
      }
      toast.success("已删除历史记录");
    } catch (err) {
      toast.error(errorMessage(err, "删除失败"));
    }
  };

  const canResetWorkbench =
    Boolean(activeJob || seriesJob) ||
    Boolean(prompt.trim()) ||
    Boolean(negativePrompt.trim()) ||
    fragments.length > 0 ||
    Boolean(customRoleInput.trim());

  const handleNewSession = () => {
    if (generating) return;
    setGenerationFailure(null);
    setGenerationPhase("idle");
    setAdoptedTurn(null);
    setSeriesJob(null);
    setParentBranch(null);
    setInitialChatTurns([]);
    chatTurnsRef.current = [];
    setChatSession((session) => session + 1);
    setChatGenerations({});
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

  const historicalJobs = jobs.filter((job) => job.groupId !== seriesJob?.groupId);
  const activeJobRefs = activeJob?.references ?? [];
  const activeBeforeRef = activeJobRefs[compareIdx] ?? activeJobRefs[0] ?? null;

  const modeBadgeLabel = hasSourceImage
    ? attachedImageFragments.length > 1
      ? `原图精修 + ${attachedImageFragments.length - 1} 参考`
      : "原图精修"
    : attachedImageFragments.length > 0
      ? `多图融合 · ${attachedImageFragments.length} 张参考`
      : "纯文生图";

  const generationLabel = generationFailure
    ? generationFailure.canRetry ? "生成失败" : "状态待确认"
    : GENERATION_LABELS[generationPhase];
  const generateButtonLabel = generating
    ? generationLabel
    : hasSourceImage
      ? "执行 AI 改图"
      : attachedImageFragments.length > 0
        ? `融合生成（${attachedImageFragments.length} 张参考）`
        : "开始文生图";

  const SLOT_LETTERS = "ABCDEFGHIJKL";
  const SLOT_BG = ["bg-g1", "bg-g2", "bg-g3", "bg-g4", "bg-g5"] as const;

  if (workbenchMode === "cross") {
    return (
      <CrossBatchWorkbench
        user={user}
        isAdmin={isAdmin}
        providers={providers}
        providersLoaded={providersLoaded}
        quota={quota}
        onQuotaChange={setQuota}
        onSwitchToSingle={() => handleChangeWorkbenchMode("single")}
      />
    );
  }

  return (
    <div className="flex w-full flex-1 flex-col bg-g0">
      <SectionHero
        number="02"
        numberDisplay={<SectionGenerationDisplay phase={generationPhase} startedAt={generationStartedAt} />}
        numberClassName="workbench-section"
        eyebrow="Workbench"
        eyebrowZh="工作台"
        decoration={<span aria-hidden="true" className="workbench-header-ticks hidden lg:block" />}
        title="组合参考，生成画面。"
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex h-11 items-center border border-line bg-[#090A0B]">
              <button
                type="button"
                className="h-full bg-g4 px-3 text-xs font-semibold text-fg shadow-[inset_0_0_0_1px_var(--color-fg)]"
              >
                单图模式
              </button>
              <button
                type="button"
                onClick={() => handleChangeWorkbenchMode("cross")}
                className="h-full border-l border-[#1D1F21] px-3 text-xs text-muted transition-colors hover:bg-g1 hover:text-fg"
              >
                十字分镜
              </button>
            </div>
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
              title="清空画布并开始新一组生成"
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
              {generating ? generationLabel : "生成 ▸"}
            </Button>
          </div>
        }
      />

      {providersLoaded && providersLoadFailed && (
        <div role="alert" className="flex flex-wrap items-center gap-3 border-b border-line bg-g1 px-6 py-4 text-sm text-danger">
          无法读取 AI 生图渠道。
          <Button size="sm" variant="outline" onClick={() => void loadProviders()}>重试</Button>
        </div>
      )}
      {providersLoaded && !providersLoadFailed && providers.length === 0 && (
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
                          className="min-h-18 font-sans text-[12px]"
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
          <div className="flex min-h-11 flex-wrap items-center justify-between gap-2 border-b border-line bg-g0 px-4 py-2">
            <span className="swiss-mono">画布</span>
            <fieldset className="relative isolate grid grid-cols-2 border border-line bg-g1 p-0.5">
              <legend className="sr-only">画布视图</legend>
              <span aria-hidden="true" className={cn(
                "pointer-events-none absolute inset-y-0.5 left-0.5 -z-10 w-[calc(50%-2px)] bg-accent transition-transform duration-200 ease-[var(--ease-out-expo)]",
                centerView === "chat" && "translate-x-full",
              )} />
              {(["output", "chat"] as const).map((view) => (
                <label key={view} className={cn(
                  "relative flex min-h-8 cursor-pointer items-center justify-center gap-2 px-3 text-xs font-semibold has-[:focus-visible]:outline has-[:focus-visible]:outline-accent",
                  centerView === view ? "text-black" : "text-muted hover:text-fg",
                )}>
                  <input className="sr-only" name="workbench-center-view" type="radio" checked={centerView === view} onChange={() => setCenterView(view)} />
                  {view === "output" ? <ImageIcon className="size-3.5" /> : <Sparkles className="size-3.5" />}
                  {view === "output" ? "输出" : "对话"}
                </label>
              ))}
            </fieldset>
          </div>

          <div className="grid min-w-0 flex-1 grid-cols-1 grid-rows-1">
            <section aria-label="输出" hidden={centerView !== "output"} className={cn("col-start-1 row-start-1 min-w-0 flex-col", centerView === "output" && "flex")}>
          {/* Output Top Header */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-6 pt-6 pb-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="swiss-mono">Output / 输出</span>
              {activeJob && (
                <span className="font-mono text-[11px] text-muted">
                  #{activeJob.id.slice(0, 6)} · {MODE_LABELS[activeJob.mode]} · {activeJob.modelId}
                  {activeJob.durationMs != null ? ` · ${(activeJob.durationMs / 1000).toFixed(1)}s` : ""}
                </span>
              )}
              {activeJob?.parentJobId && (
                <button
                  type="button"
                  onClick={() => {
                    const parent = seriesChainJobs.find((j) => j.id === activeJob.parentJobId)
                      ?? jobs.find((j) => j.id === activeJob.parentJobId);
                    if (parent) handleShowOutput(parent);
                  }}
                  className="inline-flex items-center gap-1 border border-line bg-g0 px-2 py-0.5 font-mono text-[11px] text-accent hover:border-accent"
                  title="回到该图的直接来源"
                >
                  <GitBranch className="size-3" />
                  基于 #{activeJob.parentJobId.slice(0, 6)}
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[11px] text-muted">
                {activeJob?.aspectRatio || aspectRatio}
                {activeJob?.imageSettings ? ` · 请求 ${activeJob.imageSettings.size}` : ""}
                {activeJob?.outputMedia?.width && activeJob?.outputMedia?.height
                  ? ` · 实测 ${activeJob.outputMedia.width}×${activeJob.outputMedia.height}`
                  : ""}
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
              <span aria-hidden="true" className="pointer-events-none absolute -top-px -left-px z-10 size-[14px] border-t border-l border-accent/45" />
              <span aria-hidden="true" className="pointer-events-none absolute -top-px -right-px z-10 size-[14px] border-t border-r border-accent/45" />
              <span aria-hidden="true" className="pointer-events-none absolute -bottom-px -left-px z-10 size-[14px] border-b border-l border-accent/45" />
              <span aria-hidden="true" className="pointer-events-none absolute -bottom-px -right-px z-10 size-[14px] border-b border-r border-accent/45" />

              <AnimatePresence initial={false}>
                {generating && (
                  <motion.div
                    key="generating-stage"
                    className="pointer-events-none absolute inset-0 z-10 p-4 sm:p-6"
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.14 }}
                  >
                    <GeneratingStage modelId={modelId} label={generationLabel} elapsedSec={elapsedSec} />
                  </motion.div>
                )}
              </AnimatePresence>

              {!generating && (activeJob?.status === "FAILED" ? (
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
              ))}
            </div>
          </div>

          {/* Multi-candidate Strip */}
          {activeJob && activeJob.candidates.length > 1 && (
            <div className="border-t border-line bg-g0 px-6 py-3">
              <div className="mb-2 flex items-center justify-between text-[11px] text-muted">
                <span className="font-mono">
                  本轮候选 ({activeJob.returnedCount}/{activeJob.candidates.length} 成功 · 请求 n={activeJob.requestedN})
                </span>
                <span>点击缩略图切换主图，可从任意候选分支改图</span>
              </div>
              <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
                {activeJob.candidates.map((cand) => {
                  const isSelected = cand.index === activeJob.selectedCandidateIndex;
                  return (
                    <div
                      key={`${activeJob.id}-cand-${cand.index}`}
                      className={cn(
                        "flex w-24 shrink-0 flex-col border bg-g1",
                        isSelected ? "border-accent shadow-[inset_0_0_0_1px_var(--accent)]" : "border-line"
                      )}
                    >
                      <button
                        type="button"
                        disabled={cand.status !== "SUCCEEDED" || selectingCandidate}
                        onClick={() => void handleSelectCandidate(activeJob, cand.index)}
                        className="relative aspect-square w-full overflow-hidden bg-g2 text-left disabled:cursor-not-allowed"
                      >
                        {cand.status === "SUCCEEDED" && cand.media ? (
                          <LoadingImage
                            src={cand.media.thumbUrl}
                            alt={`候选 #${cand.index + 1}`}
                            imageClassName="object-cover"
                            compact
                            retry={false}
                          />
                        ) : (
                          <div className="flex size-full flex-col items-center justify-center p-1 text-center font-mono text-[10px] text-danger">
                            <AlertCircle className="mb-0.5 size-3.5" />
                            失败
                          </div>
                        )}
                        <span className="absolute top-0 left-0 border-r border-b border-line bg-g0 px-1 font-mono text-[10px] text-fg">
                          #{cand.index + 1}
                        </span>
                      </button>
                      <div className="flex items-center justify-between gap-1 border-t border-line px-1.5 py-1">
                        <span className="truncate font-mono text-[10px] text-muted">
                          {cand.width && cand.height ? `${cand.width}×${cand.height}` : cand.errorMessage ? "失败" : "—"}
                        </span>
                        {cand.status === "SUCCEEDED" && cand.media && (
                          <button
                            type="button"
                            title="从此候选开启改图分支"
                            onClick={() => handleContinueEdit(activeJob, cand.media)}
                            className="p-0.5 text-muted hover:text-accent"
                          >
                            <GitBranch className="size-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Current Series Chain / Branch Strip */}
          {seriesChainJobs.length > 0 && (
            <div className="border-t border-line bg-g0 px-6 py-3">
              <div className="mb-2 flex items-center justify-between text-[11px] text-muted">
                <span className="inline-flex items-center gap-1.5 font-mono text-fg">
                  <GitBranch className="size-3.5 text-accent" />
                  生成链与分支 ({seriesChainJobs.length})
                </span>
                {parentBranch && (
                  <span className="font-mono text-accent">
                    当前准备基于 #{parentBranch.jobId.slice(0, 6)} 分支生成
                  </span>
                )}
              </div>
              <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
                {seriesChainJobs.map((node, idx) => {
                  const isCurrent = activeJob?.id === node.id;
                  const childrenCount = seriesChainJobs.filter((c) => c.parentJobId === node.id).length;
                  return (
                    <div
                      key={node.id}
                      className={cn(
                        "flex w-36 shrink-0 flex-col border bg-g1",
                        isCurrent ? "border-accent shadow-[inset_0_0_0_1px_var(--accent)]" : "border-line"
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => handleShowOutput(node)}
                        className="flex items-center gap-2 p-2 text-left hover:bg-g2"
                      >
                        <div className="relative size-10 shrink-0 overflow-hidden border border-line bg-g0">
                          {node.outputMedia ? (
                            <LoadingImage
                              src={node.outputMedia.thumbUrl}
                              alt={`节点 ${idx + 1}`}
                              imageClassName="object-cover"
                              compact
                              retry={false}
                            />
                          ) : (
                            <div className="flex size-full items-center justify-center font-mono text-[10px] text-danger">
                              {node.status === "FAILED" ? "ERR" : "..."}
                            </div>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1 font-mono text-[11px] text-fg">
                            <span>#{idx + 1}</span>
                            <span className="text-subtle">{node.id.slice(0, 5)}</span>
                          </div>
                          <div className="truncate font-mono text-[10px] text-muted">
                            {node.parentJobId ? `↳ #${node.parentJobId.slice(0, 5)}` : "起点"}
                            {childrenCount > 0 ? ` · ${childrenCount}分支` : ""}
                          </div>
                        </div>
                      </button>
                      {node.outputMedia && (
                        <div className="flex items-center justify-between border-t border-line px-2 py-1 text-[10px]">
                          <button
                            type="button"
                            onClick={() => handleContinueEdit(node)}
                            className="inline-flex items-center gap-1 font-mono text-muted hover:text-accent"
                          >
                            <GitBranch className="size-3" />
                            从此分支改图
                          </button>
                          <button
                            type="button"
                            title="恢复参数"
                            onClick={() => void handleReloadJobParams(node)}
                            className="text-muted hover:text-fg"
                          >
                            <RotateCcw className="size-3" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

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

            </section>
            <section aria-label="生图对话助手" hidden={centerView !== "chat"} className="relative col-start-1 row-start-1 min-w-0 px-4 py-4 sm:px-6">
              <div className="@container/chat h-[min(69dvh,560px)] min-h-[400px] xl:h-[var(--wb-stage-h,520px)] xl:min-h-[360px]">
                <WorkbenchChat
                  key={`${user.id}-${chatSession}`}
                  visible={centerView === "chat"}
                  seriesJob={seriesJob}
                  onViewOutput={handleShowOutput}
                  disabled={Boolean(assistBusy)}
                  generating={generating}
                  adoptedTurn={adoptedTurn}
                  generations={chatGenerations}
                  initialTurns={initialChatTurns}
                  onTurnsChange={(turns) => {
                    chatTurnsRef.current = turns;
                    setChatTurnsVersion((v) => v + 1);
                  }}
                  scene={{
                    promptZh: /[\u4e00-\u9fff]/.test(prompt) ? prompt.trim().slice(0, 10000) : undefined,
                    promptEn: /[\u4e00-\u9fff]/.test(prompt) ? undefined : prompt.trim().slice(0, 10000),
                    negativePrompt: negativePrompt.trim().slice(0, 5000),
                  }}
                  fragments={fragments.map((fragment) => ({
                    uid: fragment.uid,
                    roleKey: fragment.roleKey,
                    roleLabel: fragment.roleLabel,
                    detail: fragment.detail.slice(0, 2000),
                    hasImage: Boolean(fragment.media),
                  }))}
                  preview={buildChatSubmission}
                  adopt={adoptChatDraft}
                />
              </div>
              <ResizeHandle axis="y" edge="bottom" onDelta={stageHeight.adjustBy} onReset={stageHeight.reset} className="hidden xl:block" />
            </section>
          </div>

          {/* Generation History Strip */}
          <div hidden={centerView === "chat"} className="mt-auto border-t border-line bg-g0 p-4">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <History className="size-3.5 text-accent" />
                <span className="swiss-mono text-fg">历史生成 ({historicalJobs.length})</span>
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

            {historicalJobs.length === 0 ? (
              <p className="py-4 text-center font-mono text-[11px] text-subtle">
                暂无历史生成记录
              </p>
            ) : (
              <div className="no-scrollbar flex gap-0 overflow-x-auto border border-line">
                {historicalJobs.map((job, idx) => {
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
                        onClick={() => void handleReloadJobParams(job)}
                        title="点击复原该次生成的完整工作台状态"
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
                            onClick={() => void handleReloadJobParams(job)}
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
              className="min-h-28 flex-1 font-sans text-[12.5px]"
              required={activeFragmentPromptCount === 0}
            />

            {adoptedTurn && (
              <p role="status" className="flex items-center gap-2 border-l-2 border-accent bg-g1 px-3 py-2 text-xs">
                <Check className="size-4 shrink-0 text-accent" /> 已采用对话建议。点击「生成」后，结果会回到该条对话。
              </p>
            )}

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
              className="flex items-center justify-between text-left font-interface text-xs uppercase text-muted hover:text-fg"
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
                className="min-h-14 font-sans text-[12px]"
              />
            )}
          </div>

          {/* PARAMETERS */}
          <div className="flex h-11 items-center justify-between border-y border-line bg-g2 px-5">
            <span className="swiss-mono">Parameters</span>
            <Link
              href={isAdmin && selectedProvider?.scope !== "USER" ? "/admin?tab=ai" : "/profile#personal-ai-providers"}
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
                onValueChange={(id) => {
                  const next = providers.find((provider) => provider.id === id);
                  setProviderId(id);
                  setModelId(next?.defaultModel ?? next?.models[0] ?? "");
                  setResolution(undefined);
                  setQuality(undefined);
                }}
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
                onValueChange={(id) => {
                  setModelId(id);
                  setResolution(undefined);
                  setQuality(undefined);
                }}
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
                {ratioOptions.map((r) => (
                  <button
                    key={r}
                    type="button"
                    aria-pressed={aspectRatio === r}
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

            {imageSize && (
              <div className="flex min-h-[44px] items-center justify-between gap-3 border-b border-line bg-g3 px-5 py-2">
                <span className="text-xs text-muted">分辨率</span>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[11px] text-muted">{imageSize.size.replace("x", " × ")}</span>
                  <Select value={imageSize.resolution} onValueChange={setResolution}>
                    <SelectTrigger aria-label="分辨率" className="h-8 w-24 border-line bg-g0 font-mono text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {resolutionOptions.map((size) => (
                        <SelectItem key={size.resolution} value={size.resolution}>{size.resolution}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            )}
            {imageProfile && imageProfile.qualities.length > 0 && (
              <div className="flex min-h-[44px] items-center justify-between gap-3 border-b border-line bg-g3 px-5 py-2">
                <span className="text-xs text-muted">质量</span>
                <Select value={quality ? `quality:${quality}` : "default"}
                  onValueChange={(value) => setQuality(value === "default" ? undefined : value.slice("quality:".length))}>
                  <SelectTrigger aria-label="质量" className="h-8 w-36 border-line bg-g0 font-mono text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {!imageProfile.defaultQuality && <SelectItem value="default">供应商默认</SelectItem>}
                    {imageProfile.qualities.map((value) => (
                      <SelectItem key={value} value={`quality:${value}`}>{value}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            {imageProfile && (
              <div className="flex justify-between gap-3 border-b border-line bg-g3 px-5 py-2 text-xs text-muted">
                <span>参考图</span>
                <span className={cn("font-mono", attachedImageFragments.length > referenceLimit && "text-danger")}>
                  {referenceLimit === 0 ? "模型不支持" : `${attachedImageFragments.length} / ${referenceLimit}`}
                </span>
              </div>
            )}

            {imageProfile && maxN > 1 && (
              <div className="flex min-h-[44px] items-center justify-between gap-3 border-b border-line bg-g3 px-5 py-2">
                <div className="flex flex-col">
                  <span className="text-xs text-muted">生成数量 n</span>
                  {imageProfile.outputsPerRequest && imageProfile.outputsPerRequest > 1 && (
                    <span className="font-mono text-[10px] text-subtle">
                      n=1 返回 {imageProfile.outputsPerRequest} 张
                    </span>
                  )}
                </div>
                <Input
                  type="number"
                  min={1}
                  max={maxN}
                  value={effectiveN}
                  onChange={(e) => {
                    const num = Number(e.target.value);
                    if (Number.isFinite(num)) {
                      setRequestedN(Math.min(maxN, Math.max(1, Math.round(num))));
                    }
                  }}
                  aria-label="生成数量 n"
                  className="h-8 w-24 border-line bg-g0 font-mono text-xs"
                />
              </div>
            )}

            {visibleExtraParams.length > 0 && (
              <div className="border-b border-line bg-g3">
                <button
                  type="button"
                  onClick={() => setShowAdvancedParams((v) => !v)}
                  className="flex min-h-[40px] w-full items-center justify-between px-5 py-2 text-left text-xs text-muted hover:text-fg"
                >
                  <span>高级参数 ({visibleExtraParams.length})</span>
                  {showAdvancedParams ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
                </button>
                {showAdvancedParams && (
                  <div className="space-y-2.5 border-t border-line bg-g2/50 px-5 py-3">
                    {visibleExtraParams.map((param) => {
                      const val = Object.hasOwn(extraParamValues, param.key)
                        ? extraParamValues[param.key]
                        : param.defaultValue;
                      const label = param.label || param.key;
                      if (param.type === "enum" && param.options) {
                        return (
                          <div key={param.key} className="flex items-center justify-between gap-3">
                            <span className="text-xs text-muted">{label}</span>
                            <Select
                              value={val !== undefined ? String(val) : "__unset__"}
                              onValueChange={(next) =>
                                setExtraParamValues((prev) => {
                                  const copy = { ...prev };
                                  if (next === "__unset__") delete copy[param.key];
                                  else copy[param.key] = next;
                                  return copy;
                                })
                              }
                            >
                              <SelectTrigger className="h-8 w-36 border-line bg-g0 font-mono text-xs">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="__unset__">默认</SelectItem>
                                {param.options.map((opt) => (
                                  <SelectItem key={opt} value={opt} className="font-mono text-xs">
                                    {opt}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                        );
                      }
                      if (param.type === "boolean") {
                        const checked = Boolean(val);
                        return (
                          <div key={param.key} className="flex items-center justify-between gap-3">
                            <span className="text-xs text-muted">{label}</span>
                            <button
                              type="button"
                              onClick={() =>
                                setExtraParamValues((prev) => ({ ...prev, [param.key]: !checked }))
                              }
                              className={cn(
                                "border px-2.5 py-1 font-mono text-[11px]",
                                checked ? "border-accent bg-accent text-black" : "border-line bg-g0 text-muted"
                              )}
                            >
                              {checked ? "ON" : "OFF"}
                            </button>
                          </div>
                        );
                      }
                      return (
                        <div key={param.key} className="flex items-center justify-between gap-3">
                          <span className="text-xs text-muted">{label}</span>
                          <Input
                            type={param.type === "number" || param.type === "integer" ? "number" : "text"}
                            min={param.min}
                            max={param.max}
                            step={param.step}
                            value={val !== undefined ? String(val) : ""}
                            placeholder="默认"
                            onChange={(e) => {
                              const raw = e.target.value;
                              setExtraParamValues((prev) => {
                                const copy = { ...prev };
                                if (!raw.trim()) {
                                  delete copy[param.key];
                                } else if (param.type === "integer") {
                                  copy[param.key] = Math.round(Number(raw));
                                } else if (param.type === "number") {
                                  copy[param.key] = Number(raw);
                                } else {
                                  copy[param.key] = raw;
                                }
                                return copy;
                              });
                            }}
                            className="h-8 w-36 border-line bg-g0 font-mono text-xs"
                          />
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            <div className="flex min-h-[44px] items-center justify-between gap-3 border-b border-line bg-g4 px-5 py-2">
              <span className="text-xs text-muted">模式</span>
              <span className="font-mono text-xs text-fg">{modeBadgeLabel}</span>
            </div>
          </div>

          {/* STATUS */}
          <div className="mt-5 flex min-h-11 items-center justify-between gap-2 border-y border-line bg-g2 px-5">
            <span className="swiss-mono">Status</span>
            <div className="flex items-center gap-2 text-xs">
              <span role="status" className={generationFailure ? "text-amber-300" : "text-muted"}>
                {generationLabel}
              </span>
              {generating && <span className="font-mono text-[11px] text-muted">{elapsedSec} s</span>}
            </div>
          </div>

          {generationFailure ? (
            <div className="flex flex-wrap items-start gap-2 px-5 pt-4">
              <p className="min-w-0 flex-1 text-xs leading-relaxed break-words text-amber-300">
                {generationFailure.message}
              </p>
              {generationFailure.canRetry || generationFailure.latest ? (
                <Button type="button" size="sm" variant="outline" onClick={() => void handleGenerate(generationFailure)}>
                  {generationFailure.canRetry ? "重试" : "查询任务"}
                </Button>
              ) : (
                <Link className="text-xs underline underline-offset-4" href="/workbench/history">查看历史</Link>
              )}
            </div>
          ) : !generating ? (
            <p className="px-5 pt-4 text-xs text-muted">
              {activeFragmentPromptCount > 0
                ? <>将自动合并 <span className="font-mono">{activeFragmentPromptCount}</span> 个片段</>
                : finalPrompt.trim() ? "可点击生成" : "请输入画面描述或添加参考片段"}
            </p>
          ) : null}

          <div className="p-5">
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
      <ConfirmDialog
        open={Boolean(replayConfirm)}
        onOpenChange={(o) => !o && setReplayConfirm(null)}
        danger={false}
        title="参数与参考图变更确认"
        description={
          replayConfirm ? (
            <div className="space-y-1.5 text-xs">
              <p>恢复历史记录 #{replayConfirm.job.id.slice(0, 6)} 前检测到以下差异：</p>
              <ul className="list-inside list-disc space-y-0.5 text-amber-200">
                {replayConfirm.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
              <p className="text-muted">确认后将按当前可用配置恢复到控制台。</p>
            </div>
          ) : undefined
        }
        confirmLabel="仍要恢复参数"
        onConfirm={() => {
          if (replayConfirm) {
            applyReloadedJobParams(replayConfirm.job);
          }
        }}
      />
    </div>
  );
}
