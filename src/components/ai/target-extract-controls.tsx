"use client";

import * as React from "react";
import { Crosshair, Package, Sparkles, UserRound, X } from "lucide-react";
import type { TargetExtractMode, TargetPoint } from "@/types/api";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";

const MODE_OPTIONS: Array<{
  value: TargetExtractMode;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { value: "FULL", label: "整图", icon: Sparkles },
  { value: "PERSON", label: "只提取人物", icon: UserRound },
  { value: "OBJECT", label: "只提取物体", icon: Package },
];

export function TargetExtractControls({
  mode,
  onModeChange,
  targetPoint,
  onClearPoint,
  targetHint,
  onTargetHintChange,
  clarification,
  onPickCandidate,
  disabled,
}: {
  mode: TargetExtractMode;
  onModeChange: (next: TargetExtractMode) => void;
  targetPoint: TargetPoint | null;
  onClearPoint: () => void;
  targetHint: string;
  onTargetHintChange: (next: string) => void;
  clarification?: { question: string; candidates: string[] } | null;
  onPickCandidate?: (candidate: string) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-col gap-2 border border-line bg-g0 p-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="swiss-mono text-[10px]">解析目标</span>
        {mode !== "FULL" && targetPoint && (
          <button
            type="button"
            disabled={disabled}
            onClick={onClearPoint}
            className="inline-flex items-center gap-1 font-mono text-[10px] text-accent hover:underline disabled:opacity-40"
          >
            <X className="size-3" />
            清除点选 ({Math.round(targetPoint.x * 100)}%,{" "}
            {Math.round(targetPoint.y * 100)}%)
          </button>
        )}
      </div>

      <div className="grid grid-cols-3 border border-line bg-g1">
        {MODE_OPTIONS.map((opt) => {
          const Icon = opt.icon;
          const active = mode === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              disabled={disabled}
              onClick={() => onModeChange(opt.value)}
              className={cn(
                "flex h-8 items-center justify-center gap-1 border-r border-line px-1.5 text-[11px] font-medium transition-colors last:border-r-0 disabled:opacity-40",
                active
                  ? "bg-accent font-semibold text-black"
                  : "text-muted hover:bg-g2 hover:text-fg"
              )}
            >
              <Icon className="size-3 shrink-0" />
              <span className="truncate">{opt.label}</span>
            </button>
          );
        })}
      </div>

      {mode !== "FULL" && (
        <>
          <Input
            value={targetHint}
            disabled={disabled}
            onChange={(e) => onTargetHintChange(e.target.value)}
            placeholder={
              mode === "PERSON"
                ? "文字指定目标，如：左侧穿灰衣的人（或直接点击图片点选）"
                : "文字指定目标，如：桌上的银色台灯（或直接点击图片点选）"
            }
            className="h-8 bg-g1 font-mono text-[11px]"
          />
          <div className="flex items-center gap-1.5 font-mono text-[10px] text-muted">
            <Crosshair className="size-3 shrink-0 text-accent" />
            <span>
              {targetPoint
                ? "已锁定图片选点，将仅解析该目标主体特征"
                : "点击上方预览图任意位置可点选目标"}
            </span>
          </div>
        </>
      )}

      {clarification && (
        <div className="border border-accent bg-g1 p-2.5 text-xs">
          <p className="font-medium text-accent">{clarification.question}</p>
          {clarification.candidates.length > 0 && onPickCandidate && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {clarification.candidates.map((cand) => (
                <button
                  key={cand}
                  type="button"
                  disabled={disabled}
                  onClick={() => onPickCandidate(cand)}
                  className="border border-accent/70 bg-g0 px-2 py-1 font-mono text-[11px] text-fg transition-colors hover:bg-accent hover:text-black disabled:opacity-40"
                >
                  {cand}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function TargetPointOverlay({
  active,
  point,
  onSelectPoint,
  disabled,
}: {
  active: boolean;
  point: TargetPoint | null;
  onSelectPoint: (pt: TargetPoint) => void;
  disabled?: boolean;
}) {
  if (!active) return null;

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (disabled) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    onSelectPoint({ x, y });
  };

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label="在预览图上点击标注目标位置"
      onClick={handleClick}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          e.stopPropagation();
          onSelectPoint({ x: 0.5, y: 0.5 });
        }
      }}
      className="absolute inset-0 z-10 cursor-crosshair bg-black/10 outline-none focus-visible:outline-1 focus-visible:outline-accent"
    >
      <span className="pointer-events-none absolute top-2 left-2 border border-accent bg-g0/90 px-2 py-0.5 font-mono text-[10px] text-accent">
        点击画面点选目标
      </span>
      {point && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
          style={{
            left: `${point.x * 100}%`,
            top: `${point.y * 100}%`,
          }}
        >
          <span className="flex size-6 items-center justify-center border border-accent bg-g0/80 text-accent">
            <Crosshair className="size-3.5" />
          </span>
        </span>
      )}
    </div>
  );
}
