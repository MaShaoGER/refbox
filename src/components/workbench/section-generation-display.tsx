"use client";

import { memo, useState, type CSSProperties } from "react";

export type GenerationPhase = "idle" | "submitting" | "queued" | "running" | "succeeded" | "failed";
export const SECTION_INTRO_MS = 600;

const QUEUE_POINTS = [22, 24, 26];
const RUNNING_POINTS = [21, 22, 23, 24, 25, 26, 27];
const SUCCESS_POINTS = [19, 25, 29, 31, 37];
const FAILURE_POINTS = [10, 17, 24, 38];
const POINTS = Array.from({ length: 49 }, (_, index) => index);
const PIXEL_NUMBER = [
  "01110 11110",
  "10001 00001",
  "10001 00001",
  "10001 01110",
  "10001 10000",
  "10001 10000",
  "01110 11111",
].flatMap((row, y) => Array.from(row).flatMap((point, x) => point === "1"
  ? [<span key={`${y}-${x}`} className="section-generation-dot" style={{ gridRow: y + 1, gridColumn: x + 1 }} />]
  : []));

export const SectionGenerationDisplay = memo(function SectionGenerationDisplay({
  phase,
  startedAt,
}: {
  phase: GenerationPhase;
  startedAt: number | null;
}) {
  const [finishedIntro, setFinishedIntro] = useState<number | null>(null);
  const signal = phase === "submitting" ? "queued" : phase;
  const movingPoints = signal === "queued" ? QUEUE_POINTS : signal === "running" ? RUNNING_POINTS : [];
  const litPoints = signal === "succeeded" ? SUCCESS_POINTS : signal === "failed" ? FAILURE_POINTS : [];
  const showingIntro = phase !== "idle" && startedAt !== finishedIntro;

  return (
    <div
      className="section-generation-display"
      data-phase={signal}
      data-intro={showingIntro || undefined}
      style={{ "--section-intro-duration": `${SECTION_INTRO_MS}ms` } as CSSProperties}
    >
      <span className="section-generation-number section-index-number">02</span>
      <div
        key={startedAt}
        className="section-generation-pixel-number"
        aria-hidden="true"
        onAnimationEnd={() => setFinishedIntro(startedAt)}
      >
        {PIXEL_NUMBER}
      </div>
      <div className="section-generation-matrix" aria-hidden="true">
        {POINTS.map((point) => {
          const index = movingPoints.indexOf(point);
          return (
            <span
              key={point}
              className="section-generation-dot"
              data-lit={litPoints.includes(point) || undefined}
              data-moving={index >= 0 || undefined}
              style={index >= 0 ? { "--dot-index": index } as CSSProperties : undefined}
            />
          );
        })}
      </div>
    </div>
  );
});
