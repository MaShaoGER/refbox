"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight, Lock, Plus, RotateCcw, Sparkles } from "lucide-react";
import { toast } from "sonner";
import type {
  PromptItemDTO,
  PromptsListResponse,
  TagDTO,
  TagsListResponse,
} from "@/types/api";
import { api, errorMessage } from "@/hooks/api";
import { useAuth, FullScreenLoader } from "@/components/auth-provider";
import { LoginRequiredGate } from "@/components/studio";
import { Button } from "@/components/ui/button";
import { FilterBar, type GalleryFilters } from "./filter-bar";
import { MasonryGrid, MasonrySkeleton } from "./masonry-grid";
import { ReferenceDetailModal } from "./reference-detail-modal";
import { ReferenceEditorModal } from "./reference-editor-modal";
import { useCopyPrompt } from "./use-copy-prompt";
import { OPEN_EDITOR_EVENT, type OpenEditorDetail } from "./events";

const PAGE_SIZE = 24;

export function ExploreGallery() {
  const { user, site, initialized, loading: authLoading } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();

  const [filters, setFilters] = React.useState<GalleryFilters>(() => ({
    category: "ALL",
    q: "",
    visibility: searchParams.get("mine") === "1" ? "MINE" : "ALL",
    sort: "latest",
    tag: "",
  }));
  const [searchInput, setSearchInput] = React.useState("");
  const [page, setPage] = React.useState(1);

  const [data, setData] = React.useState<PromptsListResponse | null>(null);
  const [tags, setTags] = React.useState<TagDTO[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [detailItem, setDetailItem] = React.useState<PromptItemDTO | null>(null);
  const [editorOpen, setEditorOpen] = React.useState(false);
  const [editingItem, setEditingItem] = React.useState<PromptItemDTO | null>(null);
  const [reloadKey, setReloadKey] = React.useState(0);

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

  // Listen to navbar "+ 新建参考" trigger
  React.useEffect(() => {
    const onOpen = (e: Event) => {
      const detail = (e as CustomEvent<OpenEditorDetail>).detail;
      setEditingItem(detail?.item ?? null);
      setEditorOpen(true);
    };
    window.addEventListener(OPEN_EDITOR_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EDITOR_EVENT, onOpen);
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
    if (filters.tag) params.set("tag", filters.tag);
    params.set("sort", filters.sort);
    params.set("page", String(page));
    params.set("pageSize", String(PAGE_SIZE));

    api<PromptsListResponse>(`/api/prompts?${params.toString()}`)
      .then((res) => {
        if (active) setData(res);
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
  }, [authLoading, initialized, guestBlocked, filters, page, user?.id, reloadKey]);

  // Fetch trending tags scoped by category & auth state
  React.useEffect(() => {
    if (authLoading || initialized === false || guestBlocked) return;
    let active = true;
    const qs = filters.category !== "ALL" ? `?category=${filters.category}` : "";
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

  const resetAll = () => {
    setSearchInput("");
    setFilters({ category: "ALL", q: "", visibility: "ALL", sort: "latest", tag: "" });
    setPage(1);
    if (searchParams.get("mine")) router.replace("/");
  };

  const handleCopy = useCopyPrompt((id, copyCount) => {
    setData((prev) =>
      prev
        ? { ...prev, items: prev.items.map((x) => (x.id === id ? { ...x, copyCount } : x)) }
        : prev
    );
    setDetailItem((cur) => (cur?.id === id ? { ...cur, copyCount } : cur));
  });

  if (authLoading || initialized === null) return <FullScreenLoader label="准备画廊…" />;

  if (guestBlocked) {
    return (
      <LoginRequiredGate
        title={`欢迎来到 ${site?.siteName ?? "RefBox"}`}
        description="当前站点已开启私有浏览模式，请登录后探索参考库与提示词。"
      />
    );
  }

  const items = data?.items ?? [];
  const totalPages = data?.totalPages ?? 1;
  const hasFilters =
    filters.category !== "ALL" ||
    Boolean(filters.q) ||
    filters.visibility !== "ALL" ||
    Boolean(filters.tag);

  return (
    <div className="mx-auto flex w-full max-w-[1600px] flex-1 flex-col gap-6 px-4 pb-16 pt-6 sm:px-6 sm:pt-8">
      {/* Guest banner */}
      {!user && (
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
      )}

      {/* Filter bar */}
      <FilterBar
        filters={filters}
        onChange={updateFilters}
        searchInput={searchInput}
        onSearchInput={setSearchInput}
        counts={data?.categoryCounts ?? null}
        tags={tags}
        loggedIn={Boolean(user)}
      />

      {/* Gallery Grid */}
      {loading && items.length === 0 ? (
        <MasonrySkeleton />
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
                onClick={() => {
                  setEditingItem(null);
                  setEditorOpen(true);
                }}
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

      {/* Detail Modal */}
      <ReferenceDetailModal
        item={detailItem}
        open={Boolean(detailItem)}
        onOpenChange={(o) => !o && setDetailItem(null)}
        onCopy={handleCopy}
        onTagClick={(tag) => updateFilters({ tag })}
        onEdit={(item) => {
          setEditingItem(item);
          setEditorOpen(true);
        }}
        onDeleted={() => setReloadKey((k) => k + 1)}
      />

      {/* Create / Edit Modal */}
      {user && (
        <ReferenceEditorModal
          open={editorOpen}
          onOpenChange={setEditorOpen}
          editing={editingItem}
          suggestedTags={tags}
          onSaved={(saved, mode) => {
            if (mode === "edit" && detailItem?.id === saved.id) setDetailItem(saved);
            setReloadKey((k) => k + 1);
          }}
        />
      )}
    </div>
  );
}
