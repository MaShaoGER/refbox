"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight, Lock, Plus, RotateCcw, Sparkles } from "lucide-react";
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
import { useAuth, FullScreenLoader } from "@/components/auth-provider";
import { LoginRequiredGate } from "@/components/studio";
import { Button } from "@/components/ui/button";
import {
  FilterBar,
  GALLERY_PAGE_SIZE_OPTIONS,
  type CategoryFilter,
  type GalleryFilters,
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

export function ExploreGallery() {
  const { user, site, initialized, loading: authLoading } = useAuth();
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
  const [detailItem, setDetailItem] = React.useState<PromptItemDTO | null>(null);
  const [reloadKey, setReloadKey] = React.useState(0);
  const countScope = JSON.stringify([user?.id, filters.category, filters.q, filters.visibility, filters.tags, reloadKey]);
  const matchingTagCounts = result?.scope === countScope ? data?.tagCounts ?? null : null;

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
        setDetailItem((prev) => (prev?.id === detail.item.id ? detail.item : prev));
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
    params.set("sort", filters.sort);
    params.set("page", String(page));
    params.set("pageSize", String(pageSize));

    api<PromptsListResponse>(`/api/prompts?${params.toString()}`)
      .then((res) => {
        if (active) setResult({ scope: countScope, data: res });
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
  }, [authLoading, initialized, guestBlocked, filters, page, pageSize, countScope]);

  // Fetch visible tags scoped by category & auth state
  React.useEffect(() => {
    if (authLoading || initialized === false || guestBlocked) return;
    let active = true;
    const qs = filters.category !== "ALL" ? `?category=${encodeURIComponent(filters.category)}` : "";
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
  }, [authLoading, initialized, guestBlocked, filters.category, user?.id, reloadKey]);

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
    setDetailItem((cur) => (cur?.id === id ? { ...cur, copyCount } : cur));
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

  if (authLoading || initialized === null) return <FullScreenLoader label="准备画廊…" />;

  if (guestBlocked) {
    return (
      <LoginRequiredGate
        title={`欢迎来到 ${site?.siteName ?? "RefBox"}`}
        description="当前站点已开启私有浏览模式，请登录后探索参考库与提示词。"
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
    <div className="w-full flex-1 pb-16 pt-4 sm:pt-6">
      {/* Guest banner */}
      {!user && (
        <div className="mx-auto mb-5 max-w-[1600px] px-4 sm:px-6">
          <div className="animate-slide-up flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-surface/80 px-4 py-3 text-xs sm:px-5">
            <div className="flex items-center gap-2.5 text-ivory/85">
              <span className="inline-flex size-6 items-center justify-center rounded-full bg-amber/15 text-amber">
                <Lock className="size-3.5" />
              </span>
              <span>公开参考免登录浏览 · 登录后可使用私有库与上传管理</span>
            </div>
            <div className="flex items-center gap-2">
              <Button asChild variant="secondary" size="sm" className="h-7 text-xs">
                <Link href="/login">立即登录</Link>
              </Button>
              {site?.registrationMode !== "ADMIN_ONLY" && (
                <Button asChild variant="ghost" size="sm" className="h-7 text-xs">
                  <Link href="/register">注册账号</Link>
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Left side-docked TagMatrix + Right Gallery */}
      <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:gap-6">
        <div className="px-4 sm:px-6 lg:px-0">
          <TagMatrixPanel
            category={filters.category}
            selectedTags={filters.tags}
            counts={data?.categoryCounts ?? null}
            tags={tags}
            matchingTagCounts={matchingTagCounts}
            quickTagsConfig={quickTagsConfig}
            onSelectCategory={handleSelectCategory}
            onToggleTag={handleToggleTag}
            onClearTags={handleClearTags}
          />
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-6 px-4 sm:px-6 lg:pl-0 lg:pr-6">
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
          />

          {/* Gallery Grid */}
          {loading && items.length === 0 ? (
            <MasonrySkeleton density={density} />
          ) : items.length === 0 ? (
            <div className="animate-slide-up flex flex-col items-center justify-center rounded-3xl border border-dashed border-white/[0.08] bg-surface/40 px-6 py-20 text-center">
              <div className="animate-float-soft mb-4 flex size-12 items-center justify-center rounded-2xl border border-white/[0.08] bg-white/[0.04] text-amber">
                <Sparkles className="size-5" />
              </div>
              <h3 className="text-base font-medium text-ivory">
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
                onOpen={(item) => setDetailItem(item)}
                onCopy={handleCopy}
              />
            </div>
          )}

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-center gap-3 pt-4">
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
              <span className="text-xs tabular-nums text-muted">
                第 {page} / {totalPages} 页 · 共 {data?.total ?? 0} 条
              </span>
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
          )}
        </div>
      </div>

      {/* Detail Modal */}
      <ReferenceDetailModal
        item={detailItem}
        open={Boolean(detailItem)}
        onOpenChange={(o) => !o && setDetailItem(null)}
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
    </div>
  );
}
