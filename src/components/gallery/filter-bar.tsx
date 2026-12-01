"use client";

import * as React from "react";
import { Hash, Search, SlidersHorizontal, X } from "lucide-react";
import type { PromptCategory, PromptSortOption } from "@/types/api";
import { cn } from "@/lib/utils";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { GALLERY_DENSITIES, type GalleryDensity } from "./masonry-grid";

export type VisibilityFilter = "ALL" | "PUBLIC" | "AUTH_ONLY" | "PRIVATE" | "MINE";
export type CategoryFilter = PromptCategory | "ALL";
export type SortFilter = Exclude<PromptSortOption, "oldest">;

export interface GalleryFilters {
  category: CategoryFilter;
  q: string;
  visibility: VisibilityFilter;
  sort: SortFilter;
  tags: string[];
}

export const GALLERY_PAGE_SIZE_OPTIONS = [24, 48, 72, 96] as const;

const VISIBILITY_CHIPS: Array<{ value: VisibilityFilter; label: string }> = [
  { value: "ALL", label: "全部" },
  { value: "PUBLIC", label: "公开" },
  { value: "AUTH_ONLY", label: "登录" },
  { value: "PRIVATE", label: "私有" },
  { value: "MINE", label: "我的" },
];

const CHIP_BG = ["bg-g2", "bg-g3", "bg-g4", "bg-g5", "bg-g5"] as const;

export function FilterBar({
  filters,
  onChange,
  searchInput,
  onSearchInput,
  loggedIn,
  pageSize,
  onPageSizeChange,
  density,
  onDensityChange,
  tagMatrixOpen,
  onToggleTagMatrix,
}: {
  filters: GalleryFilters;
  onChange: (patch: Partial<GalleryFilters>) => void;
  searchInput: string;
  onSearchInput: (v: string) => void;
  loggedIn: boolean;
  pageSize: number;
  onPageSizeChange: (size: number) => void;
  density: GalleryDensity;
  onDensityChange: (density: GalleryDensity) => void;
  tagMatrixOpen?: boolean;
  onToggleTagMatrix?: () => void;
}) {
  const removeTag = (target: string) => {
    const lower = target.toLowerCase();
    onChange({
      tags: filters.tags.filter((t) => t.toLowerCase() !== lower),
    });
  };

  return (
    <div className="flex flex-col">
      {/* Main 48px Swiss filter bar */}
      <div className="flex min-h-12 flex-wrap items-stretch border-b border-line bg-g1">
        <div className="relative flex min-w-[200px] flex-1 items-center border-b border-line bg-g1 px-4 sm:border-b-0 sm:border-r sm:px-6">
          <Search className="mr-3 size-4 shrink-0 text-subtle" />
          <input
            value={searchInput}
            onChange={(e) => onSearchInput(e.target.value)}
            placeholder="搜索提示词 / 标签 / 模型 …"
            aria-label="搜索参考"
            className="h-12 w-full bg-transparent font-mono text-xs text-fg placeholder:text-subtle outline-none"
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => onSearchInput("")}
              className="ml-2 inline-flex size-6 shrink-0 items-center justify-center text-muted hover:bg-g2 hover:text-fg"
              aria-label="清除搜索"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-stretch">
          {loggedIn &&
            VISIBILITY_CHIPS.map((chip, idx) => {
              const active = filters.visibility === chip.value;
              return (
                <button
                  key={chip.value}
                  type="button"
                  onClick={() => onChange({ visibility: chip.value })}
                  className={cn(
                    "flex h-12 items-center border-r border-line px-4 text-[13px] transition-colors",
                    active
                      ? "bg-accent font-semibold text-black"
                      : cn(CHIP_BG[idx % CHIP_BG.length], "text-muted hover:text-fg")
                  )}
                >
                  {chip.label}
                </button>
              );
            })}

          {onToggleTagMatrix && (
            <button
              type="button"
              onClick={onToggleTagMatrix}
              className={cn(
                "flex h-12 items-center gap-1.5 border-r border-line px-4 font-mono text-[11px] uppercase tracking-[0.08em] transition-colors",
                tagMatrixOpen || filters.tags.length > 0
                  ? "bg-accent font-semibold text-black"
                  : "bg-g2 text-muted hover:bg-g3 hover:text-fg"
              )}
            >
              <SlidersHorizontal className="size-3.5" />
              标签矩阵
              {filters.tags.length > 0 && <span>({filters.tags.length})</span>}
            </button>
          )}

          <Select
            value={String(pageSize)}
            onValueChange={(v) => onPageSizeChange(Number(v))}
          >
            <SelectTrigger
              className="h-12 w-[5.75rem] border-0 border-r border-line bg-g2 px-3 font-mono text-[11px]"
              aria-label="每页展示数量"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {GALLERY_PAGE_SIZE_OPTIONS.map((n) => (
                <SelectItem key={n} value={String(n)}>
                  {n} / 页
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={density}
            onValueChange={(v) => onDensityChange(v as GalleryDensity)}
          >
            <SelectTrigger
              className="h-12 w-[5rem] border-0 bg-g3 px-3 font-mono text-[11px]"
              aria-label="视图密度"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(Object.entries(GALLERY_DENSITIES) as Array<[GalleryDensity, string]>).map(
                ([key, label]) => (
                  <SelectItem key={key} value={key}>
                    {label}
                  </SelectItem>
                )
              )}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Active selected secondary tags readout */}
      {filters.tags.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 border-b border-line bg-g0 px-4 py-2.5 sm:px-6">
          <span className="swiss-mono mr-1">Tags:</span>
          {filters.tags.map((tagName) => (
            <button
              key={tagName}
              type="button"
              onClick={() => removeTag(tagName)}
              title={`取消标签 ${tagName}`}
              className="inline-flex h-6 items-center gap-1.5 border border-accent bg-g1 px-2 font-mono text-[11px] text-accent transition-colors hover:border-danger hover:text-danger"
            >
              <span># {tagName}</span>
              <X className="size-3" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function TagChip({
  label,
  count,
  active,
  onClick,
  className,
}: {
  label: string;
  count?: number;
  active?: boolean;
  onClick?: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "inline-flex h-7 shrink-0 items-center gap-1 border px-2.5 font-mono text-[11px] transition-colors",
        active
          ? "border-accent bg-accent font-semibold text-black"
          : "border-line bg-g1 text-muted hover:border-subtle hover:text-fg",
        className
      )}
    >
      <Hash className="size-3 opacity-60" />
      {label}
      {typeof count === "number" && !active && (
        <span className="text-[10px] tabular-nums text-subtle">{count}</span>
      )}
      {active && <X className="size-3" />}
    </button>
  );
}
