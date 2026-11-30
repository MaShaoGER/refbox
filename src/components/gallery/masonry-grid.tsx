"use client";

import * as React from "react";
import type { PromptItemDTO } from "@/types/api";
import { Skeleton } from "@/components/ui/skeleton";
import { itemRatio, ReferenceCard } from "./reference-card";
import type { CopyLang } from "./use-copy-prompt";

export const GALLERY_DENSITIES = {
  compact: "紧凑",
  standard: "标准",
  large: "大图",
} as const;
export type GalleryDensity = keyof typeof GALLERY_DENSITIES;

function getColumnCount(width: number, density: GalleryDensity) {
  const columns = width >= 1280 ? 5 : width >= 920 ? 4 : width >= 620 ? 3 : 2;
  if (density === "large") return columns - 1;
  if (density === "compact" && width >= 350) return columns + 1;
  return columns;
}

function useColumnCount(density: GalleryDensity) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [cols, setCols] = React.useState(() => getColumnCount(1024, density));
  React.useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const update = (width: number) => setCols(getColumnCount(width, density));
    update(node.clientWidth);
    const observer = new ResizeObserver(([entry]) => update(entry.contentRect.width));
    observer.observe(node);
    return () => observer.disconnect();
  }, [density]);
  return { ref, cols };
}

/**
 * Posewear-style masonry: items are placed left-to-right into the currently
 * shortest column (by aspect ratio), keeping visual order stable as pages load.
 */
export function MasonryGrid({
  items,
  density,
  onOpen,
  onCopy,
}: {
  items: PromptItemDTO[];
  density: GalleryDensity;
  onOpen: (item: PromptItemDTO) => void;
  onCopy: (item: PromptItemDTO, lang: CopyLang) => Promise<boolean>;
}) {
  const { ref, cols } = useColumnCount(density);

  const columns = React.useMemo(() => {
    const buckets: Array<Array<{ item: PromptItemDTO; index: number }>> = Array.from(
      { length: cols },
      () => []
    );
    const heights = new Array<number>(cols).fill(0);
    items.forEach((item, index) => {
      const ratio = Math.min(Math.max(itemRatio(item), 0.45), 2.2);
      let target = 0;
      for (let i = 1; i < cols; i++) if (heights[i] < heights[target] - 0.01) target = i;
      buckets[target].push({ item, index });
      heights[target] += 1 / ratio + 0.12; // + caption
    });
    return buckets;
  }, [items, cols]);

  return (
    <div ref={ref} className="flex items-start gap-3 sm:gap-4">
      {columns.map((col, i) => (
        <div key={i} className="flex min-w-0 flex-1 flex-col gap-4 sm:gap-5">
          {col.map(({ item, index }) => (
            <ReferenceCard key={item.id} item={item} index={index} onOpen={onOpen} onCopy={onCopy} />
          ))}
        </div>
      ))}
    </div>
  );
}

const SKELETON_RATIOS = [0.75, 1, 0.66, 1.33, 0.8, 0.7, 1.1, 0.9, 0.75, 1.25];

export function MasonrySkeleton({ count = 10, density = "standard" }: { count?: number; density?: GalleryDensity }) {
  const { ref, cols } = useColumnCount(density);
  const columns: number[][] = Array.from({ length: cols }, () => []);
  for (let i = 0; i < count; i++) columns[i % cols].push(SKELETON_RATIOS[i % SKELETON_RATIOS.length]);
  return (
    <div ref={ref} className="flex items-start gap-3 sm:gap-4">
      {columns.map((col, i) => (
        <div key={i} className="flex min-w-0 flex-1 flex-col gap-4 sm:gap-5">
          {col.map((r, j) => (
            <div key={j}>
              <Skeleton className="w-full rounded-xl" style={{ aspectRatio: String(r) }} />
              <Skeleton className="mt-2.5 h-3 w-2/3" />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
