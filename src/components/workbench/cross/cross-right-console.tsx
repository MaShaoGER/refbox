"use client";

import * as React from "react";
import { BookmarkPlus, FolderArchive, Pause, Play, RotateCcw, Square } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import type {
  AvailableAiProviderOption,
  GenerationBatchAction,
  GenerationBatchCostOptions,
  GenerationBatchDTO,
} from "@/types/api";
import { ASPECT_OPTIONS, RESOLUTION_OPTIONS } from "./constants";

export function CrossRightConsole({
  batch,
  providers,
  actionBusy,
  publishing,
  downloadingZip,
  onPatchBatch,
  onRunAction,
  onDownloadZip,
  onPublishAllDone,
}: {
  batch: GenerationBatchDTO;
  providers: AvailableAiProviderOption[];
  actionBusy: boolean;
  publishing: boolean;
  downloadingZip: boolean;
  onPatchBatch: (patch: {
    providerId?: string | null;
    modelId?: string | null;
    aspectRatio?: string | null;
    resolution?: string | null;
    concurrency?: number;
    costOptions?: Partial<GenerationBatchCostOptions>;
  }) => void;
  onRunAction: (action: GenerationBatchAction) => void;
  onDownloadZip: () => void;
  onPublishAllDone: () => void;
}) {
  const imageProviders = React.useMemo(
    () => providers.filter((p) => p.capability !== "CHAT"),
    [providers]
  );

  const selectedProvider = React.useMemo(
    () =>
      imageProviders.find((p) => p.id === batch.providerId) ??
      imageProviders.find((p) => p.isDefault) ??
      imageProviders[0] ??
      null,
    [batch.providerId, imageProviders]
  );

  const modelOptions = React.useMemo(() => {
    const base = selectedProvider?.models ?? [];
    if (batch.modelId && !base.includes(batch.modelId)) {
      return [batch.modelId, ...base];
    }
    return base;
  }, [batch.modelId, selectedProvider]);

  const effectiveModelId =
    batch.modelId ||
    selectedProvider?.defaultModel ||
    selectedProvider?.models[0] ||
    "";

  const items = batch.items ?? [];
  const isRunning = batch.status === "RUNNING";
  const doneCount = items.filter((i) => i.status === "DONE").length;
  const failedCount = items.filter((i) => i.status === "FAILED").length;
  const dirtyOrDraftCount = items.filter(
    (i) =>
      i.status === "DRAFT" ||
      i.status === "DIRTY" ||
      i.status === "PENDING" ||
      i.status === "FAILED"
  ).length;

  const targetCountRaw = batch.costOptions.onlyDirty ? dirtyOrDraftCount : items.length;
  const estimatedConsume = batch.costOptions.pilotFirst
    ? Math.min(1, targetCountRaw)
    : targetCountRaw;
  const skippedDoneCount = batch.costOptions.onlyDirty ? doneCount : 0;

  // Determine single primary CTA action & label
  let ctaAction: GenerationBatchAction = "run";
  let ctaLabel = `批量生成待生格 (${estimatedConsume}) ▸`;
  let ctaDisabled = actionBusy || imageProviders.length === 0 || items.length === 0;

  if (isRunning) {
    ctaAction = "pause";
    ctaLabel = "暂停执行";
    ctaDisabled = actionBusy;
  } else if (batch.status === "PAUSED") {
    ctaAction = "resume";
    ctaLabel = `继续执行 (${estimatedConsume}) ▸`;
    ctaDisabled = actionBusy || imageProviders.length === 0 || dirtyOrDraftCount === 0;
  } else if (batch.status === "PARTIAL_FAILED" && failedCount > 0) {
    ctaAction = "retry_failed";
    ctaLabel = `重试失败格 (${failedCount}) ▸`;
    ctaDisabled = actionBusy || imageProviders.length === 0;
  } else if (estimatedConsume === 0 && items.length > 0) {
    ctaLabel = "全部已定稿 (0 待生)";
    ctaDisabled = true;
  }

  return (
    <aside className="flex min-h-0 flex-col overflow-y-auto bg-g0">
      {/* L1 Header */}
      <div className="flex h-[34px] shrink-0 items-center justify-between gap-2 border-b border-[#3B3E42] bg-g2 px-3.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="grid size-[18px] shrink-0 place-items-center border border-[#3B3E42] bg-[#090A0B] font-mono text-[10px] font-bold text-fg">
            G
          </span>
          <span className="truncate text-xs font-bold text-fg">全局控制台</span>
        </div>
        <span className="font-mono text-[10px] uppercase text-subtle">GLOBAL</span>
      </div>

      {/* L3 Stepped Global Param Rows */}
      <div className="flex flex-col border-b border-line">
        <div className="flex items-center justify-between border-b border-[#1D1F21] bg-g1 px-3.5 py-2">
          <span className="text-xs text-muted">渠道</span>
          <Select
            value={selectedProvider?.id || ""}
            disabled={isRunning || imageProviders.length === 0}
            onValueChange={(val) => {
              const p = imageProviders.find((item) => item.id === val);
              onPatchBatch({
                providerId: val,
                modelId: p?.defaultModel || p?.models[0] || null,
              });
            }}
          >
            <SelectTrigger className="h-7 w-[144px] border-line bg-[#090A0B] px-2 font-mono text-[11px]">
              <SelectValue placeholder="暂无渠道" />
            </SelectTrigger>
            <SelectContent>
              {imageProviders.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex items-center justify-between border-b border-[#1D1F21] bg-g2 px-3.5 py-2">
          <span className="text-xs text-muted">模型</span>
          <Select
            value={effectiveModelId}
            disabled={isRunning || modelOptions.length === 0}
            onValueChange={(val) => onPatchBatch({ modelId: val })}
          >
            <SelectTrigger className="h-7 w-[144px] border-line bg-[#090A0B] px-2 font-mono text-[11px]">
              <SelectValue placeholder="默认模型" />
            </SelectTrigger>
            <SelectContent>
              {modelOptions.map((m) => (
                <SelectItem key={m} value={m}>
                  {m}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex items-center justify-between border-b border-[#1D1F21] bg-g3 px-3.5 py-2">
          <span className="text-xs text-muted">画幅</span>
          <Select
            value={batch.aspectRatio || "AUTO"}
            disabled={isRunning}
            onValueChange={(val) =>
              onPatchBatch({ aspectRatio: val === "AUTO" ? null : val })
            }
          >
            <SelectTrigger className="h-7 w-[144px] border-line bg-[#090A0B] px-2 font-mono text-[11px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="AUTO">自动</SelectItem>
              {ASPECT_OPTIONS.map((ratio) => (
                <SelectItem key={ratio} value={ratio}>
                  {ratio}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex items-center justify-between border-b border-[#1D1F21] bg-g4 px-3.5 py-2">
          <span className="text-xs text-muted">分辨率</span>
          <Select
            value={batch.resolution || "AUTO"}
            disabled={isRunning}
            onValueChange={(val) =>
              onPatchBatch({ resolution: val === "AUTO" ? null : val })
            }
          >
            <SelectTrigger className="h-7 w-[144px] border-line bg-[#090A0B] px-2 font-mono text-[11px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="AUTO">默认</SelectItem>
              {RESOLUTION_OPTIONS.map((res) => (
                <SelectItem key={res} value={res}>
                  {res}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex items-center justify-between bg-g4 px-3.5 py-2">
          <span className="text-xs text-muted">并发池</span>
          <div className="flex border border-line bg-[#090A0B]">
            {[1, 2, 3, 4].map((c) => (
              <button
                key={c}
                type="button"
                disabled={isRunning}
                onClick={() => onPatchBatch({ concurrency: c })}
                className={cn(
                  "h-6 w-7 border-r border-[#1D1F21] font-mono text-[11px] last:border-r-0",
                  batch.concurrency === c
                    ? "bg-g4 font-bold text-fg"
                    : "text-muted hover:text-fg"
                )}
              >
                {c}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* L2 10px recessed gutter */}
      <div className="h-[10px] shrink-0 border-y border-line bg-[#090A0B]" />

      {/* L2 Cost Guard */}
      <div className="flex h-[32px] shrink-0 items-center justify-between gap-2 border-b border-line bg-g1 px-3.5">
        <div className="flex items-center gap-2">
          <span className="size-1.5 shrink-0 bg-muted" />
          <span className="text-[11px] font-bold tracking-[0.02em] text-fg">
            省用量策略 COST GUARD
          </span>
        </div>
      </div>

      <div className="flex flex-col gap-2 p-3.5">
        <div className="flex flex-col gap-2 border border-line bg-[#0B0C0D] p-2.5">
          <button
            type="button"
            disabled={isRunning}
            onClick={() =>
              onPatchBatch({
                costOptions: { onlyDirty: !batch.costOptions.onlyDirty },
              })
            }
            className={cn(
              "flex items-start justify-between gap-2 text-left text-xs leading-snug",
              batch.costOptions.onlyDirty ? "text-fg" : "text-muted"
            )}
          >
            <span>仅生成未完成与已修改格</span>
            <span
              className={cn(
                "mt-0.5 grid size-3.5 shrink-0 place-items-center border font-mono text-[10px]",
                batch.costOptions.onlyDirty
                  ? "border-fg bg-g4 font-bold text-fg"
                  : "border-subtle text-transparent"
              )}
            >
              ✓
            </span>
          </button>

          <button
            type="button"
            disabled={isRunning}
            onClick={() =>
              onPatchBatch({
                costOptions: { pilotFirst: !batch.costOptions.pilotFirst },
              })
            }
            className={cn(
              "flex items-start justify-between gap-2 text-left text-xs leading-snug",
              batch.costOptions.pilotFirst ? "text-fg" : "text-muted"
            )}
          >
            <span>首格定调（Pilot First）</span>
            <span
              className={cn(
                "mt-0.5 grid size-3.5 shrink-0 place-items-center border font-mono text-[10px]",
                batch.costOptions.pilotFirst
                  ? "border-fg bg-g4 font-bold text-fg"
                  : "border-subtle text-transparent"
              )}
            >
              ✓
            </span>
          </button>

          <div className="flex flex-col gap-1.5">
            <button
              type="button"
              disabled={isRunning}
              onClick={() =>
                onPatchBatch({
                  costOptions: {
                    reuseSeed: !batch.costOptions.reuseSeed,
                    seed: batch.costOptions.seed ?? 42019,
                  },
                })
              }
              className={cn(
                "flex items-start justify-between gap-2 text-left text-xs leading-snug",
                batch.costOptions.reuseSeed ? "text-fg" : "text-muted"
              )}
            >
              <span>同话锁 Seed（稳定画风）</span>
              <span
                className={cn(
                  "mt-0.5 grid size-3.5 shrink-0 place-items-center border font-mono text-[10px]",
                  batch.costOptions.reuseSeed
                    ? "border-fg bg-g4 font-bold text-fg"
                    : "border-subtle text-transparent"
                )}
              >
                ✓
              </span>
            </button>
            {batch.costOptions.reuseSeed && (
              <input
                type="number"
                value={batch.costOptions.seed ?? 42019}
                disabled={isRunning}
                onChange={(e) => {
                  const val = parseInt(e.target.value, 10);
                  if (Number.isFinite(val) && val >= 0) {
                    onPatchBatch({ costOptions: { seed: val } });
                  }
                }}
                className="w-full border border-line bg-g0 px-2 py-1 font-mono text-[11px] text-fg outline-none focus:border-[#3B3E42]"
              />
            )}
          </div>

          <div className="flex items-center justify-between border-t border-[#1D1F21] pt-2 font-mono text-[11px]">
            <span className="text-muted">预计消耗 {estimatedConsume} 次</span>
            <span className="text-subtle">跳过 {skippedDoneCount} 格 DONE</span>
          </div>
        </div>
      </div>

      {/* Stage 3 Sticky Execution Footer */}
      <div className="sticky bottom-0 mt-auto flex flex-col gap-2 border-t-2 border-[#3B3E42] bg-g2 p-3.5">
        <button
          type="button"
          disabled={ctaDisabled}
          onClick={() => onRunAction(ctaAction)}
          className="flex h-[42px] w-full items-center justify-center gap-2 bg-[#FFC400] px-3 text-[13px] font-bold tracking-[0.01em] text-black transition-colors hover:bg-[#ffd133] disabled:cursor-not-allowed disabled:opacity-45"
        >
          {isRunning ? <Pause className="size-4" /> : <Play className="size-4" />}
          <span>{ctaLabel}</span>
        </button>

        {isRunning && (
          <button
            type="button"
            disabled={actionBusy}
            onClick={() => onRunAction("cancel")}
            className="flex h-8 w-full items-center justify-center gap-1.5 border border-line bg-g1 text-xs font-semibold text-danger hover:border-danger disabled:opacity-45"
          >
            <Square className="size-3.5" />
            取消批次
          </button>
        )}

        {!isRunning && batch.status === "PAUSED" && failedCount > 0 && (
          <button
            type="button"
            disabled={actionBusy}
            onClick={() => onRunAction("retry_failed")}
            className="flex h-8 w-full items-center justify-center gap-1.5 border border-line bg-g1 text-xs font-semibold text-fg hover:border-muted hover:bg-g3 disabled:opacity-45"
          >
            <RotateCcw className="size-3.5" />
            仅重试失败格 ({failedCount})
          </button>
        )}

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            disabled={downloadingZip || doneCount === 0}
            onClick={onDownloadZip}
            className="flex h-8 items-center justify-center gap-1 border border-line bg-g1 px-2 text-xs font-semibold text-fg hover:border-muted hover:bg-g3 disabled:opacity-45"
          >
            <FolderArchive className="size-3.5" />
            {downloadingZip ? "打包中…" : "ZIP 下载"}
          </button>
          <button
            type="button"
            disabled={publishing || doneCount === 0}
            onClick={onPublishAllDone}
            className="flex h-8 items-center justify-center gap-1 border border-line bg-g1 px-2 text-xs font-semibold text-fg hover:border-muted hover:bg-g3 disabled:opacity-45"
          >
            <BookmarkPlus className="size-3.5" />
            {publishing ? "入库中…" : "批量入库"}
          </button>
        </div>
      </div>
    </aside>
  );
}
