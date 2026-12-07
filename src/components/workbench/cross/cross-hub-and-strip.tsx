"use client";

import * as React from "react";
import { ArrowLeft, ArrowRight, Copy, Plus, Trash2 } from "lucide-react";
import { LoadingImage } from "@/components/ui/loading-image";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import type { GenerationBatchDTO, GenerationBatchItemDTO } from "@/types/api";
import { BATCH_ITEM_STATUS_META } from "./constants";

const TILE_STEP_BG = ["bg-g1", "bg-g2", "bg-g3", "bg-g4", "bg-g5"] as const;

export function CrossHub({
  batch,
  centerView,
  onChangeCenterView,
  onTitleCommit,
  disabled,
}: {
  batch: GenerationBatchDTO;
  centerView: "single" | "storyboard" | "chat";
  onChangeCenterView: (view: "single" | "storyboard" | "chat") => void;
  onTitleCommit: (title: string) => void;
  disabled?: boolean;
}) {
  const [titleDraft, setTitleDraft] = React.useState(batch.title);

  React.useEffect(() => {
    setTitleDraft(batch.title);
  }, [batch.id, batch.title]);

  const commitTitle = () => {
    const trimmed = titleDraft.trim() || "未命名分镜故事";
    setTitleDraft(trimmed);
    if (trimmed !== batch.title) {
      onTitleCommit(trimmed);
    }
  };

  const doneCount = batch.items
    ? batch.items.filter((it) => it.status === "DONE").length
    : batch.doneItems;
  const totalCount = batch.items ? batch.items.length : batch.totalItems;

  return (
    <div className="relative flex flex-col border-r border-b border-[#3B3E42] bg-g1">
      {/* Bottom-right cross-axis golden anchor corner */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -right-px -bottom-px h-2.5 w-2.5 border-r-2 border-b-2 border-[#FFC400]"
      />

      {/* L1 region header */}
      <div className="flex h-[34px] shrink-0 items-center justify-between gap-2 border-b border-[#3B3E42] bg-g2 px-3.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="grid size-[18px] shrink-0 place-items-center border border-[#3B3E42] bg-[#090A0B] font-mono text-[10px] font-bold text-fg">
            ×
          </span>
          <span className="truncate text-xs font-bold text-fg">故事交点</span>
          <span className="font-mono text-[10px] tracking-[0.07em] uppercase text-subtle">
            HUB
          </span>
        </div>
        <span className="font-mono text-[10px] tabular-nums text-muted">
          {String(doneCount).padStart(2, "0")} / {String(totalCount).padStart(2, "0")} DONE
        </span>
      </div>

      {/* Hub body */}
      <div className="flex flex-1 flex-col justify-between gap-2 px-3.5 py-2.5">
        <input
          type="text"
          value={titleDraft}
          disabled={disabled}
          onChange={(e) => setTitleDraft(e.target.value)}
          onBlur={commitTitle}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.currentTarget.blur();
            }
          }}
          placeholder="输入故事标题…"
          aria-label="故事标题"
          className="w-full border border-line bg-[#090A0B] px-2 py-1 text-[13px] font-bold text-fg outline-none transition-colors focus:border-[#3B3E42] disabled:opacity-50"
        />

        <div className="grid grid-cols-3 border border-line">
          <button
            type="button"
            onClick={() => onChangeCenterView("single")}
            className={cn(
              "h-[27px] border-r border-[#1D1F21] text-xs transition-colors",
              centerView === "single"
                ? "bg-g4 font-semibold text-fg shadow-[inset_0_-2px_0_var(--color-fg)]"
                : "bg-g0 text-muted hover:bg-g2 hover:text-fg"
            )}
          >
            单格精修
          </button>
          <button
            type="button"
            onClick={() => onChangeCenterView("storyboard")}
            className={cn(
              "h-[27px] border-r border-[#1D1F21] text-xs transition-colors",
              centerView === "storyboard"
                ? "bg-g4 font-semibold text-fg shadow-[inset_0_-2px_0_var(--color-fg)]"
                : "bg-g0 text-muted hover:bg-g2 hover:text-fg"
            )}
          >
            故事板
          </button>
          <button
            type="button"
            onClick={() => onChangeCenterView("chat")}
            className={cn(
              "h-[27px] text-xs transition-colors",
              centerView === "chat"
                ? "bg-g4 font-semibold text-[#FFC400] shadow-[inset_0_-2px_0_#FFC400]"
                : "bg-g0 text-muted hover:bg-g2 hover:text-fg"
            )}
          >
            ✦ 对话
          </button>
        </div>

        <div className="flex items-center justify-between font-mono text-[10px] tracking-[0.04em] text-subtle">
          <span>←/→ 切分镜 · ↑/↓ 切槽位</span>
          <span>ENTER 展开</span>
        </div>
      </div>
    </div>
  );
}

