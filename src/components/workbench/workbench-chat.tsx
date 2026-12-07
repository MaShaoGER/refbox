"use client";

import * as React from "react";
import { ArrowDownRight, ArrowUp, Check, ChevronDown, ChevronUp, FileText, ImageIcon, PanelsTopLeft, Sparkles, Square, X } from "lucide-react";
import { formatRelative } from "@/components/labels";
import { streamAiAssist } from "@/components/ai/stream-assist-client";
import { Button } from "@/components/ui/button";
import { LoadingImage } from "@/components/ui/loading-image";
import { Textarea } from "@/components/ui/textarea";
import { api, errorMessage } from "@/hooks/api";
import { workbenchReferenceKey } from "@/lib/ai/workbench-reference";
import { cn } from "@/lib/utils";
import type {
  AiAssistResponse, AssistContextFragment, AssistExistingFields, GenerationJobDTO,
  GenerationJobsListResponse, MediaAssetDTO, WorkbenchAssistContext, WorkbenchFragmentPatch,
} from "@/types/api";

const PAGE_SIZE = 20;
const STATUS = { PENDING: "等待生成", RUNNING: "正在生成", SUCCEEDED: "已生成", FAILED: "生成失败" };

export interface ChatGeneration {
  job: GenerationJobDTO;
  error?: string;
}

export interface WorkbenchChatDraft {
  text: string;
  language: "zh" | "en";
  negativePrompt?: string;
  references: NonNullable<AiAssistResponse["workbenchReferences"]>;
  fragmentPatches?: WorkbenchFragmentPatch[];
  target?: GenerationJobDTO;
}

interface DraftPreview {
  prompt: string;
  negativePrompt: string;
  images: Array<{ media: MediaAssetDTO; roleLabel: string; label?: string }>;
  error?: string;
}

export interface ChatTurn {
  id: string;
  message: string;
  scope: string[];
  result?: AiAssistResponse;
  target?: GenerationJobDTO;
  reply?: string;
  candidates?: string[];
  progress?: string;
  error?: string;
}

interface Props {
  visible: boolean;
  seriesJob: GenerationJobDTO | null;
  onViewOutput: (job: GenerationJobDTO) => void;
  disabled: boolean;
  generating: boolean;
  scene: AssistExistingFields;
  fragments: AssistContextFragment[];
  generations: Record<string, ChatGeneration>;
  adoptedTurn: string | null;
  initialTurns?: ChatTurn[];
  onTurnsChange?: (turns: ChatTurn[]) => void;
  preview: (draft: WorkbenchChatDraft) => DraftPreview;
  adopt: (turnId: string, draft: WorkbenchChatDraft, options?: { generate?: boolean }) => void;
}

function ImageTile({ media, label }: { media: MediaAssetDTO; label: string }) {
  return (
    <a href={media.url} target="_blank" rel="noreferrer" title={label}
      className="group flex min-w-0 items-center gap-2 focus-visible:outline focus-visible:outline-accent">
      <span className="relative block size-10 shrink-0 overflow-hidden rounded-lg border border-line bg-g2">
        <LoadingImage src={media.thumbUrl} alt="" imageClassName="object-cover" loading="lazy" compact retry={false} />
      </span>
      <span className="min-w-0 break-words text-xs group-hover:underline">{label}</span>
    </a>
  );
}

