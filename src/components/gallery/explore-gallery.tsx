"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight, Lock, Plus, RotateCcw, Sparkles } from "lucide-react";
import { useReducedMotion } from "motion/react";
import { toast } from "sonner";
import type {
  PromptItemDTO,
  PromptsListResponse,
  QuickTagConfigMap,
  TagDTO,
  TagsListResponse,
} from "@/types/api";
import { api, errorMessage } from "@/hooks/api";
import {
  fetchQuickTagsConfig,
  getDefaultQuickTagsConfig,
  QUICK_TAGS_CONFIG_EVENT,
} from "@/lib/quick-tags-client";
import { cn } from "@/lib/utils";
import { useAuth, FullScreenLoader } from "@/components/auth-provider";
import { useNsfw } from "@/components/nsfw-provider";
import { filterNsfwTags, filterQuickTagsForNsfw, isNsfwTagName } from "@/lib/nsfw";
import { useCategoryCatalog } from "@/components/category-catalog";
import { LoginRequiredGate, SectionHero } from "@/components/studio";
import { useSectionDotFeedback } from "@/components/section-dot-field";
import { Button } from "@/components/ui/button";
import { ResizeHandle, usePersistedOptionalSize, usePersistedSize } from "@/components/ui/resizable-panel";
import {
  FilterBar,
  GALLERY_PAGE_SIZE_OPTIONS,
  type CategoryFilter,
  type GalleryFilters,
  type SortFilter,
} from "./filter-bar";
import { TagMatrixPanel } from "./tag-matrix-panel";
import {
  GALLERY_DENSITIES,
  MasonryGrid,
  MasonrySkeleton,
  type GalleryDensity,
} from "./masonry-grid";
import { ReferenceDetailModal } from "./reference-detail-modal";
import { useCopyPrompt } from "./use-copy-prompt";
import {
  openCreateReference,
  PROMPT_SAVED_EVENT,
  type PromptSavedDetail,
} from "./events";

const DEFAULT_PAGE_SIZE = 24;
const PAGE_SIZE_STORAGE_KEY = "refbox.galleryPageSize";
const DENSITY_STORAGE_KEY = "refbox.galleryDensity";
const MAX_QUICK_SIDEBAR_TAGS = 8;

const STEP_BG = ["bg-g1", "bg-g2", "bg-g3", "bg-g4", "bg-g5"] as const;

const SORT_OPTIONS: Array<{ value: SortFilter; label: string; indicator: string }> = [
  { value: "latest", label: "最新", indicator: "↓" },
  { value: "popular", label: "最常用", indicator: "TOP" },
  { value: "featured", label: "精选", indicator: "★" },
];