export function HorizontalStoryStrip({
  batches,
  activeBatch,
  activeItemId,
  onSelectItem,
  onSelectBatch,
  onCreateBatch,
  onAddItem,
  onMoveItem,
  onDuplicateItem,
  onDeleteItem,
}: {
  batches: GenerationBatchDTO[];
  activeBatch: GenerationBatchDTO;
  activeItemId: string | null;
  onSelectItem: (itemId: string) => void;
  onSelectBatch: (batchId: string) => void;
  onCreateBatch: () => void;
  onAddItem: () => void;
  onMoveItem: (index: number, delta: -1 | 1) => void;
  onDuplicateItem: (item: GenerationBatchItemDTO) => void;
  onDeleteItem: (itemId: string) => void;
}) {
  const items = activeBatch.items ?? [];
  const isRunning = activeBatch.status === "RUNNING";

  return (
    <div className="col-span-2 flex min-w-0 flex-col border-b border-[#3B3E42] bg-g0">
      {/* L1 region bar */}
      <div className="flex h-[34px] shrink-0 items-center justify-between gap-3 border-b border-[#3B3E42] bg-g2 px-3.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="grid size-[18px] shrink-0 place-items-center border border-[#3B3E42] bg-[#090A0B] font-mono text-[10px] font-bold text-fg">
            X
          </span>
          <span className="truncate text-xs font-bold text-fg">分镜序列</span>
          <span className="hidden font-mono text-[10px] tracking-[0.07em] uppercase text-subtle sm:inline">
            STORY STRIP · {items.length} PANELS
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {batches.length > 0 && (
            <Select value={activeBatch.id} onValueChange={onSelectBatch} disabled={isRunning}>
              <SelectTrigger className="h-6 w-[160px] border-line bg-[#090A0B] px-2 font-mono text-[11px]">
                <SelectValue placeholder="切换故事批次" />
              </SelectTrigger>
              <SelectContent>
                {batches.map((b) => (
                  <SelectItem key={b.id} value={b.id}>
                    {b.title} ({b.doneItems}/{b.totalItems})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <button
            type="button"
            onClick={onCreateBatch}
            disabled={isRunning}
            className="inline-flex h-6 items-center gap-1 border border-line bg-g1 px-2 text-[11px] font-semibold text-fg transition-colors hover:border-muted hover:bg-g3 disabled:opacity-45"
          >
            <Plus className="size-3" />
            新故事
          </button>
          <button
            type="button"
            onClick={onAddItem}
            disabled={isRunning}
            className="inline-flex h-6 items-center gap-1 border border-line bg-g1 px-2 text-[11px] font-semibold text-fg transition-colors hover:border-muted hover:bg-g3 disabled:opacity-45"
          >
            <Plus className="size-3" />
            新增分镜
          </button>
        </div>
      </div>

      {/* Scrollable horizontal strip */}
      <div className="flex flex-1 items-stretch overflow-x-auto overflow-y-hidden bg-[#090A0B]">
        {items.map((item, idx) => {
          const isActive = item.id === activeItemId;
          const statusMeta = BATCH_ITEM_STATUS_META[item.status];
          const stepBg = TILE_STEP_BG[idx % TILE_STEP_BG.length];

          return (
            <div
              key={item.id}
              role="button"
              tabIndex={0}
              onClick={() => onSelectItem(item.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelectItem(item.id);
                }
              }}
              className={cn(
                "group relative flex w-[168px] min-w-[168px] cursor-pointer select-none flex-col border-r border-line transition-colors",
                stepBg,
                "hover:bg-g3",
                isActive &&
                  "bg-g2 shadow-[inset_0_2px_0_#FFC400,inset_0_0_0_1px_#FFC400]"
              )}
            >
              {/* Tile top bar */}
              <div className="flex h-[22px] shrink-0 items-center justify-between gap-1 border-b border-[#1D1F21] bg-[#090A0B]/75 px-2">
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-[10px] font-bold text-fg">
                    {item.code}
                  </span>
                  {item.chainPrev && idx > 0 && (
                    <span
                      title="承接上一格"
                      className="border border-line bg-g1 px-1 font-mono text-[8px] text-muted"
                    >
                      CHAIN
                    </span>
                  )}
                </div>
                <span
                  className={cn(
                    "inline-flex items-center gap-1 font-mono text-[9px] tracking-[0.05em]",
                    statusMeta.textClass
                  )}
                >
                  <span>{statusMeta.symbol}</span>
                  <span>{statusMeta.label}</span>
                </span>
              </div>

              {/* Thumbnail */}
              <div className="relative flex flex-1 items-center justify-center overflow-hidden bg-g0">
                {item.outputMedia?.thumbUrl || item.outputMedia?.url ? (
                  <LoadingImage
                    src={item.outputMedia.thumbUrl || item.outputMedia.url}
                    alt={`${item.code} ${item.title}`}
                    compact
                    imageClassName="object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full flex-col items-center justify-center gap-1 px-2 text-center swiss-hatch">
                    <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-subtle">
                      {item.shotSize || "PANEL"}
                    </span>
                    <span className="line-clamp-1 text-[10px] text-muted">
                      {item.prompt ? item.prompt : "待编写描述"}
                    </span>
                  </div>
                )}

                {/* Hover quick actions */}
                {!isRunning && (
                  <div
                    className="absolute top-1 right-1 z-10 hidden gap-0.5 group-hover:flex"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {idx > 0 && (
                      <button
                        type="button"
                        title="左移一格"
                        onClick={() => onMoveItem(idx, -1)}
                        className="grid size-[19px] place-items-center border border-line bg-[#090A0B]/95 text-fg hover:border-fg"
                      >
                        <ArrowLeft className="size-2.5" />
                      </button>
                    )}
                    {idx < items.length - 1 && (
                      <button
                        type="button"
                        title="右移一格"
                        onClick={() => onMoveItem(idx, 1)}
                        className="grid size-[19px] place-items-center border border-line bg-[#090A0B]/95 text-fg hover:border-fg"
                      >
                        <ArrowRight className="size-2.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      title="复制当前格"
                      onClick={() => onDuplicateItem(item)}
                      className="grid size-[19px] place-items-center border border-line bg-[#090A0B]/95 text-fg hover:border-fg"
                    >
                      <Copy className="size-2.5" />
                    </button>
                    {items.length > 1 && (
                      <button
                        type="button"
                        title="删除当前格"
                        onClick={() => onDeleteItem(item.id)}
                        className="grid size-[19px] place-items-center border border-line bg-[#090A0B]/95 text-fg hover:border-danger hover:text-danger"
                      >
                        <Trash2 className="size-2.5" />
                      </button>
                    )}
                  </div>
                )}

                {/* Running indicator line */}
                {item.status === "RUNNING" && (
                  <div className="absolute inset-x-0 bottom-0 z-10 h-[3px] bg-line">
                    <div className="h-full w-2/3 animate-pulse bg-[#FFC400]" />
                  </div>
                )}
              </div>

              {/* Tile footer */}
              <div className="flex h-[34px] shrink-0 flex-col justify-center gap-0.5 border-t border-[#1D1F21] px-2 py-0.5">
                <div className="truncate text-[11px] font-medium text-fg">
                  {item.title || item.prompt || `${item.code} 未命名分镜`}
                </div>
                <div className="flex items-center justify-between font-mono text-[9px] text-muted">
                  <span>{item.shotSize || "未定景别"}</span>
                  <span>{item.cameraAngle || "平视"}</span>
                </div>
              </div>
            </div>
          );
        })}

        {/* Trailing add tile */}
        <button
          type="button"
          onClick={onAddItem}
          disabled={isRunning}
          className="flex w-[104px] min-w-[104px] shrink-0 flex-col items-center justify-center gap-1 border-r border-line swiss-hatch text-muted transition-colors hover:bg-g2 hover:text-fg disabled:opacity-45"
        >
          <Plus className="size-4" />
          <span className="font-mono text-[10px] tracking-[0.06em] uppercase">
            新增分镜
          </span>
        </button>
      </div>
    </div>
  );
}
