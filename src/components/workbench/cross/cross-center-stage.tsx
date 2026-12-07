"use client";

import * as React from "react";
import {
  Anchor,
  BookmarkPlus,
  Columns2,
  Download,
  FolderArchive,
  LayoutGrid,
  Play,
  RefreshCw,
  Rows3,
} from "lucide-react";
import { LoadingImage } from "@/components/ui/loading-image";
import { cn } from "@/lib/utils";
import type { GenerationBatchDTO, GenerationBatchItemDTO } from "@/types/api";
import { BeforeAfterSlider } from "../before-after-slider";
import { BATCH_ITEM_STATUS_META } from "./constants";

export function CrossCenterStage({
  batch,
  activeItem,
  activeIndex,
  prevItem,
  nextItem,
  centerView,
  splitMode,
  storyboardLayout,
  actionBusy,
  publishing,
  downloadingZip,
  onToggleSplitMode,
  onChangeStoryboardLayout,
  onSelectPanelAndRefine,
  onRunSingleItem,
  onSelectCandidate,
  onSetNextChainAnchor,
  onPublishPanel,
  onPublishAllDone,
  onDownloadZip,
}: {
  batch: GenerationBatchDTO;
  activeItem: GenerationBatchItemDTO | null;
  activeIndex: number;
  prevItem: GenerationBatchItemDTO | null;
  nextItem: GenerationBatchItemDTO | null;
  centerView: "single" | "storyboard";
  splitMode: boolean;
  storyboardLayout: "grid" | "webtoon";
  actionBusy: boolean;
  publishing: boolean;
  downloadingZip: boolean;
  onToggleSplitMode: () => void;
  onChangeStoryboardLayout: (layout: "grid" | "webtoon") => void;
  onSelectPanelAndRefine: (itemId: string) => void;
  onRunSingleItem: (itemId: string) => void;
  onSelectCandidate: (jobId: string, candidateIndex: number) => void;
  onSetNextChainAnchor: (nextItemId: string) => void;
  onPublishPanel: (item: GenerationBatchItemDTO) => void;
  onPublishAllDone: () => void;
  onDownloadZip: () => void;
}) {
  const items = batch.items ?? [];
  const doneItems = items.filter((it) => it.status === "DONE" && it.outputMedia?.url);

  if (centerView === "storyboard") {
    return (
      <main className="flex min-h-0 min-w-0 flex-col border-r border-[#3B3E42] bg-g1">
        {/* L1 bar */}
        <div className="flex h-[34px] shrink-0 items-center justify-between gap-2 border-b border-[#3B3E42] bg-g2 px-3.5">
          <div className="flex min-w-0 items-center gap-2">
            <span className="grid size-[18px] shrink-0 place-items-center border border-[#3B3E42] bg-[#090A0B] font-mono text-[10px] font-bold text-fg">
              Z
            </span>
            <span className="truncate text-xs font-bold text-fg">故事板总览</span>
            <span className="font-mono text-[10px] uppercase text-subtle">
              STORYBOARD · {doneItems.length}/{items.length} READY
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => onChangeStoryboardLayout("grid")}
              className={cn(
                "inline-flex h-6 items-center gap-1 border px-2 text-[11px]",
                storyboardLayout === "grid"
                  ? "border-fg bg-g4 font-semibold text-fg"
                  : "border-line bg-g1 text-muted hover:text-fg"
              )}
            >
              <LayoutGrid className="size-3" />
              3列网格
            </button>
            <button
              type="button"
              onClick={() => onChangeStoryboardLayout("webtoon")}
              className={cn(
                "inline-flex h-6 items-center gap-1 border px-2 text-[11px]",
                storyboardLayout === "webtoon"
                  ? "border-fg bg-g4 font-semibold text-fg"
                  : "border-line bg-g1 text-muted hover:text-fg"
              )}
            >
              <Rows3 className="size-3" />
              条漫竖排
            </button>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5">
            <span className="font-mono text-[11px] text-muted">
              点击任意分镜格即可直达单格精修视图
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={downloadingZip || doneItems.length === 0}
                onClick={onDownloadZip}
                className="inline-flex h-7 items-center gap-1.5 border border-line bg-g0 px-2.5 text-[11px] font-semibold text-fg hover:border-muted hover:bg-g2 disabled:opacity-45"
              >
                <FolderArchive className="size-3.5" />
                {downloadingZip ? "打包中…" : `打包 ZIP (${doneItems.length})`}
              </button>
              <button
                type="button"
                disabled={publishing || doneItems.length === 0}
                onClick={onPublishAllDone}
                className="inline-flex h-7 items-center gap-1.5 border border-line bg-g0 px-2.5 text-[11px] font-semibold text-fg hover:border-muted hover:bg-g2 disabled:opacity-45"
              >
                <BookmarkPlus className="size-3.5" />
                {publishing ? "入库中…" : "批量入库已完成格"}
              </button>
            </div>
          </div>

          <div
            className={cn(
              "grid border-t border-l border-line",
              storyboardLayout === "webtoon"
                ? "mx-auto w-full max-w-[520px] grid-cols-1"
                : "grid-cols-1 md:grid-cols-2 lg:grid-cols-3"
            )}
          >
            {items.map((item) => {
              const isActive = item.id === activeItem?.id;
              const statusMeta = BATCH_ITEM_STATUS_META[item.status];
              return (
                <div
                  key={item.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => onSelectPanelAndRefine(item.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelectPanelAndRefine(item.id);
                    }
                  }}
                  className={cn(
                    "flex cursor-pointer flex-col border-r border-b border-line bg-g0 transition-colors hover:bg-g2",
                    isActive &&
                      "shadow-[inset_0_2px_0_#FFC400,inset_0_0_0_1px_#FFC400]"
                  )}
                >
                  <div className="flex h-7 items-center justify-between border-b border-[#1D1F21] bg-g2 px-2.5">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-[11px] font-bold text-fg">
                        {item.code}
                      </span>
                      <span className="truncate text-[11px] text-muted">
                        {item.title || "未命名"}
                      </span>
                    </div>
                    <span className={cn("font-mono text-[10px]", statusMeta.textClass)}>
                      {statusMeta.symbol} {statusMeta.label}
                    </span>
                  </div>

                  <div className="relative aspect-[16/10] w-full overflow-hidden bg-g0">
                    {item.outputMedia?.url ? (
                      <LoadingImage
                        src={item.outputMedia.thumbUrl || item.outputMedia.url}
                        alt={`${item.code} ${item.title}`}
                        imageClassName="object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full flex-col items-center justify-center gap-1 px-3 text-center swiss-hatch">
                        <span className="font-mono text-[10px] uppercase text-subtle">
                          {item.shotSize || "DRAFT"} · {item.cameraAngle || "平视"}
                        </span>
                        <span className="line-clamp-2 text-xs text-muted">
                          {item.prompt || "尚未填写画面描述"}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col gap-1 border-t border-[#1D1F21] px-3 py-2.5">
                    <div className="line-clamp-2 text-xs text-muted">
                      {item.prompt || "（无画面提示词）"}
                    </div>
                    {item.dialogue && (
                      <div className="border-l-2 border-muted pl-2 text-xs text-fg">
                        “{item.dialogue}”
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </main>
    );
  }

  // Single-Panel Refine Mode
  if (!activeItem) {
    return (
      <main className="flex min-h-0 min-w-0 items-center justify-center border-r border-[#3B3E42] bg-g1 p-6 text-sm text-muted">
        暂无选中分镜
      </main>
    );
  }

  const isRunning = activeItem.status === "RUNNING";
  const isBatchRunning = batch.status === "RUNNING";
  const mutedSet = new Set(activeItem.mutedGlobalRefIds);
  const activeGlobalRefs = batch.globalRefs.filter((r) => !mutedSet.has(r.id));
  const canSplit = Boolean(prevItem?.outputMedia?.url && activeItem.outputMedia?.url);
  const candidates = activeItem.job?.candidates ?? [];
  const selectedCandidateIndex = activeItem.job?.selectedCandidateIndex ?? 0;

  return (
    <main className="flex min-h-0 min-w-0 flex-col border-r border-[#3B3E42] bg-g1">
      {/* L1 Header */}
      <div className="flex h-[34px] shrink-0 items-center justify-between gap-2 border-b border-[#3B3E42] bg-g2 px-3.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="grid size-[18px] shrink-0 place-items-center border border-[#3B3E42] bg-[#090A0B] font-mono text-[10px] font-bold text-fg">
            Z
          </span>
          <span className="truncate text-xs font-bold text-fg">
            {activeItem.code} · {activeItem.title || "单格精修"}
          </span>

          {/* Active reference chips */}
          <div className="hidden items-center gap-1 lg:flex">
            {activeItem.chainPrev && activeIndex > 0 && (
              <span className="border border-fg bg-[#090A0B] px-1.5 py-0.5 font-mono text-[9px] text-fg">
                CHAIN:{prevItem?.code}
              </span>
            )}
            {activeGlobalRefs.slice(0, 3).map((r) => (
              <span
                key={r.id}
                className="border border-line bg-[#090A0B] px-1.5 py-0.5 font-mono text-[9px] text-[#00B8A9]"
              >
                G:{r.roleLabel}
              </span>
            ))}
            {activeItem.panelRefs.slice(0, 3).map((r) => (
              <span
                key={r.id}
                className="border border-fg/60 bg-[#090A0B] px-1.5 py-0.5 font-mono text-[9px] text-fg"
              >
                {r.roleLabel}
              </span>
            ))}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            disabled={!canSplit}
            onClick={onToggleSplitMode}
            title={canSplit ? "滑动对比上一格与当前格" : "需当前格与上一格均已出图"}
            className={cn(
              "inline-flex h-6 items-center gap-1 border px-2 text-[11px] font-semibold transition-colors disabled:opacity-40",
              splitMode && canSplit
                ? "border-fg bg-g4 text-fg"
                : "border-line bg-g1 text-fg hover:border-muted hover:bg-g3"
            )}
          >
            <Columns2 className="size-3" />
            SPLIT
          </button>

          <button
            type="button"
            disabled={isBatchRunning || actionBusy}
            onClick={() => onRunSingleItem(activeItem.id)}
            className="inline-flex h-6 items-center gap-1 border border-line bg-g1 px-2 text-[11px] font-semibold text-fg hover:border-muted hover:bg-g3 disabled:opacity-45"
          >
            <RefreshCw className={cn("size-3", isRunning && "animate-spin")} />
            {isRunning ? "生成中…" : "重绘本格"}
          </button>

          {activeItem.outputMedia?.url && (
            <>
              <button
                type="button"
                disabled={publishing}
                onClick={() => onPublishPanel(activeItem)}
                className="inline-flex h-6 items-center gap-1 border border-line bg-g1 px-2 text-[11px] font-semibold text-fg hover:border-muted hover:bg-g3 disabled:opacity-45"
              >
                <BookmarkPlus className="size-3" />
                入库
              </button>
              <a
                href={activeItem.outputMedia.url}
                download={`${batch.title}_${activeItem.code}.png`}
                className="inline-flex h-6 items-center gap-1 border border-line bg-g1 px-2 text-[11px] font-semibold text-fg hover:border-muted hover:bg-g3"
              >
                <Download className="size-3" />
                下载
              </a>
            </>
          )}
        </div>
      </div>

      {/* Stage body */}
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
        <div
          className={cn(
            "swiss-checker relative flex min-h-[320px] flex-1 items-center justify-center border border-line p-5",
            isRunning && "border-[#FFC400]/50"
          )}
        >
          {/* Corner viewfinder brackets */}
          <span
            aria-hidden="true"
            className={cn(
              "pointer-events-none absolute top-2 left-2 size-3.5 border-t-2 border-l-2",
              isRunning ? "border-[#FFC400]" : "border-subtle"
            )}
          />
          <span
            aria-hidden="true"
            className={cn(
              "pointer-events-none absolute top-2 right-2 size-3.5 border-t-2 border-r-2",
              isRunning ? "border-[#FFC400]" : "border-subtle"
            )}
          />
          <span
            aria-hidden="true"
            className={cn(
              "pointer-events-none absolute bottom-2 left-2 size-3.5 border-b-2 border-l-2",
              isRunning ? "border-[#FFC400]" : "border-subtle"
            )}
          />
          <span
            aria-hidden="true"
            className={cn(
              "pointer-events-none absolute right-2 bottom-2 size-3.5 border-r-2 border-b-2",
              isRunning ? "border-[#FFC400]" : "border-subtle"
            )}
          />

          {splitMode && canSplit ? (
            <div className="h-full max-h-[540px] w-full max-w-[780px] border border-[#3B3E42] bg-g0">
              <BeforeAfterSlider
                beforeUrl={prevItem!.outputMedia!.url}
                afterUrl={activeItem.outputMedia!.url}
                beforeLabel={`${prevItem!.code} · 上一格`}
                afterLabel={`${activeItem.code} · 当前格`}
              />
            </div>
          ) : activeItem.outputMedia?.url ? (
            <div className="relative flex h-full max-h-[540px] w-full max-w-[660px] items-center justify-center border border-[#3B3E42] bg-g0">
              <LoadingImage
                src={activeItem.outputMedia.url}
                alt={`${activeItem.code} ${activeItem.title}`}
                imageClassName="object-contain"
              />
              {activeItem.dialogue && (
                <div className="absolute right-3 bottom-3 left-3 flex items-center justify-between gap-2 border border-fg bg-[#090A0B]/90 px-3 py-1.5 text-xs text-fg">
                  <span>{activeItem.dialogue}</span>
                  <span className="shrink-0 font-mono text-[10px] text-muted">
                    {activeItem.code} 对白
                  </span>
                </div>
              )}
            </div>
          ) : (
            <div className="flex max-w-md flex-col items-center justify-center gap-3 border border-line bg-g0/95 px-6 py-8 text-center">
              <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted">
                {activeItem.code}
                {activeItem.title ? ` · ${activeItem.title}` : ""}
                {activeItem.shotSize ? ` · ${activeItem.shotSize}` : ""}
                {activeItem.cameraAngle ? ` · ${activeItem.cameraAngle}` : ""}
              </span>
              {activeItem.errorMessage && (
                <p className="border border-danger/40 bg-danger/10 px-3 py-1.5 text-xs text-danger">
                  {activeItem.errorMessage}
                </p>
              )}
              <button
                type="button"
                disabled={isBatchRunning || actionBusy}
                onClick={() => onRunSingleItem(activeItem.id)}
                className="inline-flex h-8 items-center gap-1.5 border border-fg bg-fg px-3 text-xs font-bold text-black hover:bg-white disabled:opacity-45"
              >
                <Play className="size-3.5" />
                {isRunning ? "正在生成本格…" : "生成当前格"}
              </button>
            </div>
          )}
        </div>

        {/* Bottom Candidate & Continuity Action Bar */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border border-line bg-g0 px-3 py-2">
          <div className="flex items-center gap-2">
            <span className="font-mono text-[10px] uppercase text-subtle">
              候选结果
            </span>
            {candidates.length > 0 ? (
              <div className="flex items-center gap-1.5">
                {candidates.map((cand) => {
                  const isSelected = cand.index === selectedCandidateIndex;
                  return (
                    <button
                      key={cand.index}
                      type="button"
                      disabled={cand.status !== "SUCCEEDED" || !activeItem.jobId}
                      onClick={() =>
                        activeItem.jobId && onSelectCandidate(activeItem.jobId, cand.index)
                      }
                      className={cn(
                        "relative h-9 w-14 overflow-hidden border bg-g2 disabled:opacity-40",
                        isSelected ? "border-2 border-fg" : "border-line hover:border-muted"
                      )}
                    >
                      {cand.media?.thumbUrl || cand.media?.url ? (
                        <LoadingImage
                          src={cand.media.thumbUrl || cand.media.url}
                          alt={`候选 #${cand.index + 1}`}
                          compact
                          imageClassName="object-cover"
                        />
                      ) : (
                        <span className="font-mono text-[9px] text-danger">ERR</span>
                      )}
                      <span className="absolute right-0.5 bottom-0.5 bg-[#090A0B] px-1 font-mono text-[9px] text-fg">
                        #{cand.index + 1}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <span className="font-mono text-[11px] text-muted">
                {activeItem.status === "DONE" ? "单候选 (n=1)" : "待生成"}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {nextItem && (
              <button
                type="button"
                disabled={isBatchRunning || nextItem.chainPrev}
                onClick={() => onSetNextChainAnchor(nextItem.id)}
                className={cn(
                  "inline-flex h-7 items-center gap-1 border px-2.5 text-[11px] font-semibold",
                  nextItem.chainPrev
                    ? "border-fg bg-g4 text-fg"
                    : "border-line bg-g1 text-fg hover:border-muted hover:bg-g2"
                )}
              >
                <Anchor className="size-3" />
                {nextItem.chainPrev
                  ? `已设为 ${nextItem.code} 锚点`
                  : `设为 ${nextItem.code} 锚点`}
              </button>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
