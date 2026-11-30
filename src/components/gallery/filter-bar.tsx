"use client";

import * as React from "react";
import { Clock, Flame, Hash, Search, SlidersHorizontal, Star, X } from "lucide-react";
import type { PromptCategory, PromptSortOption } from "@/types/api";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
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

const SORTS: { value: SortFilter; label: string; icon: React.ElementType }[] = [
  { value: "latest", label: "最新", icon: Clock },
  { value: "popular", label: "最多复制", icon: Flame },
  { value: "featured", label: "精选", icon: Star },
];

export const GALLERY_PAGE_SIZE_OPTIONS = [24, 48, 72, 96] as const;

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
}) {
  const removeTag = (target: string) => {
    const lower = target.toLowerCase();
    onChange({
      tags: filters.tags.filter((t) => t.toLowerCase() !== lower),
    });
  };

  return (
    <div className="flex flex-col gap-2.5">
      {/* Search + selectors */}
      <div className="flex flex-col gap-2 xl:flex-row xl:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-subtle" />
          <Input
            value={searchInput}
            onChange={(e) => onSearchInput(e.target.value)}
            placeholder="搜索标题、提示词、标签、模型…"
            className="h-10 rounded-none pl-9 pr-9"
            aria-label="搜索参考"
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => onSearchInput("")}
              className="absolute top-1/2 right-2 inline-flex size-6 -translate-y-1/2 items-center justify-center rounded-none text-muted hover:bg-white/[0.06] hover:text-ivory"
              aria-label="清除搜索"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {loggedIn && (
            <Select
              value={filters.visibility}
              onValueChange={(v) => onChange({ visibility: v as VisibilityFilter })}
            >
              <SelectTrigger className="h-10 w-[8.5rem] rounded-none" aria-label="可见性">
                <SlidersHorizontal className="size-3.5 text-muted" />
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="rounded-none">
                <SelectItem value="ALL">全部可见</SelectItem>
                <SelectItem value="PUBLIC">公开</SelectItem>
                <SelectItem value="AUTH_ONLY">仅登录</SelectItem>
                <SelectItem value="PRIVATE">私有</SelectItem>
                <SelectSeparator />
                <SelectItem value="MINE">仅看我的</SelectItem>
              </SelectContent>
            </Select>
          )}

          <div className="inline-flex h-10 items-center gap-0.5 rounded-none border border-white/[0.08] bg-white/[0.02] p-1">
            {SORTS.map((s) => {
              const active = filters.sort === s.value;
              return (
                <button
                  key={s.value}
                  type="button"
                  onClick={() => onChange({ sort: s.value })}
                  className={cn(
                    "inline-flex h-8 items-center gap-1.5 rounded-none px-2.5 text-[12.5px] transition-all duration-150 active:scale-[0.96]",
                    active ? "bg-white/[0.09] text-ivory" : "text-muted hover:text-ivory"
                  )}
                >
                  <s.icon className={cn("size-3.5", active && s.value === "featured" && "text-amber")} />
                  <span className="hidden sm:inline">{s.label}</span>
                  <span className="sm:hidden">{s.label.slice(0, 2)}</span>
                </button>
              );
            })}
          </div>

          <Select
            value={String(pageSize)}
            onValueChange={(v) => onPageSizeChange(Number(v))}
          >
            <SelectTrigger className="h-10 w-[6.5rem] rounded-none" aria-label="每页展示数量">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="rounded-none">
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
            <SelectTrigger className="h-10 w-[5.5rem] rounded-none" aria-label="视图密度">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="rounded-none">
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
        <div className="flex flex-wrap items-center gap-1.5">
          {filters.tags.map((tagName) => (
            <button
              key={tagName}
              type="button"
              onClick={() => removeTag(tagName)}
              title={`取消标签 ${tagName}`}
              className="inline-flex h-7 items-center gap-1.5 rounded-none border border-[#38bdf8]/70 bg-[#38bdf8]/[0.14] px-2.5 font-mono text-xs text-[#38bdf8] transition-colors hover:border-[#fb7185] hover:bg-[#fb7185]/[0.14] hover:text-[#fb7185]"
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
        "inline-flex h-7 shrink-0 items-center gap-1 rounded-full border px-2.5 text-xs transition-all duration-150 hover:-translate-y-px active:scale-[0.96]",
        active
          ? "border-amber/40 bg-amber/15 text-amber"
          : "border-white/[0.07] bg-white/[0.02] text-ivory/70 hover:border-white/[0.15] hover:text-ivory",
        className
      )}
    >
      <Hash className="size-3 opacity-60" />
      {label}
      {typeof count === "number" && !active && (
        <span className="text-[10.5px] tabular-nums text-subtle">{count}</span>
      )}
      {active && <X className="size-3" />}
    </button>
  );
}