export function ExploreGallery() {
  const { user, site, initialized, loading: authLoading } = useAuth();
  const { showNsfw } = useNsfw();
  const { categories, meta } = useCategoryCatalog();
  const router = useRouter();
  const searchParams = useSearchParams();

  const [filters, setFilters] = React.useState<GalleryFilters>(() => ({
    category: "ALL",
    q: "",
    visibility: searchParams.get("mine") === "1" ? "MINE" : "ALL",
    sort: "latest",
    tags: [],
  }));
  const [searchInput, setSearchInput] = React.useState("");
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState<number>(DEFAULT_PAGE_SIZE);
  const [density, setDensity] = React.useState<GalleryDensity>("standard");
  const [tagMatrixOpen, setTagMatrixOpen] = React.useState(false);
  const sidebarWidth = usePersistedSize("refbox.exploreSidebarW", 240, 180, 380);
  const quickTagsHeight = usePersistedOptionalSize("refbox.exploreQuickTagsH", 160, 640);
  const quickTagsBoxRef = React.useRef<HTMLDivElement | null>(null);
  const [quickTagsConfig, setQuickTagsConfig] = React.useState<QuickTagConfigMap>(() =>
    getDefaultQuickTagsConfig()
  );

  React.useEffect(() => {
    try {
      const saved = Number(window.localStorage.getItem(PAGE_SIZE_STORAGE_KEY));
      if ((GALLERY_PAGE_SIZE_OPTIONS as readonly number[]).includes(saved)) {
        setPageSize(saved);
      }
      const savedDensity = window.localStorage.getItem(DENSITY_STORAGE_KEY) as GalleryDensity | null;
      if (savedDensity && Object.hasOwn(GALLERY_DENSITIES, savedDensity)) {
        setDensity(savedDensity);
      }
    } catch {
      /* ignore localStorage errors */
    }
  }, []);

  React.useEffect(() => {
    let active = true;
    fetchQuickTagsConfig().then((cfg) => {
      if (active) setQuickTagsConfig(cfg);
    });

    const onUpdated = (e: Event) => {
      const detail = (e as CustomEvent<QuickTagConfigMap>).detail;
      if (detail) setQuickTagsConfig(detail);
    };
    window.addEventListener(QUICK_TAGS_CONFIG_EVENT, onUpdated);
    return () => {
      active = false;
      window.removeEventListener(QUICK_TAGS_CONFIG_EVENT, onUpdated);
    };
  }, []);

  const handlePageSizeChange = React.useCallback((next: number) => {
    if (!(GALLERY_PAGE_SIZE_OPTIONS as readonly number[]).includes(next)) return;
    setPageSize(next);
    setPage(1);
    try {
      window.localStorage.setItem(PAGE_SIZE_STORAGE_KEY, String(next));
    } catch {
      /* ignore */
    }
  }, []);

  const handleDensityChange = React.useCallback((next: GalleryDensity) => {
    if (!Object.hasOwn(GALLERY_DENSITIES, next)) return;
    setDensity(next);
    try {
      window.localStorage.setItem(DENSITY_STORAGE_KEY, next);
    } catch {
      /* ignore */
    }
  }, []);

  const [result, setResult] = React.useState<{ scope: string; data: PromptsListResponse } | null>(null);
  const data = result?.data ?? null;
  const [tags, setTags] = React.useState<TagDTO[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [dotFeedback, signalDots] = useSectionDotFeedback();
  const loadedFilters = React.useRef<string | null>(null);
  const [detailState, setDetailState] = React.useState<{
    item: PromptItemDTO;
    sourceRect: DOMRect | null;
  } | null>(null);
  const [overlayActive, setOverlayActive] = React.useState(false);
  const [hiddenCoverId, setHiddenCoverId] = React.useState<string | null>(null);
  const [caughtId, setCaughtId] = React.useState<string | null>(null);
  const galleryRef = React.useRef<HTMLDivElement>(null);
  const cardElsRef = React.useRef<Map<string, HTMLElement>>(new Map());
  const catchTimerRef = React.useRef<number | null>(null);
  const prefersReduced = useReducedMotion();
  const [reloadKey, setReloadKey] = React.useState(0);
  const countScope = JSON.stringify([user?.id, showNsfw, filters.category, filters.q, filters.visibility, filters.tags, reloadKey]);
  const filterKey = JSON.stringify([filters, showNsfw]);
  const matchingTagCounts = result?.scope === countScope ? data?.tagCounts ?? null : null;

  const registerCardRef = React.useCallback((id: string, el: HTMLElement | null) => {
    if (el) cardElsRef.current.set(id, el);
    else cardElsRef.current.delete(id);
  }, []);

  const getCardRect = React.useCallback((id: string, atRest = false): DOMRect | null => {
    const rect = cardElsRef.current.get(id)?.getBoundingClientRect();
    const gallery = galleryRef.current;
    if (!rect || !atRest || !gallery) return rect ?? null;

    // The gallery scales around its center while the detail is open.
    const scale = Number.parseFloat(getComputedStyle(gallery).scale);
    if (!scale || scale === 1) return rect;
    const bounds = gallery.getBoundingClientRect();
    const centerX = bounds.left + bounds.width / 2;
    const centerY = bounds.top + bounds.height / 2;
    return new DOMRect(
      centerX + (rect.left - centerX) / scale,
      centerY + (rect.top - centerY) / scale,
      rect.width / scale,
      rect.height / scale
    );
  }, []);

  const handleOpenDetail = React.useCallback(
    (item: PromptItemDTO) => {
      const sourceRect = getCardRect(item.id);
      setDetailState((current) => current ?? { item, sourceRect });
    },
    [getCardRect]
  );

  const handleSelectDetail = React.useCallback((item: PromptItemDTO) => {
    setDetailState((current) => current && { ...current, item });
  }, []);

  const handleCloseDetail = React.useCallback((open: boolean) => {
    if (!open) setDetailState(null);
  }, []);

  const restoreDetailFocus = React.useCallback((id: string) => {
    const card = cardElsRef.current.get(id)?.closest<HTMLElement>("[data-card-id]");
    (card ?? galleryRef.current)?.focus({ preventScroll: true });
  }, []);

  const handleCardLanded = React.useCallback((id: string) => {
    if (catchTimerRef.current !== null) {
      window.clearTimeout(catchTimerRef.current);
    }
    setCaughtId(id);
    catchTimerRef.current = window.setTimeout(() => {
      setCaughtId((cur) => (cur === id ? null : cur));
      catchTimerRef.current = null;
    }, 320);
  }, []);

  React.useEffect(() => {
    return () => {
      if (catchTimerRef.current !== null) {
        window.clearTimeout(catchTimerRef.current);
      }
    };
  }, []);

  React.useEffect(() => {
    if (showNsfw) return;
    setFilters((prev) => {
      const nextTags = prev.tags.filter((t) => !isNsfwTagName(t));
      return nextTags.length === prev.tags.length ? prev : { ...prev, tags: nextTags };
    });
  }, [showNsfw]);

  // Sync `?mine=1` from navbar dropdown
  React.useEffect(() => {
    const mine = searchParams.get("mine") === "1";
    if (mine && user) {
      setFilters((f) => (f.visibility === "MINE" ? f : { ...f, visibility: "MINE" }));
      setPage(1);
    }
  }, [searchParams, user]);

  // If user logs out while on MINE/PRIVATE/AUTH_ONLY, reset visibility filter
  React.useEffect(() => {
    if (!authLoading && !user && filters.visibility !== "ALL") {
      setFilters((f) => ({ ...f, visibility: "ALL" }));
    }
  }, [authLoading, user, filters.visibility]);

  // Debounce search input
  React.useEffect(() => {
    const t = window.setTimeout(() => {
      setFilters((f) => {
        if (f.q === searchInput) return f;
        setPage(1);
        return { ...f, q: searchInput };
      });
    }, 280);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  // Refresh gallery when global reference editor saves a prompt
  React.useEffect(() => {
    const onSaved = (e: Event) => {
      const detail = (e as CustomEvent<PromptSavedDetail>).detail;
      if (detail?.mode === "edit" && detail.item) {
        setDetailState((prev) =>
          prev && prev.item.id === detail.item.id
            ? { ...prev, item: detail.item }
            : prev
        );
      }
      setReloadKey((k) => k + 1);
    };
    window.addEventListener(PROMPT_SAVED_EVENT, onSaved);
    return () => window.removeEventListener(PROMPT_SAVED_EVENT, onSaved);
  }, []);

  const guestBlocked =
    !authLoading && initialized === true && !user && site?.allowGuestBrowse === false;

  // Fetch prompts
  React.useEffect(() => {
    if (authLoading || initialized === false || guestBlocked) return;
    let active = true;
    setLoading(true);

    const params = new URLSearchParams();
    if (filters.q) params.set("q", filters.q);
    if (filters.category !== "ALL") params.set("category", filters.category);
    if (filters.visibility === "MINE") params.set("mine", "1");
    else if (filters.visibility !== "ALL") params.set("visibility", filters.visibility);
    if (filters.tags.length > 0) {
      for (const tag of filters.tags) params.append("selectedTag", tag);
      params.set("includeTagCounts", "1");
    }
    if (showNsfw) params.set("includeNsfw", "1");
    params.set("sort", filters.sort);
    params.set("page", String(page));
    params.set("pageSize", String(pageSize));

    api<PromptsListResponse>(`/api/prompts?${params.toString()}`)
      .then((res) => {
        if (!active) return;
        setResult({ scope: countScope, data: res });
        if (loadedFilters.current !== null && loadedFilters.current !== filterKey) signalDots("update");
        loadedFilters.current = filterKey;
      })
      .catch((err) => {
        if (active) toast.error(errorMessage(err, "加载参考列表失败"));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [authLoading, initialized, guestBlocked, showNsfw, filters, page, pageSize, countScope, filterKey, signalDots]);

  // Fetch visible tags scoped by category, auth state, and NSFW setting
  React.useEffect(() => {
    if (authLoading || initialized === false || guestBlocked) return;
    let active = true;
    const tagParams = new URLSearchParams();
    if (filters.category !== "ALL") tagParams.set("category", filters.category);
    if (showNsfw) tagParams.set("includeNsfw", "1");
    const qs = tagParams.toString() ? `?${tagParams.toString()}` : "";
    api<TagsListResponse>(`/api/tags${qs}`)
      .then((res) => {
        if (active) setTags(res.items);
      })
      .catch(() => {
        /* non-blocking */
      });
    return () => {
      active = false;
    };
  }, [authLoading, initialized, guestBlocked, showNsfw, filters.category, user?.id, reloadKey]);

  const updateFilters = React.useCallback(
    (patch: Partial<GalleryFilters>) => {
      setFilters((prev) => ({ ...prev, ...patch }));
      setPage(1);
      if (patch.visibility && patch.visibility !== "MINE" && searchParams.get("mine")) {
        router.replace("/");
      }
    },
    [router, searchParams]
  );

  // Clicking "全部" or switching category always clears selected secondary tags
  const handleSelectCategory = React.useCallback((nextCategory: CategoryFilter) => {
    setFilters((prev) => ({ ...prev, category: nextCategory, tags: [] }));
    setPage(1);
  }, []);

  const handleToggleTag = React.useCallback((tagName: string) => {
    setFilters((prev) => {
      const lower = tagName.toLowerCase();
      const exists = prev.tags.some((t) => t.toLowerCase() === lower);
      const nextTags = exists
        ? prev.tags.filter((t) => t.toLowerCase() !== lower)
        : [...prev.tags, tagName];
      return { ...prev, tags: nextTags };
    });
    setPage(1);
  }, []);

  // Clicking "清除标签" only clears secondary tags and keeps active category
  const handleClearTags = React.useCallback(() => {
    setFilters((prev) => (prev.tags.length === 0 ? prev : { ...prev, tags: [] }));
    setPage(1);
  }, []);

  const resetAll = () => {
    setSearchInput("");
    setFilters({ category: "ALL", q: "", visibility: "ALL", sort: "latest", tags: [] });
    setPage(1);
    if (searchParams.get("mine")) router.replace("/");
  };

  const handleCopy = useCopyPrompt((id, copyCount) => {
    setResult((prev) =>
      prev
        ? { ...prev, data: { ...prev.data, items: prev.data.items.map((x) => (x.id === id ? { ...x, copyCount } : x)) } }
        : prev
    );
    setDetailState((cur) =>
      cur && cur.item.id === id
        ? { ...cur, item: { ...cur.item, copyCount } }
        : cur
    );
  });

  // Keep stale cards that miss the new selection out of view while the filtered request is pending.
  const items = React.useMemo(() => {
    const raw = data?.items ?? [];
    if (result?.scope === countScope || filters.tags.length <= 1) return raw;
    const required = filters.tags.map((t) => t.toLowerCase());
    return raw.filter((item) => {
      const itemTagSet = new Set(item.tags.flatMap((t) => [t.name.toLowerCase(), t.slug.toLowerCase()]));
      return required.every((req) => itemTagSet.has(req));
    });
  }, [data?.items, filters.tags, result?.scope, countScope]);

  const primaryCategories = React.useMemo(() => {
    const keys = categories.map(({ key }) => key);
    const counts = data?.categoryCounts;
    if (counts) {
      for (const k of Object.keys(counts)) {
        if (k !== "ALL" && !keys.includes(k) && counts[k] > 0) {
          keys.push(k);
        }
      }
    }
    if (filters.category !== "ALL" && !keys.includes(filters.category)) {
      keys.push(filters.category);
    }
    return keys.map((key) => ({ value: key, ...meta(key) }));
  }, [categories, meta, data?.categoryCounts, filters.category]);

  const visibleTags = React.useMemo(
    () => (showNsfw ? tags : filterNsfwTags(tags)),
    [tags, showNsfw]
  );

  const visibleQuickTagsConfig = React.useMemo(
    () => (showNsfw ? quickTagsConfig : filterQuickTagsForNsfw(quickTagsConfig)),
    [quickTagsConfig, showNsfw]
  );

  const sidebarTags = React.useMemo(() => {
    const selectedSet = new Set(filters.tags.map((t) => t.toLowerCase()));
    const quickList =
      visibleQuickTagsConfig[filters.category] ?? visibleQuickTagsConfig.ALL ?? [];

    const getCount = (t: TagDTO) =>
      matchingTagCounts
        ? (matchingTagCounts[t.name.toLowerCase()] ?? 0)
        : (t.promptCount ?? 0);

    const byLower = new Map<string, TagDTO>();
    for (const t of visibleTags) {
      const lower = t.name.toLowerCase();
      if (!byLower.has(lower)) byLower.set(lower, t);
    }

    const picked: Array<{ tag: TagDTO; active: boolean; pinned: boolean; count: number }> = [];
    const seen = new Set<string>();

    // 1. Always keep currently selected tags visible
    const selectedVisible: TagDTO[] = [];
    for (const t of visibleTags) {
      const lower = t.name.toLowerCase();
      if (selectedSet.has(lower) && !seen.has(lower)) {
        seen.add(lower);
        selectedVisible.push(t);
      }
    }
    for (const t of selectedVisible) {
      picked.push({
        tag: t,
        active: true,
        pinned: true,
        count: getCount(t),
      });
    }

    const limit = Math.max(MAX_QUICK_SIDEBAR_TAGS, selectedVisible.length);

    // 2. Configured quick tags (preferring tags with count > 0)
    const quickHits: TagDTO[] = [];
    for (const name of quickList) {
      const lower = name.toLowerCase();
      if (seen.has(lower)) continue;
      const hit = byLower.get(lower);
      if (hit) {
        quickHits.push(hit);
      }
    }
    const nonZeroQuick = quickHits.filter((t) => getCount(t) > 0);
    const zeroQuick = quickHits.filter((t) => getCount(t) <= 0);
    for (const t of [...nonZeroQuick, ...zeroQuick]) {
      if (picked.length >= limit) break;
      const lower = t.name.toLowerCase();
      if (seen.has(lower)) continue;
      seen.add(lower);
      picked.push({
        tag: t,
        active: false,
        pinned: true,
        count: getCount(t),
      });
    }

    // 3. Fill remaining slots up to MAX_QUICK_SIDEBAR_TAGS with top visible tags
    if (picked.length < limit) {
      const remaining = visibleTags
        .filter((t) => !seen.has(t.name.toLowerCase()))
        .sort((a, b) => {
          const diff = getCount(b) - getCount(a);
          if (diff !== 0) return diff;
          return a.name.localeCompare(b.name, "zh-CN");
        });
      for (const t of remaining) {
        if (picked.length >= limit) break;
        const lower = t.name.toLowerCase();
        seen.add(lower);
        picked.push({
          tag: t,
          active: false,
          pinned: false,
          count: getCount(t),
        });
      }
    }

    return picked;
  }, [visibleTags, filters.tags, filters.category, visibleQuickTagsConfig, matchingTagCounts]);

  const heroStats = React.useMemo(() => {
    const counts = data?.categoryCounts;
    const totalCount = counts?.ALL ?? data?.total ?? 0;
    const topCategories = primaryCategories.slice(0, 3).map((cat) => ({
      label: cat.zh,
      value: (counts?.[cat.value] ?? 0).toLocaleString("en-US"),
    }));
    return [
      { label: "条目", value: totalCount.toLocaleString("en-US") },
      ...topCategories,
    ];
  }, [data?.categoryCounts, data?.total, primaryCategories]);

  if (authLoading || initialized === null) return <FullScreenLoader label="准备画廊…" />;

  if (guestBlocked) {
    return (
      <LoginRequiredGate
        title={site?.siteName ?? "RefBox"}
        description="已开启私有模式，请登录后浏览。"
      />
    );
  }

  const totalPages = data?.totalPages ?? 1;
  const hasFilters =
    filters.category !== "ALL" ||
    Boolean(filters.q) ||
    filters.visibility !== "ALL" ||
    filters.tags.length > 0;

  return (
    <>
      <div
        ref={galleryRef}
        tabIndex={-1}
        className={cn(
          "flex w-full flex-1 flex-col origin-center bg-g0 outline-none transition-transform duration-[350ms] ease-[var(--ease-out-expo)]",
          overlayActive && !prefersReduced && "scale-[0.98]"
        )}
      >
        <SectionHero
        number="01"
        dotFeedback={dotFeedback}
        eyebrow="Reference Library"
        eyebrowZh="参考库"
        title={
          <>
            结构化参考，
            <br />
            一键复用。
          </>
        }
        stats={heroStats}
      />

      {/* Guest banner */}
      {!user && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-g1 px-6 py-2.5 text-xs">
          <div className="flex items-center gap-2.5 text-fg">
            <span className="inline-flex size-6 items-center justify-center border border-line bg-g2 text-accent">
              <Lock className="size-3.5" />
            </span>
            <span>公开参考免登录浏览 · 登录后可管理私有库</span>
          </div>
          <div className="flex items-center gap-2">
            <Button asChild variant="secondary" size="sm" className="h-8 text-xs">
              <Link href="/login">立即登录</Link>
            </Button>
            {site?.registrationMode !== "ADMIN_ONLY" && (
              <Button asChild variant="primary" size="sm" className="h-8 text-xs">
                <Link href="/register">注册账号</Link>
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Resizable left sidebar + fluid gallery */}
      <div
        className="grid flex-1 grid-cols-1 lg:grid-cols-[var(--explore-sidebar-w,240px)_1fr]"
        style={
          {
            "--explore-sidebar-w": `${sidebarWidth.size}px`,
          } as React.CSSProperties
        }
      >
        <aside className="relative border-b border-line bg-g0 py-6 lg:border-b-0 lg:border-r">
          <ResizeHandle
            axis="x"
            edge="right"
            decorated
            onDelta={sidebarWidth.adjustBy}
            onReset={sidebarWidth.reset}
            className="hidden lg:block"
          />
          <div
            ref={quickTagsBoxRef}
            className="relative"
            style={
              quickTagsHeight.size
                ? { minHeight: `${quickTagsHeight.size}px` }
                : undefined
            }
          >
            <div className="flex items-center justify-between px-6 pb-2.5">
              <span className="swiss-mono">快速推荐</span>
              {filters.tags.length > 0 ? (
                <button
                  type="button"
                  onClick={handleClearTags}
                  className="font-mono text-[10px] uppercase tracking-[0.06em] text-accent hover:underline"
                >
                  已选 {filters.tags.length} · 清除
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setTagMatrixOpen((v) => !v)}
                  title="展开完整标签矩阵"
                  className="font-mono text-[10px] tabular-nums text-subtle transition-colors hover:text-accent"
                >
                  全部 {visibleTags.length}
                </button>
              )}
            </div>
            <div className="border-t border-line">
              {sidebarTags.length === 0 ? (
                <div className="border-b border-line bg-g1 px-6 py-4 text-xs text-muted">
                  暂无推荐标签
                </div>
              ) : (
                sidebarTags.map(({ tag, active, pinned, count }, idx) => {
                  const bgClass = STEP_BG[idx % STEP_BG.length];
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      onClick={() => handleToggleTag(tag.name)}
                      className={cn(
                        "flex h-[36px] w-full items-center justify-between border-b border-line px-6 text-left text-[13px] transition-colors",
                        active
                          ? "bg-g1 font-medium text-fg shadow-[inset_0_0_0_1px_var(--accent)]"
                          : cn(bgClass, "text-muted hover:text-fg")
                      )}
                    >
                      <span className="flex items-center gap-2.5 truncate">
                        <span
                          className={cn(
                            "inline-block size-2 shrink-0",
                            active
                              ? "bg-accent"
                              : pinned
                                ? "bg-subtle"
                                : "border border-line bg-transparent"
                          )}
                        />
                        <span className="truncate">{tag.name}</span>
                      </span>
                      <span className="font-mono text-[11px] tabular-nums text-muted">
                        {count}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
            <ResizeHandle
              axis="y"
              edge="bottom"
              onDelta={(d) =>
                quickTagsHeight.adjustBy(
                  d,
                  quickTagsBoxRef.current?.getBoundingClientRect().height ?? 320
                )
              }
              onReset={quickTagsHeight.reset}
              className="hidden lg:block"
            />
          </div>

          <div className="swiss-mono px-6 pt-7 pb-2.5">Sort</div>
          <div className="flex flex-col border-t border-line">
            {SORT_OPTIONS.map((opt, idx) => {
              const active = filters.sort === opt.value;
              const bgClass = STEP_BG[Math.min(idx, STEP_BG.length - 1)];
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => updateFilters({ sort: opt.value })}
                  className={cn(
                    "flex h-[36px] w-full items-center justify-between border-b border-line px-6 text-left text-[13px] transition-colors",
                    active
                      ? "bg-g1 font-medium text-fg shadow-[inset_0_0_0_1px_var(--accent)]"
                      : cn(bgClass, "text-muted hover:text-fg")
                  )}
                >
                  <span>{opt.label}</span>
                  <span className={cn("font-mono text-[11px]", active ? "text-accent" : "text-subtle")}>
                    {opt.indicator}
                  </span>
                </button>
              );
            })}
          </div>
        </aside>

        <div className="flex min-w-0 flex-col bg-g0">
          <FilterBar
            filters={filters}
            onChange={updateFilters}
            searchInput={searchInput}
            onSearchInput={setSearchInput}
            loggedIn={Boolean(user)}
            pageSize={pageSize}
            onPageSizeChange={handlePageSizeChange}
            density={density}
            onDensityChange={handleDensityChange}
            tagMatrixOpen={tagMatrixOpen}
            onToggleTagMatrix={() => setTagMatrixOpen((v) => !v)}
          />

          {tagMatrixOpen && (
            <TagMatrixPanel
              category={filters.category}
              selectedTags={filters.tags}
              counts={data?.categoryCounts ?? null}
              tags={visibleTags}
              matchingTagCounts={matchingTagCounts}
              quickTagsConfig={visibleQuickTagsConfig}
              onSelectCategory={handleSelectCategory}
              onToggleTag={handleToggleTag}
              onClearTags={handleClearTags}
            />
          )}

          {/* Gallery Grid */}
          {loading && items.length === 0 ? (
            <MasonrySkeleton density={density} />
          ) : items.length === 0 ? (
            <div className="animate-fade-in flex flex-1 flex-col items-center justify-center border-b border-line bg-g1 px-6 py-24 text-center">
              <div className="mb-4 flex size-12 items-center justify-center border border-line bg-g2 text-accent">
                <Sparkles className="size-5" />
              </div>
              <h3 className="text-base font-semibold text-fg">
                {hasFilters ? "没有符合筛选条件的参考" : "参考库暂时为空"}
              </h3>
              <p className="mt-1.5 max-w-sm text-sm text-muted">
                {hasFilters
                  ? "尝试更换分类、关键词或标签，也可以重置全部筛选条件。"
                  : user
                    ? "点击右上角「新建参考」上传第一张视觉灵感。"
                    : "管理员尚未发布公开参考。"}
              </p>
              <div className="mt-6 flex gap-2">
                {hasFilters && (
                  <Button variant="secondary" size="sm" onClick={resetAll}>
                    <RotateCcw />
                    重置筛选
                  </Button>
                )}
                {user && (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => openCreateReference(null)}
                  >
                    <Plus />
                    新建参考
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <div className={loading ? "opacity-60 transition-opacity" : undefined}>
              <MasonryGrid
                items={items}
                density={density}
                pageOffset={(page - 1) * pageSize}
                registerCardRef={registerCardRef}
                hiddenCoverId={hiddenCoverId}
                caughtId={caughtId}
                onOpen={handleOpenDetail}
                onCopy={handleCopy}
              />
            </div>
          )}

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-line bg-g0 px-6 py-4">
              <span className="swiss-mono tabular-nums">
                Page {page} / {totalPages} · {data?.total ?? 0} Items
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={page <= 1 || loading}
                  onClick={() => {
                    setPage((p) => Math.max(1, p - 1));
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                >
                  <ChevronLeft />
                  上一页
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={page >= totalPages || loading}
                  onClick={() => {
                    setPage((p) => Math.min(totalPages, p + 1));
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                >
                  下一页
                  <ChevronRight />
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
      </div>

      {/* Detail Modal */}
      <ReferenceDetailModal
        item={detailState?.item ?? null}
        open={Boolean(detailState)}
        items={items}
        sourceRect={detailState?.sourceRect ?? null}
        getCardRect={getCardRect}
        onOpenChange={handleCloseDetail}
        onSelectItem={handleSelectDetail}
        onOverlayActiveChange={setOverlayActive}
        onHiddenCoverChange={setHiddenCoverId}
        onLanded={handleCardLanded}
        onRestoreFocus={restoreDetailFocus}
        onCopy={handleCopy}
        onTagClick={(tag) => {
          setFilters((prev) => {
            const exists = prev.tags.some((t) => t.toLowerCase() === tag.toLowerCase());
            return exists ? prev : { ...prev, tags: [...prev.tags, tag] };
          });
          setPage(1);
        }}
        onEdit={(item) => openCreateReference(item)}
        onDeleted={() => setReloadKey((k) => k + 1)}
      />
    </>
  );
}