function Suggestion({ turn, preview, adopted, generating, disabled, onAdopt }: {
  turn: ChatTurn;
  preview: Props["preview"];
  adopted: boolean;
  generating: boolean;
  disabled: boolean;
  onAdopt: (draft: WorkbenchChatDraft, options?: { generate?: boolean }) => void;
}) {
  const [language, setLanguage] = React.useState<"zh" | "en">("zh");
  const result = turn.result;
  const patches = result?.fragmentPatches ?? [];
  if (!result || (!result.promptZh && !result.promptEn && patches.length === 0)) return null;
  const draft: WorkbenchChatDraft = {
    text: (language === "zh" ? result.promptZh || result.promptEn : result.promptEn || result.promptZh).trim(),
    language,
    negativePrompt: result.negativePrompt,
    references: result.workbenchReferences ?? [],
    fragmentPatches: patches.length > 0 ? patches : undefined,
    target: turn.target,
  };
  const submission = preview(draft);
  const hasBilingualScene = Boolean(result.promptZh && result.promptEn);
  const hasBilingualPatch = patches.some((patch) => Boolean(patch.detailZh && patch.detailEn));

  return (
    <details open className="group/draft overflow-hidden rounded-2xl border border-line bg-g1 motion-safe:animate-card-in">
      <summary className="flex cursor-pointer list-none items-center gap-2.5 bg-g2/55 px-3.5 py-3 text-sm font-semibold focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
        <FileText className="size-4 shrink-0 text-accent" aria-hidden />
        <span className="flex-1">拟提交的提示词</span>
        {adopted && <Check className="size-4 text-accent" aria-label="已采用" />}
        <ChevronDown className="size-4 shrink-0 text-muted transition-transform duration-200 ease-[var(--ease-out-expo)] group-open/draft:rotate-180" aria-hidden />
      </summary>
      <div className="space-y-4 border-t border-line px-3.5 py-3.5">
        {(hasBilingualScene || hasBilingualPatch) && (
          <div aria-label="提示词语言" className="inline-flex gap-0.5 rounded-lg bg-g0 p-0.5">
            <Button type="button" size="sm" variant="ghost" className={cn("h-7 rounded-md px-2.5", language === "zh" && "bg-g3 text-fg")} aria-pressed={language === "zh"} onClick={() => setLanguage("zh")}>中文</Button>
            <Button type="button" size="sm" variant="ghost" className={cn("h-7 rounded-md px-2.5", language === "en" && "bg-g3 text-fg")} aria-pressed={language === "en"} onClick={() => setLanguage("en")}>English</Button>
          </div>
        )}
        {submission.prompt && (
          <p className="max-h-52 overflow-y-auto whitespace-pre-wrap break-words text-sm leading-relaxed text-fg">{submission.prompt}</p>
        )}
        {patches.length > 0 && (
          <div className="space-y-2 border-t border-line pt-3">
            <p className="text-xs font-medium text-muted">将更新的参考图提示词</p>
            <div className="space-y-1.5">
              {patches.map((patch, index) => {
                const detail = (language === "en" ? patch.detailEn || patch.detailZh : patch.detailZh || patch.detailEn || "").trim();
                return (
                  <div key={`${patch.uid ?? patch.roleKey}-${index}`} className="rounded-lg border border-line bg-g0 px-2.5 py-2 text-xs">
                    <span className="font-medium text-accent">{patch.roleLabel || patch.roleKey}：</span>
                    <span className="whitespace-pre-wrap break-words text-fg">{detail}</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
        {submission.negativePrompt && <p className="whitespace-pre-wrap break-words text-xs leading-relaxed text-muted">负向提示词　{submission.negativePrompt}</p>}
        {submission.images.length > 0 && (
          <div className="space-y-2 border-t border-line pt-3">
            <p className="text-xs font-medium text-muted">随生成提交的图片</p>
            <div className="grid gap-2 @min-[620px]/chat:grid-cols-2">
              {submission.images.map(({ media, roleLabel, label }, index) => (
                <ImageTile key={`${media.id}-${index}`} media={media} label={label && label !== roleLabel ? `${roleLabel} · ${label}` : roleLabel} />
              ))}
            </div>
          </div>
        )}
        {submission.error && <p className="text-xs text-danger">{submission.error}</p>}
        <div className="border-t border-line pt-3">
          {adopted ? (
            generating ? (
              <p role="status" className="flex items-center gap-2 text-xs text-muted">
                <span className="size-1.5 shrink-0 rounded-full bg-accent motion-safe:animate-pulse" aria-hidden />
                正在提交生成…
              </p>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <p role="status" className="flex items-center gap-2 text-xs">
                  <Check className="size-4 text-accent" /> 已回填工作台
                </p>
                <Button type="button" size="sm" variant="primary" className="rounded-lg" disabled={disabled || Boolean(submission.error)} onClick={() => onAdopt(draft, { generate: true })}>
                  <Sparkles aria-hidden /> 直接生成
                </Button>
              </div>
            )
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" size="sm" variant="primary" className="rounded-lg" disabled={disabled || Boolean(submission.error)} onClick={() => onAdopt(draft, { generate: true })}>
                <Sparkles aria-hidden /> 采用并生成
              </Button>
              <Button type="button" size="sm" variant="outline" className="rounded-lg" disabled={disabled || Boolean(submission.error)} onClick={() => onAdopt(draft)}>
                仅回填工作台 <ArrowDownRight aria-hidden />
              </Button>
            </div>
          )}
        </div>
      </div>
    </details>
  );
}

function useGenerationRecords(url: string | undefined, revision: string | undefined, reload: number) {
  const [result, setResult] = React.useState<{ url: string; data?: GenerationJobsListResponse; error?: string }>();
  React.useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    void api<GenerationJobsListResponse>(url, { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setResult({ url, data }); })
      .catch((err) => {
        if (!controller.signal.aborted) setResult({ url, error: errorMessage(err, "读取生成记录失败") });
      });
    return () => controller.abort();
  }, [url, revision, reload]);
  return result?.url === url ? result : undefined;
}

export function WorkbenchChat({
  visible, seriesJob, onViewOutput, disabled, generating, scene, fragments, generations, adoptedTurn, initialTurns, onTurnsChange, preview, adopt,
}: Props) {
  const [turns, setTurns] = React.useState<ChatTurn[]>(() => initialTurns ?? []);
  const onTurnsChangeRef = React.useRef(onTurnsChange);
  onTurnsChangeRef.current = onTurnsChange;
  React.useEffect(() => {
    onTurnsChangeRef.current?.(turns);
  }, [turns]);
  const [message, setMessage] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [recordsOpen, setRecordsOpen] = React.useState(false);
  const recordsId = React.useId();
  const recordsButtonRef = React.useRef<HTMLButtonElement>(null);
  const [recordView, setRecordView] = React.useState<"current" | "history">("current");
  const [roundPage, setRoundPage] = React.useState(1);
  const [historyPage, setHistoryPage] = React.useState(1);
  const [reload, setReload] = React.useState(0);
  const [inspected, setInspected] = React.useState<GenerationJobDTO>();
  const [target, setTarget] = React.useState<GenerationJobDTO>();
  const [ignoreGeneratedTargetId, setIgnoreGeneratedTargetId] = React.useState<string>();
  const [sendImage, setSendImage] = React.useState<{ jobId: string; media: MediaAssetDTO }>();
  const [selectedReferences, setSelectedReferences] = React.useState<string[]>([]);
  const abortRef = React.useRef<AbortController | null>(null);
  const transcriptRef = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLTextAreaElement>(null);

  const groupParam = seriesJob ? encodeURIComponent(seriesJob.groupId) : undefined;
  const revision = seriesJob ? `${seriesJob.id}-${seriesJob.status}` : undefined;
  const currentRecords = useGenerationRecords(
    visible && groupParam ? `/api/ai/jobs?page=${roundPage}&pageSize=${PAGE_SIZE}&groupId=${groupParam}` : undefined,
    revision, reload,
  );
  const historicalRecords = useGenerationRecords(
    visible ? `/api/ai/jobs?page=${historyPage}&pageSize=${PAGE_SIZE}${groupParam ? `&excludeGroupId=${groupParam}` : ""}` : undefined,
    revision, reload,
  );
  const showingCurrent = recordView === "current";
  const records = showingCurrent ? currentRecords : historicalRecords;
  const page = showingCurrent ? roundPage : historyPage;
  const setPage = showingCurrent ? setRoundPage : setHistoryPage;
  const recordsBusy = !records && (!showingCurrent || Boolean(seriesJob));
  const currentJobs = currentRecords?.data?.items ?? [];
  const historicalJobs = historicalRecords?.data?.items ?? [];
  const displayedJobs = showingCurrent ? currentJobs : historicalJobs;
  const roundNumbers = new Map(currentJobs.map((job, index) => [
    job.id, (currentRecords?.data?.total ?? 0) - (roundPage - 1) * PAGE_SIZE - index,
  ]));
  const roundName = (job: GenerationJobDTO) => {
    if (job.groupId !== seriesJob?.groupId) return "历史生成";
    const number = roundNumbers.get(job.id);
    return number ? `第 ${number} 轮` : "当前生成";
  };
  const generatedTarget = seriesJob?.outputMedia && seriesJob.id !== ignoreGeneratedTargetId ? seriesJob : undefined;
  const editTarget = target ?? generatedTarget;
  const viewed = inspected ?? (showingCurrent ? currentJobs[0] ?? seriesJob ?? undefined : undefined);
  const focused = recordView === "history" && !inspected ? seriesJob ?? undefined : viewed;

  React.useEffect(() => () => abortRef.current?.abort(), []);

  const newestTurn = turns.at(-1);
  React.useEffect(() => {
    const node = transcriptRef.current;
    if (visible && node) node.scrollTop = node.scrollHeight;
  }, [visible, newestTurn?.id, newestTurn?.result, newestTurn?.reply, newestTurn?.error, generations]);

  const updateTurn = (id: string, patch: Partial<ChatTurn>) =>
    setTurns((current) => current.map((turn) => turn.id === id ? { ...turn, ...patch } : turn));

  const send = async (value: string) => {
    const text = value.trim();
    if (!text || abortRef.current || disabled) return;
    const id = crypto.randomUUID();
    const controller = new AbortController();
    abortRef.current = controller;
    const scope = [
      ...(focused ? [`查看 ${roundName(focused)}`] : []),
      ...(editTarget ? [`改图目标 ${roundName(editTarget)}`] : []),
      ...(sendImage ? ["附带图片供 AI 查看"] : []),
    ];
    const messages: WorkbenchAssistContext["messages"] = turns.slice(-4).flatMap((turn) => {
      const answer = [turn.reply || turn.result?.insight, turn.result?.promptZh || turn.result?.promptEn]
        .filter(Boolean).join("\n").slice(0, 4000);
      return answer
        ? [{ role: "user" as const, text: turn.message }, { role: "assistant" as const, text: answer }]
        : [];
    });
    setMessage("");
    setSendImage(undefined);
    setBusy(true);
    setTurns((current) => [...current, { id, message: text, scope, target: editTarget, progress: "正在连接 AI 助手…" }]);
    try {
      let clarified = false;
      const result = await streamAiAssist({
        action: "enhance",
        prompt: text,
        existingFields: scene,
        contextFragments: fragments,
        workbench: {
          currentSeriesJobId: seriesJob?.id,
          activeJobId: focused?.id,
          editTargetJobId: editTarget?.id,
          jobIds: [...currentJobs.slice(0, 14), ...historicalJobs.slice(0, currentJobs.length ? 6 : 20)].map((job) => job.id),
          readJobIds: seriesJob && focused?.id !== seriesJob.id ? [seriesJob.id] : [],
          referenceKeys: selectedReferences,
          image: sendImage ? { jobId: sendImage.jobId, mediaId: sendImage.media.id } : undefined,
          messages,
        },
      }, {
        signal: controller.signal,
        onEvent: (event) => {
          if (event.type === "step") updateTurn(id, { progress: event.step });
          if (event.type === "insight") updateTurn(id, { reply: event.insight });
          if (event.type === "clarify") {
            clarified = true;
            updateTurn(id, { reply: event.question, candidates: event.candidates, progress: undefined });
          }
        },
      });

      if (result) updateTurn(id, { result, reply: undefined, progress: undefined });
      else if (!clarified) throw new Error("AI 助手未返回答复，请重试");
    } catch (err) {
      updateTurn(id, {
        progress: undefined,
        error: controller.signal.aborted ? "已停止本次回复" : errorMessage(err, "AI 助手请求失败"),
      });
    } finally {
      abortRef.current = null;
      setBusy(false);
    }
  };

  const inspect = (job: GenerationJobDTO) => {
    setInspected(job);
    setSelectedReferences([]);
  };

  const chooseImage = (jobId: string, media: MediaAssetDTO) =>
    setSendImage((current) => current?.jobId === jobId && current.media.id === media.id ? undefined : { jobId, media });

  const closeRecords = () => {
    setRecordsOpen(false);
    recordsButtonRef.current?.focus({ preventScroll: true });
  };

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-[22px] border border-line bg-g0"
      onKeyDown={(event) => {
        if (recordsOpen && event.key === "Escape") {
          event.preventDefault();
          closeRecords();
        }
      }}>
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-line bg-g1/65 px-3.5 py-2.5 sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="grid size-8 shrink-0 place-items-center rounded-xl border border-accent/20 bg-accent/10 text-accent">
            <Sparkles className="size-4" aria-hidden />
          </span>
          <h2 className="truncate text-sm font-semibold">生图对话助手</h2>
          {generating && <span role="status" className="hidden text-xs text-muted sm:inline">生成中…</span>}
        </div>
        <Button ref={recordsButtonRef} type="button" size="sm" variant="ghost"
          aria-controls={recordsId} aria-expanded={recordsOpen}
          className={cn("h-8 rounded-lg px-2.5", recordsOpen && "bg-g3 text-fg")}
          onClick={() => setRecordsOpen((open) => !open)}>
          <PanelsTopLeft aria-hidden />
          生成记录
        </Button>
      </header>

      <div className="relative min-h-0 flex-1 overflow-hidden">
        <section aria-label="对话" inert={recordsOpen} className="flex h-full min-h-0 min-w-0 flex-col">
          <div ref={transcriptRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            <div className={cn("mx-auto max-w-2xl space-y-6 px-4 py-5 sm:px-7 sm:py-6", turns.length === 0 && "grid min-h-full place-items-center")}>
              {turns.length === 0 && (
                <div className="w-full max-w-md py-5 text-center">
                  <div className="mx-auto mb-4 grid size-14 place-items-center rounded-[20px] border border-accent/25 bg-accent/10 text-accent shadow-[0_0_32px_color-mix(in_srgb,var(--accent)_12%,transparent)]">
                    <Sparkles className="size-6" aria-hidden />
                  </div>
                  <h3 className="text-xl font-semibold tracking-tight sm:text-2xl">下一张图，想怎么做？</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted">描述你想要的画面，也可以从生成记录选一张继续改。</p>
                  <div className="mt-5 flex flex-wrap justify-center gap-2">
                    {(currentRecords?.data?.total && currentRecords.data.total > 1
                      ? ["更有电影感", "保留构图，把背景换成夜景", "第二轮用了哪张参考图？"]
                      : ["更有电影感", "保留构图，把背景换成夜景"]
                    ).map((sample) => (
                      <Button key={sample} type="button" size="sm" variant="ghost" className="h-8 rounded-full border border-line bg-g1 px-3 text-fg"
                        onClick={() => { setMessage(sample); inputRef.current?.focus({ preventScroll: true }); }}>
                        {sample}<ArrowDownRight className="text-muted" aria-hidden />
                      </Button>
                    ))}
                  </div>
                </div>
              )}
              {turns.map((turn) => {
                const recordedGeneration = generations[turn.id];
                const refreshedJob = recordedGeneration && [...currentJobs, ...historicalJobs].find(({ id, status }) =>
                  id === recordedGeneration.job.id && (status === "SUCCEEDED" || status === "FAILED")
                );
                const generation = refreshedJob
                  ? { job: refreshedJob, error: refreshedJob.errorMessage ?? undefined }
                  : recordedGeneration;
                return (
                  <article key={turn.id} className="space-y-4 motion-safe:animate-card-in">
                    <div className="ml-auto w-fit max-w-[92%] rounded-2xl rounded-br-md border border-accent/15 bg-[color-mix(in_srgb,var(--accent)_8%,var(--color-g1))] px-3.5 py-2.5">
                      <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{turn.message}</p>
                      {turn.scope.length > 0 && <p className="mt-1.5 text-[11px] leading-relaxed text-muted">{turn.scope.join(" / ")}</p>}
                    </div>
                    <div className="grid grid-cols-[26px_minmax(0,1fr)] items-start gap-2.5">
                      <span className="grid size-[26px] place-items-center rounded-lg bg-accent/10 text-accent"><Sparkles className="size-3.5" aria-hidden /></span>
                      <div className="min-w-0 space-y-3">
                        {turn.progress && <p role="status" className="flex min-h-[26px] items-center gap-2 text-xs text-muted">
                          <span className="size-1.5 shrink-0 rounded-full bg-accent motion-safe:animate-pulse" aria-hidden />
                          {turn.progress}
                        </p>}
                        {turn.error && (
                          <p role="alert" className="flex flex-wrap items-center gap-2 text-sm text-danger">
                            {turn.error}
                            <Button type="button" size="sm" variant="ghost" onClick={() => { setMessage(turn.message); inputRef.current?.focus({ preventScroll: true }); }}>重填消息</Button>
                          </p>
                        )}
                        {(turn.reply || turn.result?.insight) && <p className="min-h-[26px] whitespace-pre-wrap break-words pt-0.5 text-sm leading-relaxed motion-safe:animate-fade-in">{turn.reply || turn.result?.insight}</p>}
                        {turn.candidates && turn.candidates.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-1">
                            {turn.candidates.map((choice, index) => <Button key={`${choice}-${index}`} type="button" size="sm" variant="outline" onClick={() => { setMessage(choice); inputRef.current?.focus({ preventScroll: true }); }}>{choice}</Button>)}
                          </div>
                        )}
                        {!generation && <Suggestion turn={turn} preview={preview} adopted={adoptedTurn === turn.id}
                          generating={generating}
                          disabled={busy || generating || disabled} onAdopt={(draft, options) => {
                            adopt(turn.id, draft, options);
                            setSelectedReferences([]);
                            setTarget(undefined);
                            setInspected(undefined);
                            setRecordView("current");
                            setRoundPage(1);
                          }} />}
                        {generation && (
                          <div className="space-y-3 rounded-2xl border border-line bg-g1 p-3 motion-safe:animate-fade-in">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="shrink-0 rounded-full bg-g3 px-2 py-1">{roundName(generation.job)} · {generation.error && generation.job.status !== "FAILED" ? "状态待确认" : STATUS[generation.job.status]}</span>
                              <span className="break-all text-muted">{generation.job.modelId}</span>
                            </div>
                            {generation.error && <p role="alert" className="break-words text-xs text-danger">{generation.error}</p>}
                            {generation.job.outputMedia && (
                              <>
                                <a href={generation.job.outputMedia.url} target="_blank" rel="noreferrer" className="relative block h-56 overflow-hidden rounded-xl border border-line bg-g0">
                                  <LoadingImage src={generation.job.outputMedia.url} alt="对话轮次成图" loading="lazy" />
                                </a>
                                <Button type="button" size="sm" variant="outline" onClick={() => {
                                  setRecordView("current");
                                  inspect(generation.job);
                                  setTarget(generation.job);
                                  inputRef.current?.focus({ preventScroll: true });
                                }}>继续改这张图</Button>
                              </>
                            )}
                            <details className="text-xs text-muted">
                              <summary className="cursor-pointer">查看实际提交的提示词</summary>
                              <p className="mt-2 whitespace-pre-wrap break-words text-fg">{generation.job.prompt}</p>
                            </details>
                          </div>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
          <form className="mx-auto w-full max-w-2xl shrink-0 px-3 pb-3 sm:px-6 sm:pb-5" onSubmit={(event) => { event.preventDefault(); void send(message); }}>
            <div className="space-y-2 rounded-[18px] border border-line bg-g1 p-2.5 transition-colors duration-150 focus-within:border-accent/55">
              {(editTarget || sendImage || selectedReferences.length > 0) && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {editTarget?.outputMedia && <Button type="button" size="sm" variant="outline" className="h-7 rounded-full px-2.5" onClick={() => { setTarget(undefined); setIgnoreGeneratedTargetId(seriesJob?.id); }}>改图目标 · {roundName(editTarget)} ×</Button>}
                  {sendImage && <Button type="button" size="sm" variant="outline" className="h-7 rounded-full px-2.5" onClick={() => setSendImage(undefined)}>下一条让 AI 看图 ×</Button>}
                  {selectedReferences.length > 0 && <Button type="button" size="sm" variant="outline" className="h-7 rounded-full px-2.5" onClick={() => setSelectedReferences([])}>沿用 {selectedReferences.length} 张参考图 ×</Button>}
                </div>
              )}
              <div className="flex items-end gap-2">
                <Textarea ref={inputRef} aria-label="给生图助手发消息" value={message} rows={2} maxLength={4000} placeholder="描述你想改的画面，或询问某一轮…"
                  className="min-h-12 resize-none rounded-lg border-0 bg-transparent px-2 py-1.5 text-sm placeholder:text-muted shadow-none focus:shadow-none" onChange={(e) => setMessage(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      void send(message);
                    }
                  }} />
                {busy
                  ? <Button type="button" size="sm" variant="outline" className="rounded-xl" onClick={() => abortRef.current?.abort()}><Square aria-hidden /> 停止</Button>
                  : <Button type="submit" size="sm" variant="primary" className="rounded-xl" disabled={!message.trim() || disabled}><ArrowUp aria-hidden /> 发送</Button>}
              </div>
            </div>
          </form>
        </section>

        <div aria-hidden="true" onClick={recordsOpen ? closeRecords : undefined} className={cn(
          "absolute inset-0 z-10 bg-black/45 transition-opacity duration-200 ease-[var(--ease-out-expo)]",
          recordsOpen ? "opacity-100" : "pointer-events-none opacity-0",
        )} />
        <aside id={recordsId} aria-label="生成记录" inert={!recordsOpen} className={cn(
          "absolute inset-y-0 right-0 z-20 w-full max-w-[332px] overflow-y-auto overscroll-contain border-l border-line bg-g1 shadow-2xl transition-[opacity,translate,visibility] duration-200 ease-[var(--ease-out-expo)]",
          recordsOpen ? "visible translate-x-0 opacity-100" : "invisible translate-x-full opacity-0",
        )}>
          <div className="sticky top-0 z-10 flex flex-wrap items-center gap-1 border-b border-line bg-g1 p-2.5">
            {(["current", "history"] as const).map((mode) => (
              <Button key={mode} size="sm" type="button" variant="ghost" className={cn("h-8 rounded-lg px-2.5", recordView === mode && "bg-g3 text-fg")}
                aria-pressed={recordView === mode} onClick={() => {
                  setRecordView(mode);
                  setInspected(undefined);
                  setSelectedReferences([]);
                }}>{mode === "current" ? "当前多轮" : "历史生成"}</Button>
            ))}
            <Button type="button" size="icon-sm" variant="ghost" aria-label="收起生成记录" className="ml-auto size-8 rounded-lg" onClick={closeRecords}><X aria-hidden /></Button>
          </div>
          <div className="space-y-4 px-3.5 py-3">
            {records?.error && <p role="alert" className="text-xs text-danger">{records.error} <button type="button" className="underline" onClick={() => setReload(reload + 1)}>重试</button></p>}
            {recordsBusy && <p role="status" className="text-xs text-muted">正在读取记录…</p>}
            {!recordsBusy && !records?.error && displayedJobs.length === 0 && (
              <p className="text-xs leading-relaxed text-muted">{showingCurrent ? "首次生成后，这里会从第 1 轮开始记录。" : "暂无历史生成。"}</p>
            )}
            {displayedJobs.length > 0 && (
              <div className="max-h-44 overflow-y-auto rounded-xl border border-line bg-g0">
                {displayedJobs.map((job) => (
                  <button key={job.id} type="button" aria-pressed={viewed?.id === job.id} onClick={() => inspect(job)}
                    className={cn("flex w-full items-center gap-2 border-b border-line p-1.5 text-left last:border-b-0 hover:bg-g2 focus-visible:outline focus-visible:-outline-offset-1 focus-visible:outline-accent", viewed?.id === job.id && "bg-accent/10")}>
                    <span className="relative grid size-8 shrink-0 place-items-center overflow-hidden rounded-md border border-line bg-g1">
                      {job.outputMedia
                        ? <LoadingImage src={job.outputMedia.thumbUrl} alt="" imageClassName="object-cover" compact retry={false} />
                        : <ImageIcon className="size-3.5 text-muted" />}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-xs font-semibold">{showingCurrent ? roundName(job) : formatRelative(job.createdAt)}</span>
                      <span className="block truncate text-[11px] text-muted">{job.prompt || STATUS[job.status]}</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
            {((records?.data?.totalPages ?? 0) > 1 || page > 1) && (
              <nav aria-label="生成记录分页" className="flex items-center justify-end gap-1">
                <Button size="icon" className="size-7" type="button" variant="ghost" aria-label="较新记录" disabled={page === 1 || recordsBusy} onClick={() => setPage(page - 1)}><ChevronUp className="size-4" /></Button>
                <span className="text-[11px] tabular-nums text-muted">{page}/{records?.data?.totalPages}</span>
                <Button size="icon" className="size-7" type="button" variant="ghost" aria-label="较早记录" disabled={page >= (records?.data?.totalPages ?? 1) || recordsBusy} onClick={() => setPage(page + 1)}><ChevronDown className="size-4" /></Button>
              </nav>
            )}
            {viewed && (
              <div className="space-y-3 rounded-xl border border-line bg-g0 p-3">
                <h4 className="text-sm font-semibold">{roundName(viewed)}详情</h4>
                <p className="break-words text-xs leading-relaxed text-muted">{[STATUS[viewed.status], viewed.providerName, viewed.modelId, viewed.aspectRatio, viewed.imageSettings?.resolution, viewed.imageSettings?.size, viewed.imageSettings?.quality].filter(Boolean).join(" · ")}</p>
                <details className="border-y border-line py-2 text-xs">
                  <summary className="cursor-pointer">实际提交的提示词</summary>
                  <p className="mt-2 max-h-40 overflow-y-auto whitespace-pre-wrap break-words leading-relaxed">{viewed.prompt}</p>
                  {viewed.negativePrompt && <p className="mt-2 whitespace-pre-wrap break-words text-muted">负向提示词　{viewed.negativePrompt}</p>}
                </details>
                {viewed.outputMedia && (
                  <div className="space-y-1 border-b border-line pb-2">
                    <ImageTile media={viewed.outputMedia} label="成图" />
                    <div className="flex flex-wrap gap-1">
                      <Button type="button" size="sm" variant="ghost" onClick={() => onViewOutput(viewed)}>在输出中查看</Button>
                      <Button type="button" size="sm" variant="outline" aria-pressed={editTarget?.id === viewed.id} onClick={() => setTarget(viewed)}>{editTarget?.id === viewed.id ? "当前改图目标" : "设为改图目标"}</Button>
                      <Button type="button" size="sm" variant="ghost" aria-pressed={sendImage?.jobId === viewed.id && sendImage.media.id === viewed.outputMedia.id} onClick={() => chooseImage(viewed.id, viewed.outputMedia!)}>让 AI 看图</Button>
                    </div>
                  </div>
                )}
                {viewed.references.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-medium">参考图</p>
                    {viewed.references.map((reference, index) => {
                      const key = workbenchReferenceKey(viewed.id, reference);
                      const selected = selectedReferences.includes(key);
                      return (
                        <div key={`${key}-${index}`} className="space-y-1">
                          <ImageTile media={reference.media} label={reference.label && reference.label !== reference.roleLabel ? `${reference.roleLabel} · ${reference.label}` : reference.roleLabel} />
                          <div className="flex flex-wrap gap-1">
                            {reference.roleKey !== "source" && (
                              <Button type="button" size="sm" variant={selected ? "primary" : "outline"} aria-pressed={selected} disabled={!selected && selectedReferences.length >= 8}
                                onClick={() => setSelectedReferences((keys) => selected ? keys.filter((item) => item !== key) : [...keys, key])}>沿用此参考</Button>
                            )}
                            <Button type="button" size="sm" variant="ghost" aria-pressed={sendImage?.jobId === viewed.id && sendImage.media.id === reference.mediaId} onClick={() => chooseImage(viewed.id, reference.media)}>让 AI 看图</Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
