"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function usePersistedSize(
  storageKey: string,
  defaultValue: number,
  min: number,
  max: number
) {
  const [size, setSizeState] = React.useState(defaultValue);
  const [hydrated, setHydrated] = React.useState(false);

  React.useEffect(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw !== null) {
        const parsed = Number(raw);
        if (Number.isFinite(parsed)) {
          setSizeState(clamp(parsed, min, max));
        }
      }
    } catch {
      /* ignore localStorage errors */
    } finally {
      setHydrated(true);
    }
  }, [storageKey, min, max]);

  React.useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(storageKey, String(size));
    } catch {
      /* ignore localStorage errors */
    }
  }, [storageKey, size, hydrated]);

  const setSize = React.useCallback(
    (next: number | ((prev: number) => number)) => {
      setSizeState((prev) => {
        const value = typeof next === "function" ? next(prev) : next;
        return clamp(value, min, max);
      });
    },
    [min, max]
  );

  const adjustBy = React.useCallback(
    (delta: number) => {
      setSizeState((prev) => clamp(prev + delta, min, max));
    },
    [min, max]
  );

  const reset = React.useCallback(() => {
    setSizeState(defaultValue);
  }, [defaultValue]);

  return { size, setSize, adjustBy, reset };
}

export function usePersistedOptionalSize(
  storageKey: string,
  min: number,
  max: number
) {
  const [size, setSizeState] = React.useState<number | null>(null);
  const [hydrated, setHydrated] = React.useState(false);

  React.useEffect(() => {
    setHydrated(false);
    let next: number | null = null;
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw !== null) {
        const parsed = Number(raw);
        if (Number.isFinite(parsed)) {
          next = clamp(parsed, min, max);
        }
      }
    } catch {
      /* ignore localStorage errors */
    } finally {
      setSizeState(next);
      setHydrated(true);
    }
  }, [storageKey, min, max]);

  React.useEffect(() => {
    if (!hydrated) return;
    try {
      if (size === null) {
        window.localStorage.removeItem(storageKey);
      } else {
        window.localStorage.setItem(storageKey, String(size));
      }
    } catch {
      /* ignore localStorage errors */
    }
  }, [storageKey, size, hydrated]);

  const adjustBy = React.useCallback(
    (delta: number, fallbackCurrent: number) => {
      setSizeState((prev) => {
        const base = prev ?? fallbackCurrent;
        return clamp(base + delta, min, max);
      });
    },
    [min, max]
  );

  const reset = React.useCallback(() => {
    setSizeState(null);
    try {
      window.localStorage.removeItem(storageKey);
    } catch {
      /* ignore localStorage errors */
    }
  }, [storageKey]);

  return { size, adjustBy, reset };
}

export function usePersistedColumnWeights(
  storageKey: string,
  defaultWeights: number[],
  minWeight = 0.45
) {
  const defaultsKey = defaultWeights.join(",");
  const [weights, setWeights] = React.useState<number[]>(() => [...defaultWeights]);
  const [hydrated, setHydrated] = React.useState(false);
  const defaultsRef = React.useRef(defaultWeights);
  defaultsRef.current = defaultWeights;

  React.useEffect(() => {
    setHydrated(false);
    const defaults = defaultsRef.current;
    let next = [...defaults];
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (
          Array.isArray(parsed) &&
          parsed.length === defaults.length &&
          parsed.every((n) => typeof n === "number" && Number.isFinite(n) && n > 0)
        ) {
          next = parsed.map((n) => Math.max(minWeight, Math.round(n * 10000) / 10000));
        }
      }
    } catch {
      /* ignore localStorage errors */
    } finally {
      setWeights(next);
      setHydrated(true);
    }
  }, [storageKey, defaultsKey, minWeight]);

  React.useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(weights));
    } catch {
      /* ignore localStorage errors */
    }
  }, [storageKey, weights, hydrated]);

  const adjustDivider = React.useCallback(
    (index: number, deltaPx: number, containerWidth: number) => {
      if (containerWidth <= 0) return;
      setWeights((prev) => {
        if (index < 0 || index >= prev.length - 1) return prev;
        const total = prev.reduce((a, b) => a + b, 0);
        if (total <= 0) return prev;
        const rawDw = (deltaPx / containerWidth) * total;
        const minDw = minWeight - prev[index];
        const maxDw = prev[index + 1] - minWeight;
        if (minDw > maxDw) return prev;
        const dw = Math.max(minDw, Math.min(maxDw, rawDw));
        if (dw === 0) return prev;
        const next = [...prev];
        next[index] = Math.round((prev[index] + dw) * 10000) / 10000;
        next[index + 1] = Math.round((prev[index + 1] - dw) * 10000) / 10000;
        return next;
      });
    },
    [minWeight]
  );

  const reset = React.useCallback(() => {
    setWeights([...defaultsRef.current]);
    try {
      window.localStorage.removeItem(storageKey);
    } catch {
      /* ignore localStorage errors */
    }
  }, [storageKey]);

  const templateColumns = React.useMemo(
    () => weights.map((w) => `${w}fr`).join(" "),
    [weights]
  );

  const dividerPercents = React.useMemo(() => {
    const total = weights.reduce((a, b) => a + b, 0);
    if (total <= 0 || weights.length <= 1) return [];
    const percents: number[] = [];
    let acc = 0;
    for (let i = 0; i < weights.length - 1; i++) {
      acc += weights[i];
      percents.push((acc / total) * 100);
    }
    return percents;
  }, [weights]);

  return { weights, templateColumns, dividerPercents, adjustDivider, reset };
}

