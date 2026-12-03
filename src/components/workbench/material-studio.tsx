"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft, Check, Library, Save, Scissors, Sparkles, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { FullScreenLoader, useAuth } from "@/components/auth-provider";
import { useCategoryCatalog } from "@/components/category-catalog";
import { emitPromptSaved } from "@/components/gallery/events";
import { LoginRequiredGate, SectionHero } from "@/components/studio";
import { UploadDisclaimer } from "@/components/upload-disclaimer";
import { useSectionDotFeedback } from "@/components/section-dot-field";
import {
  dataUrlToFile,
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
import { Button } from "@/components/ui/button";
import { Field, Input, fieldBase } from "@/components/ui/input";
import { LoadingImage } from "@/components/ui/loading-image";
import {
  ResizeHandle,
  usePersistedColumnWeights,
  usePersistedOptionalSize,
} from "@/components/ui/resizable-panel";
import { Textarea } from "@/components/ui/textarea";
import { VISIBILITY_META } from "@/components/labels";
import { api, errorMessage } from "@/hooks/api";
import { submitAndPollGenerationJob } from "@/hooks/ai-generation";
import { cn } from "@/lib/utils";
import {
  VISIBILITIES,
  type ExtractSubjectResponse,
  type GenerateImageResponse,
  type GenerationJobDTO,
  type MediaAssetDTO,
  type MediaUploadResponse,
  type PromptItemDTO,
  type TargetExtractMode,
  type TargetPoint,
  type Visibility,
} from "@/types/api";
import { ReferencePickerModal } from "./reference-picker-modal";

const initialDraft = {
  title: "",
  category: "FULL",
  promptZh: "",
  promptEn: "",
  negativePrompt: "",
  tags: "",
};

type Draft = typeof initialDraft;
type SelectedReference = { asset: MediaAssetDTO; promptId: string | null };

export function MaterialStudio() {
  const { user, loading } = useAuth();
  if (loading) return <FullScreenLoader label="加载素材生成面板…" />;
  if (!user) return <LoginRequiredGate title="请登录后生成素材" next="/workbench/materials" />;
  return <MaterialForm key={user.id} />;
}

function MaterialForm() {
  const { categories, meta } = useCategoryCatalog();
  const [idea, setIdea] = React.useState("");
  const [reference, setReference] = React.useState<SelectedReference | null>(null);
  const [pendingFile, setPendingFile] = React.useState<File | null>(null);
  const [localPreviewUrl, setLocalPreviewUrl] = React.useState<string | null>(null);
  const [extractMode, setExtractMode] = React.useState<TargetExtractMode>("FULL");
  const [targetPoint, setTargetPoint] = React.useState<TargetPoint | null>(null);
  const [targetHint, setTargetHint] = React.useState("");
  const [extractedPreviewUrl, setExtractedPreviewUrl] = React.useState<string | null>(null);
  const [confirmedSubjectAsset, setConfirmedSubjectAsset] = React.useState<MediaAssetDTO | null>(null);
  const [assistState, setAssistState] = React.useState<StreamingAssistState>(
    INITIAL_STREAMING_ASSIST_STATE
  );
  const [draft, setDraft] = React.useState<Draft>(initialDraft);
  const [visibility, setVisibility] = React.useState<Visibility>("PRIVATE");
  const [ratio, setRatio] = React.useState("");
  const [job, setJob] = React.useState<GenerationJobDTO | null>(null);
  const [saved, setSaved] = React.useState<PromptItemDTO | null>(null);
  const [pickerOpen, setPickerOpen] = React.useState(false);
  const [busy, setBusy] = React.useState<"upload" | "prepare" | "extract" | "generate" | "save" | null>(null);
  const [dotFeedback, signalDots] = useSectionDotFeedback();
  const [error, setError] = React.useState("");
  const fileInput = React.useRef<HTMLInputElement>(null);
  const localUrlRef = React.useRef<string | null>(null);
  const assistAbortRef = React.useRef<AbortController | null>(null);
  const generateAbortRef = React.useRef<AbortController | null>(null);
  const splitRef = React.useRef<HTMLDivElement | null>(null);
  const inputBoxRef = React.useRef<HTMLDivElement | null>(null);
  const previewBoxRef = React.useRef<HTMLDivElement | null>(null);
  const matCols = usePersistedColumnWeights("refbox.matCols", [1.15, 0.85], 0.45);
  const inputHeight = usePersistedOptionalSize("refbox.matInputH", 220, 760);
  const previewHeight = usePersistedOptionalSize("refbox.matPreviewH", 200, 720);
  const seedPrompt = draft.promptEn.trim() || draft.promptZh.trim();
  const activePreviewUrl = localPreviewUrl || reference?.asset.thumbUrl || null;

  const revokeLocalUrl = React.useCallback(() => {
    if (localUrlRef.current) {
      URL.revokeObjectURL(localUrlRef.current);
      localUrlRef.current = null;
    }
  }, []);

  React.useEffect(() => {
    return () => {
      revokeLocalUrl();
      assistAbortRef.current?.abort();
      generateAbortRef.current?.abort();
    };
  }, [revokeLocalUrl]);

  const updateDraft = (key: keyof Draft, value: string) => {
    setDraft((current) => ({ ...current, [key]: value }));
    if (key === "promptZh" || key === "promptEn" || key === "negativePrompt") {
      setJob(null);
      setSaved(null);
    }
  };

  const resetExtraction = () => {
    setTargetPoint(null);
    setExtractedPreviewUrl(null);
    setConfirmedSubjectAsset(null);
  };

  const changeReference = (next: SelectedReference | null) => {
    revokeLocalUrl();
    setPendingFile(null);
    setLocalPreviewUrl(null);
    setReference(next);
    resetExtraction();
    setAssistState(INITIAL_STREAMING_ASSIST_STATE);
    setJob(null);
    setSaved(null);
  };

  const selectLocalFile = (file: File) => {
    if (!file.type.startsWith("image/")) {
      setError("请选择 PNG / JPEG / WebP / GIF 图片文件");
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setError("图片大小不能超过 15 MB");
      return;
    }
    setError("");
    revokeLocalUrl();
    const url = URL.createObjectURL(file);
    localUrlRef.current = url;
    setPendingFile(file);
    setLocalPreviewUrl(url);
    setReference(null);
    resetExtraction();
    setAssistState(INITIAL_STREAMING_ASSIST_STATE);
    setJob(null);
    setSaved(null);
  };

  const run = async (task: NonNullable<typeof busy>, action: () => Promise<void | false>) => {
    setBusy(task);
    setError("");
    try {
      if (await action() !== false) signalDots("success");
    } catch (err) {
      signalDots("error");
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const ensureOriginalUploaded = async (): Promise<SelectedReference | null> => {
    if (reference) return reference;
    if (!pendingFile) return null;
    const body = new FormData();
    body.set("file", pendingFile);
    body.set("visibility", "PRIVATE");
    const { asset } = await api<MediaUploadResponse>("/api/media/upload", {
      method: "POST",
      body,
    });
    const nextRef: SelectedReference = { asset, promptId: null };
    revokeLocalUrl();
    setPendingFile(null);
    setLocalPreviewUrl(null);
    setReference(nextRef);
    return nextRef;
  };

  const prepare = async (overrideHint?: string) => {
    assistAbortRef.current?.abort();
    const controller = new AbortController();
    assistAbortRef.current = controller;

    setBusy("prepare");
    setError("");
    setAssistState({
      status: "running",
      action: "prepare",
      step: "正在连接 AI 助手…",
      streamText: "",
    });
    try {
      const imageDataUrl =
        !reference && pendingFile ? await fileToDataUrl(pendingFile) : undefined;
      await streamAiAssist(
        {
          action: "prepare",
          prompt: idea,
          mediaId: reference?.asset.id,
          imageDataUrl,
          extractMode: activePreviewUrl ? extractMode : undefined,
          targetPoint:
            activePreviewUrl && extractMode !== "FULL" ? targetPoint : undefined,
          targetHint:
            activePreviewUrl && extractMode !== "FULL"
              ? (overrideHint ?? targetHint).trim() || undefined
              : undefined,
          existingFields: {
            title: draft.title.trim() || undefined,
            category: draft.category,
            promptZh: draft.promptZh.trim() || undefined,
            promptEn: draft.promptEn.trim() || undefined,
            negativePrompt: draft.negativePrompt.trim() || undefined,
            tags: draft.tags
              .split(/[,，、\n]/)
              .map((t) => t.trim().replace(/^#+/, ""))
              .filter(Boolean),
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
              signalDots("success");
              const result = event.data;
              setAssistState((prev) => ({
                ...prev,
                status: "ready",
                insight: result.insight ?? prev.insight,
                clarification: undefined,
                draft: {
                  title:
                    result.title ||
                    idea.trim().slice(0, 80) ||
                    "参考图生成素材",
                  category: result.category ?? "FULL",
                  promptZh: result.promptZh,
                  promptEn: result.promptEn,
                  negativePrompt: result.negativePrompt ?? "",
                  tagsText: (result.tags ?? []).join("、"),
                  modelId: result.modelId,
                  providerName: result.providerName,
                },
              }));
            } else if (event.type === "error") {
              signalDots("error");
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
        toast.message("已取消本次 AI 整理");
      } else {
        const msg = errorMessage(err);
        signalDots("error");
        setAssistState((prev) => ({
          ...prev,
          status: "error",
          error: msg,
        }));
      }
    } finally {
      if (assistAbortRef.current === controller) {
        setBusy(null);
      }
    }
  };

  const adoptAssistDraft = () => {
    const suggested = assistState.draft;
    if (!suggested) return;
    if (!suggested.promptZh.trim() || !suggested.promptEn.trim()) {
      setError("建议稿缺少完整的中英文提示词，请补充或重新生成");
      return;
    }
    setDraft({
      title:
        suggested.title?.trim() ||
        draft.title ||
        idea.trim().slice(0, 80) ||
        "参考图生成素材",
      category: suggested.category || draft.category || "FULL",
      promptZh: suggested.promptZh.slice(0, 10000),
      promptEn: suggested.promptEn.slice(0, 10000),
      negativePrompt: (suggested.negativePrompt ?? "").slice(0, 5000),
      tags: suggested.tagsText ?? draft.tags,
    });
    setAssistState(INITIAL_STREAMING_ASSIST_STATE);
    setJob(null);
    setSaved(null);
    toast.success("已采用建议稿");
  };

  const extractSubject = () =>
    void run("extract", async () => {
      if (extractMode === "FULL") return false;
      if (!reference && !pendingFile) {
        throw new Error("请先选择或上传参考图");
      }
      setConfirmedSubjectAsset(null);
      const imageDataUrl =
        !reference && pendingFile ? await fileToDataUrl(pendingFile) : undefined;
      const res = await api<ExtractSubjectResponse>("/api/ai/extract-subject", {
        method: "POST",
        json: {
          mediaId: reference?.asset.id,
          imageDataUrl,
          extractMode,
          targetPoint,
          targetHint: targetHint.trim() || undefined,
        },
      });
      setExtractedPreviewUrl(res.imageDataUrl);
      toast.success("已提取主体预览图，请确认后用于生图");
    });

  const confirmExtractedSubject = () =>
    void run("upload", async () => {
      if (!extractedPreviewUrl) return false;
      const file = await dataUrlToFile(
        extractedPreviewUrl,
        `subject-${extractMode.toLowerCase()}.png`
      );
      const body = new FormData();
      body.set("file", file);
      body.set("visibility", "PRIVATE");
      const { asset } = await api<MediaUploadResponse>("/api/media/upload", {
        method: "POST",
        body,
      });
      setConfirmedSubjectAsset(asset);
      toast.success("已确认使用去背景主体图作为生图参考");
    });

  const generate = () =>
    void run("generate", async () => {
      setJob(null);
      setSaved(null);
      let refForGen: SelectedReference | null = null;
      if (activePreviewUrl) {
        if (extractMode === "FULL") {
          refForGen = await ensureOriginalUploaded();
        } else {
          if (!confirmedSubjectAsset) {
            throw new Error(
              "当前处于人物/物体提取模式，请先提取并确认主体图，或切回「整图」模式"
            );
          }
          refForGen = {
            asset: confirmedSubjectAsset,
            promptId: reference?.promptId ?? null,
          };
        }
      }
      generateAbortRef.current?.abort();
      const controller = new AbortController();
      generateAbortRef.current = controller;
      try {
        const { job } = await submitAndPollGenerationJob(
          {
            prompt: seedPrompt,
            negativePrompt: draft.negativePrompt.trim(),
            aspectRatio: ratio || null,
            mode: refForGen ? "COMPOSE" : "TEXT2IMG",
            references: refForGen
              ? [
                  {
                    mediaId: refForGen.asset.id,
                    promptId: refForGen.promptId,
                    roleKey:
                      extractMode === "PERSON"
                        ? "subject"
                        : extractMode === "OBJECT"
                          ? "custom"
                          : "custom",
                    roleLabel:
                      extractMode === "PERSON"
                        ? "主体人物"
                        : extractMode === "OBJECT"
                          ? "主体物体"
                          : "视觉参考",
                  },
                ]
              : [],
          },
          { signal: controller.signal }
        );
        setJob(job);
      } catch (err) {
        if (controller.signal.aborted || (err instanceof Error && err.name === "AbortError")) {
          return false;
        }
        throw err;
      } finally {
        if (generateAbortRef.current === controller) {
          generateAbortRef.current = null;
        }
      }
    });

  const save = () => void run("save", async () => {
    if (!job?.outputMedia || saved) return false;
    const tags = [...new Set(draft.tags.split(/[,，、\n]/).map((tag) => tag.trim().replace(/^#+/, "")).filter(Boolean))];
    if (tags.length > 20) throw new Error("一条素材最多添加 20 个标签");
    const response = await api<{ item: PromptItemDTO }>("/api/prompts", {
      method: "POST",
      json: {
        title: draft.title.trim(), category: draft.category, visibility,
        promptZh: draft.promptZh, promptEn: draft.promptEn, negativePrompt: draft.negativePrompt,
        modelHint: job.modelId, aspectRatio: job.aspectRatio, coverMediaId: job.outputMedia.id,
        sourceType: "GENERATED", generationJobId: job.id, deduplicateGeneration: true, tags,
      },
    });
    setSaved(response.item);
    emitPromptSaved({ item: response.item, mode: "create" });
    toast.success("素材已入库");
  });

  const selectClass = cn(fieldBase, "h-10 px-3");
  return (
    <div className="flex w-full flex-1 flex-col bg-g0">
      <SectionHero
        number="03"
        dotsActive={busy !== null && busy !== "save"}
        dotFeedback={dotFeedback}
        eyebrow="Materials"
        eyebrowZh="素材工坊"
        title="从灵感到结构化素材。"
        actions={
          <Button asChild variant="secondary" size="sm">
            <Link href="/workbench">
              <ArrowLeft /> 生图工作台
            </Link>
          </Button>
        }
      />

      {error && (
        <p role="alert" className="border-b border-danger bg-g1 px-6 py-3 text-sm text-danger">
          {error}
        </p>
      )}

      <div
        ref={splitRef}
        className="relative grid min-w-0 flex-1 grid-cols-1 border-b border-line lg:[grid-template-columns:var(--mat-cols)]"
        style={{ "--mat-cols": matCols.templateColumns } as React.CSSProperties}
      >
        <ResizeHandle
          axis="x"
          edge="column"
          style={{ left: `${matCols.dividerPercents[0]}%` }}
          onDelta={(d) => matCols.adjustDivider(0, d, splitRef.current?.clientWidth ?? 0)}
          onReset={matCols.reset}
          className="hidden lg:block"
        />
        <div className="flex flex-col border-b border-line bg-g0 lg:border-r lg:border-b-0">
          <div className="flex h-11 items-center justify-between border-b border-line bg-g2 px-6">
            <span className="swiss-mono">01 · 灵感与参考输入</span>
            <span className="font-interface text-xs text-muted">PREPARE</span>
          </div>
          <div
            ref={inputBoxRef}
            className="relative space-y-4 border-b border-line bg-g1 p-6"
            style={
              inputHeight.size ? { minHeight: `${inputHeight.size}px` } : undefined
            }
          >
            <ResizeHandle
              axis="y"
              edge="bottom"
              onDelta={(d) =>
                inputHeight.adjustBy(
                  d,
                  inputBoxRef.current?.getBoundingClientRect().height ?? 320
                )
              }
              onReset={inputHeight.reset}
              className="hidden lg:block"
            />
            <UploadDisclaimer compact />
            <Field label="画面描述" htmlFor="material-idea">
              <Textarea id="material-idea" rows={3} maxLength={10000} disabled={Boolean(busy)}
                placeholder="描述你想制作的画面，或从参考图开始"
                value={idea} onChange={(e) => setIdea(e.target.value)} />
            </Field>
            <div className="flex flex-wrap items-center gap-2">
              <input ref={fileInput} hidden type="file" accept="image/*" onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) selectLocalFile(file);
              }} />
              <Button size="sm" onClick={() => fileInput.current?.click()} loading={busy === "upload"} disabled={Boolean(busy)}>
                <Upload /> 选择参考图
              </Button>
              <Button size="sm" onClick={() => setPickerOpen(true)} disabled={Boolean(busy)}>
                <Library /> 从参考库选取
              </Button>
              {activePreviewUrl && (
                <Button size="icon-sm" variant="ghost" aria-label="移除参考图" disabled={Boolean(busy)} onClick={() => changeReference(null)}>
                  <X />
                </Button>
              )}
            </div>
            {activePreviewUrl && (
              <div className="flex flex-col gap-3">
                <div className="relative h-48 w-full overflow-hidden border border-line bg-g0">
                  {localPreviewUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={localPreviewUrl} alt="本地参考图预览" className="size-full object-contain" />
                  ) : (
                    <LoadingImage
                      src={activePreviewUrl}
                      alt="素材参考图"
                      className="size-full"
                    />
                  )}
                  <TargetPointOverlay
                    active={extractMode !== "FULL"}
                    point={targetPoint}
                    onSelectPoint={(pt) => {
                      setTargetPoint(pt);
                      setExtractedPreviewUrl(null);
                      setConfirmedSubjectAsset(null);
                    }}
                    disabled={Boolean(busy)}
                  />
                </div>

                <TargetExtractControls
                  mode={extractMode}
                  onModeChange={(next) => {
                    setExtractMode(next);
                    setExtractedPreviewUrl(null);
                    setConfirmedSubjectAsset(null);
                    if (next === "FULL") setTargetPoint(null);
                  }}
                  targetPoint={targetPoint}
                  onClearPoint={() => {
                    setTargetPoint(null);
                    setExtractedPreviewUrl(null);
                    setConfirmedSubjectAsset(null);
                  }}
                  targetHint={targetHint}
                  onTargetHintChange={(v) => {
                    setTargetHint(v);
                    setExtractedPreviewUrl(null);
                    setConfirmedSubjectAsset(null);
                  }}
                  clarification={
                    assistState.status === "clarify"
                      ? assistState.clarification
                      : null
                  }
                  onPickCandidate={(cand) => {
                    setTargetHint(cand);
                    void prepare(cand);
                  }}
                  disabled={Boolean(busy)}
                />

                {extractMode !== "FULL" && (
                  <div className="flex flex-col gap-2.5 border border-line bg-g0 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="swiss-mono text-[10px]">
                        去背景主体提取（生图参考）
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        className="h-7 px-2.5 text-xs"
                        loading={busy === "extract"}
                        disabled={Boolean(busy)}
                        onClick={extractSubject}
                      >
                        <Scissors className="size-3.5" />
                        {extractedPreviewUrl ? "重新提取主体图" : "提取主体图预览"}
                      </Button>
                    </div>

                    {extractedPreviewUrl && (
                      <div className="flex flex-col gap-2">
                        <div className="swiss-checker relative h-40 w-full overflow-hidden border border-line">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={extractedPreviewUrl}
                            alt="去背景主体图预览"
                            className="size-full object-contain"
                          />
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono text-[11px] text-muted">
                            {confirmedSubjectAsset
                              ? "已确认：后续生成预览将使用此主体图"
                              : "请确认主体图是否准确后再用于生图"}
                          </span>
                          <Button
                            type="button"
                            size="sm"
                            variant={confirmedSubjectAsset ? "secondary" : "primary"}
                            className="h-7 px-3 text-xs"
                            loading={busy === "upload"}
                            disabled={Boolean(busy) || Boolean(confirmedSubjectAsset)}
                            onClick={confirmExtractedSubject}
                          >
                            <Check className="size-3.5" />
                            {confirmedSubjectAsset ? "已确认使用" : "确认使用主体图"}
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
            <Button variant="primary" onClick={() => void prepare()} loading={busy === "prepare"}
              disabled={Boolean(busy) || (!idea.trim() && !activePreviewUrl)}>
              <Sparkles /> AI 整理提示词
            </Button>

            <StreamingAssistPanel
              state={assistState}
              mode="full"
              categories={categories}
              onChangeDraft={(patch) =>
                setAssistState((prev) =>
                  prev.draft ? { ...prev, draft: { ...prev.draft, ...patch } } : prev
                )
              }
              onCancel={() => assistAbortRef.current?.abort()}
              onRegenerate={() => void prepare()}
              onDiscard={() => setAssistState(INITIAL_STREAMING_ASSIST_STATE)}
              onAdopt={adoptAssistDraft}
              onPickClarification={(cand) => {
                setTargetHint(cand);
                void prepare(cand);
              }}
            />
          </div>

          <div className="flex h-11 items-center justify-between border-b border-line bg-g2 px-6">
            <span className="swiss-mono">02 · 生成参数</span>
            <span className="font-interface text-xs text-muted">GENERATE</span>
          </div>
          <div className="space-y-4 bg-g0 p-6">
            <Field label="中文提示词" htmlFor="material-zh">
              <Textarea id="material-zh" rows={3} maxLength={10000} disabled={Boolean(busy)}
                value={draft.promptZh} onChange={(e) => updateDraft("promptZh", e.target.value)} />
            </Field>
            <Field label="英文提示词" htmlFor="material-en">
              <Textarea id="material-en" rows={3} maxLength={10000} disabled={Boolean(busy)}
                value={draft.promptEn} onChange={(e) => updateDraft("promptEn", e.target.value)} />
            </Field>
            <Field label="负向提示词" htmlFor="material-negative">
              <Textarea id="material-negative" rows={2} maxLength={5000} disabled={Boolean(busy)}
                value={draft.negativePrompt} onChange={(e) => updateDraft("negativePrompt", e.target.value)} />
            </Field>
            <div className="flex flex-wrap items-end gap-3">
              <Field label="画面比例" htmlFor="material-ratio">
                <select id="material-ratio" className={selectClass} disabled={Boolean(busy)} value={ratio}
                  onChange={(e) => { setRatio(e.target.value); setJob(null); setSaved(null); }}>
                  <option value="">模型默认</option>
                  {["1:1", "3:4", "4:3", "16:9", "9:16"].map((value) => <option key={value}>{value}</option>)}
                </select>
              </Field>
              <Button variant="primary" onClick={generate} loading={busy === "generate"} disabled={Boolean(busy) || !seedPrompt}>
                <Sparkles /> 生成预览
              </Button>
            </div>
          </div>
        </div>

        <div className="flex min-w-0 flex-col bg-g1">
          <div className="flex h-11 items-center justify-between border-b border-line bg-g2 px-6">
            <span className="swiss-mono">03 · 预览与入库</span>
            <span className="font-interface text-xs text-accent">{saved ? "SAVED" : job?.outputMedia ? "READY" : "PREVIEW"}</span>
          </div>
          <div className="flex flex-col gap-4 p-6">
            <UploadDisclaimer compact />
            <div
              ref={previewBoxRef}
              className="swiss-checker relative grid h-[min(48dvh,460px)] min-h-44 place-items-center border border-line"
              style={
                previewHeight.size ? { height: `${previewHeight.size}px` } : undefined
              }
            >
              <ResizeHandle
                axis="y"
                edge="bottom"
                onDelta={(d) =>
                  previewHeight.adjustBy(
                    d,
                    previewBoxRef.current?.getBoundingClientRect().height ?? 360
                  )
                }
                onReset={previewHeight.reset}
                className="hidden lg:block"
              />
              <span aria-hidden="true" className="pointer-events-none absolute -top-px -left-px z-10 size-[14px] border-t-2 border-l-2 border-accent" />
              <span aria-hidden="true" className="pointer-events-none absolute -top-px -right-px z-10 size-[14px] border-t-2 border-r-2 border-accent" />
              <span aria-hidden="true" className="pointer-events-none absolute -bottom-px -left-px z-10 size-[14px] border-b-2 border-l-2 border-accent" />
              <span aria-hidden="true" className="pointer-events-none absolute -bottom-px -right-px z-10 size-[14px] border-b-2 border-r-2 border-accent" />
              {job?.outputMedia ? (
                <LoadingImage src={job.outputMedia.url} alt="生成的素材预览" />
              ) : (
                <p role="status" className="swiss-mono">
                  {busy === "generate" ? "AI 正在生图…" : "生成后在这里查看预览"}
                </p>
              )}
            </div>
            <Field label="素材名称" htmlFor="material-title">
              <Input id="material-title" maxLength={120} disabled={Boolean(busy) || Boolean(saved)}
                value={draft.title} onChange={(e) => updateDraft("title", e.target.value)} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="分类" htmlFor="material-category">
                <select id="material-category" className={selectClass} value={draft.category} disabled={Boolean(busy) || Boolean(saved)}
                  onChange={(e) => updateDraft("category", e.target.value)}>
                  {!categories.some(({ key }) => key === draft.category) && <option value={draft.category}>{meta(draft.category).zh}</option>}
                  {categories.map(({ key, label }) => <option key={key} value={key}>{label}</option>)}
                </select>
              </Field>
              <Field label="可见性" htmlFor="material-visibility">
                <select id="material-visibility" className={selectClass} value={visibility} disabled={Boolean(busy) || Boolean(saved)}
                  onChange={(e) => setVisibility(e.target.value as Visibility)}>
                  {VISIBILITIES.map((value) => <option key={value} value={value}>{VISIBILITY_META[value].label}</option>)}
                </select>
              </Field>
            </div>
            <Field label="标签" htmlFor="material-tags" hint="用逗号、顿号或换行分隔。">
              <Textarea id="material-tags" rows={2} disabled={Boolean(busy) || Boolean(saved)}
                value={draft.tags} onChange={(e) => updateDraft("tags", e.target.value)} />
            </Field>
            <Button variant="primary" onClick={save} loading={busy === "save"}
              disabled={Boolean(busy) || Boolean(saved) || !job?.outputMedia || !draft.title.trim()}>
              {saved ? <><Check /> 已保存入库</> : <><Save /> 保存入库</>}
            </Button>
            {saved && (
              <Button asChild variant="secondary">
                <Link href="/?mine=1">查看我的参考</Link>
              </Button>
            )}
          </div>
        </div>
      </div>

      <ReferencePickerModal open={pickerOpen} onOpenChange={setPickerOpen} defaultCategory="ALL"
        slotLabel="素材参考图" onSelect={(item) => {
          if (!item.coverMedia) {
            toast.error("这条参考没有封面图，请选择有图片的素材");
            return;
          }
          changeReference({ asset: item.coverMedia, promptId: item.id });
          setPickerOpen(false);
        }} />
    </div>
  );
}
