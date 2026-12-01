"use client";

import * as React from "react";
import { LoadingImage } from "@/components/ui/loading-image";
import { MoveHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Interactive Before/After image comparison slider supporting pointer drag,
 * touch input, and keyboard Left/Right arrow adjustment.
 */
export function BeforeAfterSlider({
  beforeUrl,
  afterUrl,
  beforeLabel = "Before · 参考/原图",
  afterLabel = "After · 生成结果",
  className,
}: {
  beforeUrl: string;
  afterUrl: string;
  beforeLabel?: string;
  afterLabel?: string;
  className?: string;
}) {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const [percent, setPercent] = React.useState(50);
  const [dragging, setDragging] = React.useState(false);

  const updateFromClientX = React.useCallback((clientX: number) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const raw = ((clientX - rect.left) / rect.width) * 100;
    setPercent(Math.max(2, Math.min(98, raw)));
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    updateFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    updateFromClientX(e.clientX);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragging) {
      setDragging(false);
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }
  };

  return (
    <div
      ref={containerRef}
      role="slider"
      tabIndex={0}
      aria-label="前后生成效果对比滑块"
      aria-valuemin={2}
      aria-valuemax={98}
      aria-valuenow={Math.round(percent)}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === "ArrowLeft") {
          e.preventDefault();
          setPercent((p) => Math.max(2, p - 4));
        } else if (e.key === "ArrowRight") {
          e.preventDefault();
          setPercent((p) => Math.min(98, p + 4));
        }
      }}
      onPointerDown={(event) => {
        if (!(event.target instanceof HTMLElement && event.target.closest("button"))) handlePointerDown(event);
      }}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      className={cn(
        "swiss-checker relative flex h-full w-full select-none items-center justify-center overflow-hidden rounded-none touch-none cursor-ew-resize outline-none focus-visible:outline-1 focus-visible:outline-accent",
        className
      )}
    >
      {/* After (full layer underneath) */}
      <LoadingImage
        src={afterUrl}
        alt={afterLabel}
        imageClassName="pointer-events-none select-none"
        errorClassName="items-end justify-end"
      />

      {/* Before (clipped overlay) */}
      <div
        className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden"
        style={{ clipPath: `inset(0 ${100 - percent}% 0 0)` }}
      >
        <LoadingImage
          src={beforeUrl}
          alt={beforeLabel}
          imageClassName="pointer-events-none select-none"
          errorClassName="items-start justify-end"
        />
      </div>

      {/* Labels */}
      <span className="pointer-events-none absolute left-3 top-3 border border-line bg-g0 px-2.5 py-1 font-mono text-[11px] uppercase text-fg">
        {beforeLabel}
      </span>
      <span className="pointer-events-none absolute right-3 top-3 border border-accent bg-g0 px-2.5 py-1 font-mono text-[11px] uppercase text-accent">
        {afterLabel}
      </span>

      {/* Divider line & handle */}
      <div
        className="pointer-events-none absolute inset-y-0 w-0.5 bg-accent"
        style={{ left: `${percent}%` }}
      >
        <div
          className={cn(
            "absolute left-1/2 top-1/2 flex size-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center border border-accent bg-g0 text-accent",
            dragging && "bg-accent text-black"
          )}
        >
          <MoveHorizontal className="size-4" />
        </div>
      </div>
    </div>
  );
}
