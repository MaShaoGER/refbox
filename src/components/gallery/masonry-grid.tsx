"use client";

import * as React from "react";
import type { PromptItemDTO } from "@/types/api";
import { cn } from "@/lib/utils";
import { CARD_STAGGER_LIMIT } from "@/lib/motion";
import { Skeleton } from "@/components/ui/skeleton";
import { ResizeHandle, usePersistedColumnWeights } from "@/components/ui/resizable-panel";
import { ReferenceCard } from "./reference-card";
import type { CopyLang } from "./use-copy-prompt";

export const GALLERY_DENSITIES = {
  compact: "5 列",
  standard: "4 列",
  large: "3 列",
} as const;
export type GalleryDensity = keyof typeof GALLERY_DENSITIES;

const COL_BG = ["bg-g1", "bg-g2", "bg-g3", "bg-g4", "bg-g5"] as const;

function gridColsClass(density: GalleryDensity) {
  if (density === "large") return "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3";
  if (density === "compact") return "grid-cols-2 sm:grid-cols-3 lg:grid-cols-5";
  return "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4";
}

function getColumnSpan(density: GalleryDensity) {
  if (density === "large") return 3;
  if (density === "compact") return 5;
  return 4;
}

export function MasonryGrid({
  items,
  density,
  pageOffset = 0,
  registerCardRef,
  hiddenCoverId,
  caughtId,
  onOpen,
  onCopy,
}: {
  items: PromptItemDTO[];
  density: GalleryDensity;
  pageOffset?: number;
  registerCardRef?: (id: string, el: HTMLElement | null) => void;
  hiddenCoverId?: string | null;
  caughtId?: string | null;
  onOpen: (item: PromptItemDTO) => void;
  onCopy: (item: PromptItemDTO, lang: CopyLang) => Promise<boolean>;
}) {
  const colSpan = getColumnSpan(density);
  const gridRef = React.useRef<HTMLDivElement>(null);
  const defaultWeights = React.useMemo(
    () => Array.from({ length: colSpan }, () => 1),
    [colSpan]
  );
  const cols = usePersistedColumnWeights(
    `refbox.galleryCols.${density}`,
    defaultWeights,
    0.45
  );

  return (
    <div
      ref={gridRef}
      className={cn(
        "relative grid gap-0 lg:[grid-template-columns:var(--mg-cols)]",
        gridColsClass(density)
      )}
      style={{ "--mg-cols": cols.templateColumns } as React.CSSProperties}
    >
      {cols.dividerPercents.map((pct, i) => (
        <ResizeHandle
          key={`col-${i}`}
          axis="x"
          edge="column"
          style={{ left: `${pct}%` }}
          onDelta={(d) => cols.adjustDivider(i, d, gridRef.current?.clientWidth ?? 0)}
          onReset={cols.reset}
          className="hidden lg:block"
        />
      ))}
      {items.map((item, index) => (
        <ReferenceCard
          key={item.id}
          item={item}
          index={index}
          displayNumber={pageOffset + index + 1}
          colIndex={index % colSpan}
          shouldStagger={pageOffset === 0 && index < CARD_STAGGER_LIMIT}
          registerCardRef={registerCardRef}
          isCoverHidden={hiddenCoverId === item.id}
          isCaught={caughtId === item.id}
          onOpen={onOpen}
          onCopy={onCopy}
        />
      ))}
    </div>
  );
}

export function MasonrySkeleton({
  count = 8,
  density = "standard",
}: {
  count?: number;
  density?: GalleryDensity;
}) {
  const colSpan = getColumnSpan(density);
  return (
    <div className={cn("grid gap-0", gridColsClass(density))}>
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="border-r border-b border-line">
          <Skeleton className="aspect-[3/4] w-full" />
          <div className={cn("border-t border-line px-4 py-3.5", COL_BG[i % colSpan])}>
            <Skeleton className="h-4 w-2/3" />
            <div className="mt-2.5 flex gap-1.5">
              <Skeleton className="h-5 w-12" />
              <Skeleton className="h-5 w-12" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
