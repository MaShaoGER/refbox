"use client";

import * as React from "react";
import { Flame, Hash, Search, SlidersHorizontal, Star, Clock, X } from "lucide-react";
import type { PromptCategory, PromptSortOption, TagDTO } from "@/types/api";
import { PROMPT_CATEGORIES } from "@/types/api";
import { cn } from "@/lib/utils";
import { CATEGORY_META } from "@/components/labels";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export type VisibilityFilter = "ALL" | "PUBLIC" | "AUTH_ONLY" | "PRIVATE" | "MINE";
export type CategoryFilter = PromptCategory | "ALL";
export type SortFilter = Exclude<PromptSortOption, "oldest">;

export interface GalleryFilters {
  category: CategoryFilter;
  q: string;
  visibility: VisibilityFilter;
  sort: SortFilter;
  tag: string;
}

const SORTS: { value: SortFilter; label: string; icon: React.ElementType }[] = [
  { value: "latest", label: "最新", icon: Clock },
  { value: "popular", label: "最多复制", icon: Flame },
  { value: "featured", label: "精选", icon: Star },
];

export function FilterBar({
  filters,
  onChange,
  searchInput,
  onSearchInput,
  counts,
  tags,
  loggedIn,
}: {
  filters: GalleryFilters;
  onChange: (patch: Partial<GalleryFilters>) => void;
  searchInput: string;
  onSearchInput: (v: string) => void;
  counts: Record<CategoryFilter, number> | null;
  tags: TagDTO[];
  loggedIn: boolean;
}) {
  const categories: { value: CategoryFilter; zh: string; en?: string }[] = [
    { value: "ALL", zh: "全部" },
    ...PROMPT_CATEGORIES.map((c) => ({ value: c, zh: CATEGORY_META[c].zh, en: CATEGORY_META[c].en })),
  ];

  return (
    <div className="flex flex-col gap-3">
      {/* Category pills */}
      <div className="no-scrollbar -mx-4 flex items-center gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        {categories.map((c) => {
          const active = filters.category === c.value;
          const count = counts?.[c.value];
          return (
            <button
              key={c.value}
              type="button"
              onClick={() => onChange({ category: c.value })}
              className={cn(
                "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[13px] transition-all duration-200 hover:-translate-y-px active:scale-[0.96]",
                active
                  ? "border-ivory bg-ivory font-medium text-canvas shadow-[0_6px_20px_-10px_rgba(245,240,230,0.6)]"
                  : "border-white/[0.08] bg-white/[0.02] text-ivory/75 hover:border-white/[0.16] hover:text-ivory"
              )}
            >
              {c.value !== "ALL" && (
                <span
                  className={cn("size-1.5 rounded-full", CATEGORY_META[c.value as PromptCategory].dot)}
                />
              )}
              <span>{c.zh}</span>
              {c.en && <span className={cn(active ? "text-canvas/55" : "text-subtle")}>{c.en}</span>}
              <span
                className={cn(
                  "ml-0.5 min-w-5 rounded-full px-1.5 text-[11px] tabular-nums leading-5",
                  active ? "bg-canvas/10 text-canvas/70" : "bg-white/[0.05] text-muted"
                )}
              >
                {count ?? "·"}
              </span>
            </button>
          );
        })}
      </div>

      {/* Search + selectors */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-subtle" />
          <Input
            value={searchInput}
            onChange={(e) => onSearchInput(e.target.value)}
            placeholder="搜索标题、提示词、标签、模型…"
            className="h-10 rounded-xl pl-9 pr-9"
            aria-label="搜索参考"
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => onSearchInput("")}
              className="absolute right-2 top-1/2 inline-flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-muted hover:bg-white/[0.06] hover:text-ivory"
              aria-label="清除搜索"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          {loggedIn && (
            <Select
              value={filters.visibility}
              onValueChange={(v) => onChange({ visibility: v as VisibilityFilter })}
            >
              <SelectTrigger className="h-10 w-[8.5rem] rounded-xl" aria-label="可见性">
                <SlidersHorizontal className="size-3.5 text-muted" />
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">全部可见</SelectItem>
                <SelectItem value="PUBLIC">公开</SelectItem>
                <SelectItem value="AUTH_ONLY">仅登录</SelectItem>
                <SelectItem value="PRIVATE">私有</SelectItem>
                <SelectSeparator />
                <SelectItem value="MINE">仅看我的</SelectItem>
              </SelectContent>
            </Select>
          )}

          <div className="inline-flex h-10 items-center gap-0.5 rounded-xl border border-white/[0.08] bg-white/[0.02] p-1">
            {SORTS.map((s) => {
              const active = filters.sort === s.value;
              return (
                <button
                  key={s.value}
                  type="button"
                  onClick={() => onChange({ sort: s.value })}
                  className={cn(
                    "inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] transition-all duration-150 active:scale-[0.96]",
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
        </div>
      </div>

      {/* Trending tags */}
      {(tags.length > 0 || filters.tag) && (
        <div className="no-scrollbar -mx-4 flex items-center gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0">
          <span className="mr-1 inline-flex shrink-0 items-center gap-1 text-[11px] tracking-[0.18em] text-subtle uppercase">
            <Flame className="size-3.5" />
            Trending
          </span>
          {filters.tag && !tags.some((t) => t.name === filters.tag || t.slug === filters.tag) && (
            <TagChip label={filters.tag} active onClick={() => onChange({ tag: "" })} />
          )}
          {tags.slice(0, 14).map((t) => {
            const active = filters.tag === t.name || filters.tag === t.slug;
            return (
              <TagChip
                key={t.id}
                label={t.name}
                count={t.promptCount}
                active={active}
                onClick={() => onChange({ tag: active ? "" : t.name })}
              />
            );
          })}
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
