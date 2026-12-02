"use client";

import * as React from "react";
import { motion } from "motion/react";
import { EASE_INDUSTRIAL } from "@/lib/motion";

export interface GeneratingStageProps {
  modelId: string;
  modeLabel: string;
  aspectRatio: string;
  elapsedSec: number;
  progressPercent: number;
  refCount: number;
}

const GENERATION_PHASES = [
  {
    code: "01/04 DISPATCHING",
    label: "正在建立模型连接与参数校验",
  },
  {
    code: "02/04 COMPOSITION",
    label: "正在解析参考结构与构图布局",
  },
  {
    code: "03/04 SYNTHESIS",
    label: "正在进行潜空间扩散与细节合成",
  },
  {
    code: "04/04 FINALIZING",
    label: "正在完成图像解码与高精输出",
  },
] as const;

function resolvePhaseIndex(elapsedSec: number): number {
  if (elapsedSec <= 2) return 0;
  if (elapsedSec <= 7) return 1;
  if (elapsedSec <= 16) return 2;
  return 3;
}

export function GeneratingStage({
  modelId,
  modeLabel,
  aspectRatio,
  elapsedSec,
  progressPercent,
  refCount,
}: GeneratingStageProps) {
  const phaseIndex = resolvePhaseIndex(elapsedSec);
  const phase = GENERATION_PHASES[phaseIndex];
  const clampedProgress = Math.max(0, Math.min(100, Math.round(progressPercent)));
  const formattedElapsed = String(elapsedSec).padStart(2, "0");

  return (
    <div className="relative flex h-full min-h-[320px] w-full flex-col items-center justify-center overflow-hidden px-4 py-8">
      {/* Crosshair axis lines */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-line/45"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-line/45"
      />

      {/* Full-stage vertical scanline sweep */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        <motion.div
          className="absolute inset-x-0 top-0 h-20"
          initial={{ y: "-100%" }}
          animate={{ y: ["-100%", "650%"] }}
          transition={{
            duration: 2.8,
            ease: "linear",
            repeat: Infinity,
          }}
        >
          <div className="h-full w-full bg-gradient-to-t from-accent/12 via-accent/4 to-transparent" />
          <div className="h-px w-full bg-accent/70" />
        </motion.div>
      </div>

      {/* Four-corner industrial telemetry readouts */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-3 left-3 flex items-center gap-2 font-mono text-[10px] tracking-[0.12em] text-subtle uppercase"
      >
        <motion.span
          className="inline-block size-1.5 bg-accent"
          animate={{ opacity: [1, 0.25, 1] }}
          transition={{ duration: 1.2, ease: "linear", repeat: Infinity }}
        />
        <span>RENDER // ACTIVE</span>
      </div>

      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-3 right-3 font-mono text-[10px] tracking-[0.12em] text-subtle uppercase tabular-nums"
      >
        RATIO {aspectRatio}
        {refCount > 0 ? ` · REF ${String(refCount).padStart(2, "0")}` : ""}
      </div>

      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-3 left-3 font-mono text-[10px] tracking-[0.12em] text-subtle uppercase"
      >
        MODE // {modeLabel}
      </div>

      <div
        aria-hidden="true"
        className="pointer-events-none absolute right-3 bottom-3 font-mono text-[10px] tracking-[0.12em] text-subtle uppercase tabular-nums"
      >
        T+{formattedElapsed}S
      </div>

      {/* Centered precision calibration card */}
      <motion.div
        initial={{ opacity: 0, scale: 0.985 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.24, ease: EASE_INDUSTRIAL }}
        className="relative z-10 w-full max-w-[360px] border border-line bg-g0/92 p-5 backdrop-blur-[2px]"
      >
        {/* 4 inner 8px accent corner brackets */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-1.5 left-1.5 size-2 border-t border-l border-accent"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-1.5 right-1.5 size-2 border-t border-r border-accent"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-1.5 left-1.5 size-2 border-b border-l border-accent"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute right-1.5 bottom-1.5 size-2 border-r border-b border-accent"
        />

        {/* Calibration reticle icon (56x56) */}
        <div className="relative mx-auto flex size-14 items-center justify-center border border-line bg-g1">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-1 top-1/2 h-px -translate-y-1/2 bg-line/60"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-1 left-1/2 w-px -translate-x-1/2 bg-line/60"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-0 left-0 size-1.5 border-t border-l border-accent"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-0 right-0 size-1.5 border-t border-r border-accent"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0 left-0 size-1.5 border-b border-l border-accent"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-0 bottom-0 size-1.5 border-r border-b border-accent"
          />

          <motion.div
            aria-hidden="true"
            className="flex size-7 items-center justify-center border border-accent/80"
            animate={{
              rotate: [0, 90, 90, 180, 180, 270, 270, 360],
              scale: [0.82, 1, 0.86, 1, 0.86, 1, 0.86, 0.82],
            }}
            transition={{
              duration: 4.8,
              ease: EASE_INDUSTRIAL,
              repeat: Infinity,
            }}
          />

          <motion.span
            aria-hidden="true"
            className="absolute size-2 bg-accent"
            animate={{ opacity: [1, 0.35, 1] }}
            transition={{
              duration: 1.4,
              ease: EASE_INDUSTRIAL,
              repeat: Infinity,
            }}
          />
        </div>

        {/* Phase readout & model info */}
        <div className="mt-4 text-center">
          <div className="font-mono text-[11px] font-semibold tracking-[0.08em] text-accent uppercase">
            {phase.code}
          </div>
          <p className="mt-1 text-xs font-medium text-fg">{phase.label}</p>
          <p className="mt-1 truncate font-mono text-[11px] text-muted">
            {modelId || "AI 模型"}
          </p>
        </div>

        {/* 4-segment stepped progress bar */}
        <div className="mt-4 grid grid-cols-4 gap-1.5" aria-hidden="true">
          {GENERATION_PHASES.map((item, idx) => {
            const isCompleted = idx < phaseIndex;
            const isCurrent = idx === phaseIndex;
            if (isCurrent) {
              return (
                <motion.div
                  key={item.code}
                  className="h-1 bg-accent"
                  animate={{ opacity: [1, 0.35, 1] }}
                  transition={{
                    duration: 1.1,
                    ease: EASE_INDUSTRIAL,
                    repeat: Infinity,
                  }}
                />
              );
            }
            return (
              <div
                key={item.code}
                className={isCompleted ? "h-1 bg-accent" : "h-1 bg-g4"}
              />
            );
          })}
        </div>

        {/* Continuous bottom precision progress track */}
        <div className="mt-3">
          <div className="h-1 w-full overflow-hidden bg-g3">
            <div
              className="h-full w-full origin-left bg-accent transition-transform duration-500 ease-[var(--ease-out-expo)]"
              style={{ transform: `scaleX(${clampedProgress / 100})` }}
            />
          </div>
          <div className="mt-2 flex items-center justify-between font-mono text-[10px] tracking-[0.08em] text-muted uppercase tabular-nums">
            <span>EST. {clampedProgress}%</span>
            <span>ELAPSED {elapsedSec}S</span>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