export function ResizeHandle({
  axis,
  edge,
  onDelta,
  onReset,
  label = "拖拽调节面板尺寸（双击重置）",
  decorated = false,
  className,
  style,
}: {
  axis: "x" | "y";
  edge: "right" | "left" | "bottom" | "top" | "column";
  onDelta: (delta: number) => void;
  onReset?: () => void;
  label?: string;
  decorated?: boolean;
  className?: string;
  style?: React.CSSProperties;
}) {
  const [dragging, setDragging] = React.useState(false);
  const lastPosRef = React.useRef<number | null>(null);
  const onDeltaRef = React.useRef(onDelta);
  onDeltaRef.current = onDelta;

  React.useEffect(() => {
    if (!dragging) return;
    const prevSelect = document.body.style.userSelect;
    const prevCursor = document.body.style.cursor;
    document.body.style.userSelect = "none";
    document.body.style.cursor = axis === "x" ? "col-resize" : "row-resize";
    return () => {
      document.body.style.userSelect = prevSelect;
      document.body.style.cursor = prevCursor;
    };
  }, [dragging, axis]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    lastPosRef.current = axis === "x" ? e.clientX : e.clientY;
    setDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || lastPosRef.current === null) return;
    const current = axis === "x" ? e.clientX : e.clientY;
    const delta = current - lastPosRef.current;
    if (delta !== 0) {
      lastPosRef.current = current;
      onDeltaRef.current(delta);
    }
  };

  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    setDragging(false);
    lastPosRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  };

  const edgePosClass =
    edge === "right"
      ? "inset-y-0 -right-1 w-2.5 cursor-col-resize"
      : edge === "left"
        ? "inset-y-0 -left-1 w-2.5 cursor-col-resize"
        : edge === "top"
          ? "inset-x-0 -top-1 h-2.5 cursor-row-resize"
          : edge === "column"
            ? "inset-y-0 w-2.5 -translate-x-1/2 cursor-col-resize"
            : "inset-x-0 -bottom-1 h-2.5 cursor-row-resize";

  const lineClass =
    axis === "x"
      ? "inset-y-0 left-1/2 w-px -translate-x-1/2"
      : "inset-x-0 top-1/2 h-px -translate-y-1/2";

  const cornerClass = cn(
    "pointer-events-none absolute size-2 transition-colors duration-150",
    dragging
      ? "border-accent"
      : "border-subtle/70 group-hover/resize:border-accent"
  );

  return (
    <div
      role="separator"
      aria-orientation={axis === "x" ? "vertical" : "horizontal"}
      aria-label={label}
      title={label}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onReset?.();
      }}
      style={style}
      className={cn(
        "group/resize absolute z-20 touch-none select-none",
        edgePosClass,
        className
      )}
    >
      {/* Center 1px active guide line */}
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute transition-colors duration-150",
          lineClass,
          dragging
            ? "bg-accent"
            : "bg-transparent group-hover/resize:bg-accent"
        )}
      />

      {/* Swiss industrial corner indicator brackets (only when decorated) */}
      {decorated && edge === "right" && (
        <>
          <span
            aria-hidden="true"
            className={cn(cornerClass, "top-1.5 right-2 border-t border-r")}
          />
          <span
            aria-hidden="true"
            className={cn(cornerClass, "bottom-1.5 right-2 border-b border-r")}
          />
        </>
      )}
      {decorated && edge === "left" && (
        <>
          <span
            aria-hidden="true"
            className={cn(cornerClass, "top-1.5 left-2 border-t border-l")}
          />
          <span
            aria-hidden="true"
            className={cn(cornerClass, "bottom-1.5 left-2 border-b border-l")}
          />
        </>
      )}
      {decorated && edge === "bottom" && (
        <>
          <span
            aria-hidden="true"
            className={cn(cornerClass, "bottom-2 left-1.5 border-b border-l")}
          />
          <span
            aria-hidden="true"
            className={cn(cornerClass, "bottom-2 right-1.5 border-b border-r")}
          />
        </>
      )}
    </div>
  );
}
