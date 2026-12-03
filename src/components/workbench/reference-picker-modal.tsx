"use client";

import * as React from "react";
import { Check, FolderHeart, Layers, Search, Upload } from "lucide-react";
import { toast } from "sonner";
import type {
  MediaAssetDTO,
  MediaUploadResponse,
  PromptCategory,
  PromptItemDTO,
  PromptsListResponse,
} from "@/types/api";
import { api, errorMessage } from "@/hooks/api";
import { useCategoryCatalog } from "@/components/category-catalog";
import { useNsfw } from "@/components/nsfw-provider";
import { UploadDisclaimer } from "@/components/upload-disclaimer";
import { QUICK_TAGS_BY_CATEGORY } from "@/components/gallery/quick-tags";
import { isNsfwTagName } from "@/lib/nsfw";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export function ReferencePickerModal({
  open,
  onOpenChange,
  defaultCategory,
  slotLabel,
  onSelect,
  onUploadDirect,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultCategory: PromptCategory | "ALL" | "NONE";
  slotLabel: string;
  onSelect: (item: PromptItemDTO) => void;
  onUploadDirect?: (asset: MediaAssetDTO, fileName: string) => void;
}) {
  const { categories, meta } = useCategoryCatalog();
  const { showNsfw } = useNsfw();
  const [category, setCategory] = React.useState<PromptCategory | "ALL" | "NONE">(
    defaultCategory
  );
  const [selectedTag, setSelectedTag] = React.useState("");
  const [mineOnly, setMineOnly] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [debouncedQuery, setDebouncedQuery] = React.useState("");
  const [items, setItems] = React.useState<PromptItemDTO[]>([]);
  const [page, setPage] = React.useState(1);
  const [total, setTotal] = React.useState(0);
  const [loading, setLoading] = React.useState(false);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [uploading, setUploading] = React.useState(false);
  const fileRef = React.useRef<HTMLInputElement>(null);

  const handleCategoryChange = React.useCallback(
    (next: PromptCategory | "ALL" | "NONE") => {
      setCategory(next);
      setSelectedTag("");
      setPage(1);
    },
    []
  );

  React.useEffect(() => {
    if (open) {
      setCategory(defaultCategory);
      setSelectedTag("");
      setQuery("");
      setDebouncedQuery("");
      setPage(1);
    }
  }, [open, defaultCategory]);

  React.useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQuery(query.trim()), 240);
    return () => window.clearTimeout(t);
  }, [query]);

  React.useEffect(() => {
    setPage(1);
  }, [category, selectedTag, debouncedQuery, mineOnly]);

  React.useEffect(() => {
    if (!open) return;
    if (category === "NONE") {
      setItems([]);
      setTotal(0);
      setLoading(false);
      setLoadingMore(false);
      return;
    }
    let active = true;
    const isFirstPage = page === 1;
    if (isFirstPage) {
      setLoading(true);
    } else {
      setLoadingMore(true);
    }
    const params = new URLSearchParams();
    if (category !== "ALL") params.set("category", category);
    if (selectedTag) params.set("tag", selectedTag);
    if (debouncedQuery) params.set("q", debouncedQuery);
    if (mineOnly) params.set("mine", "1");
    if (showNsfw) params.set("includeNsfw", "1");
    params.set("page", String(page));
    params.set("pageSize", "48");
    params.set("sort", "latest");

    api<PromptsListResponse>(`/api/prompts?${params.toString()}`)
      .then((res) => {
        if (!active) return;
        const withCover = res.items.filter((it) => Boolean(it.coverMedia));
        setTotal(res.total);
        setItems((prev) => {
          if (isFirstPage) return withCover;
          const seen = new Set(prev.map((p) => p.id));
          const next = [...prev];
          for (const it of withCover) {
            if (!seen.has(it.id)) next.push(it);
          }
          return next;
        });
      })
      .catch(() => {
        if (active && isFirstPage) {
          setItems([]);
          setTotal(0);
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
          setLoadingMore(false);
        }
      });

    return () => {
      active = false;
    };
  }, [open, category, selectedTag, debouncedQuery, mineOnly, page, showNsfw]);

  const handleUploadFile = async (file: File | undefined) => {
    if (!file || !onUploadDirect) return;
    if (!file.type.startsWith("image/")) {
      toast.error("请选择 PNG / JPEG / WebP / GIF 图片文件");
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      toast.error("图片大小不能超过 15 MB");
      return;
    }
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("visibility", "PRIVATE");
      const res = await api<MediaUploadResponse>("/api/media/upload", {
        method: "POST",
        body: fd,
      });
      onUploadDirect(res.asset, file.name);
      onOpenChange(false);
      toast.success(`已上传并添加「${slotLabel}」参考图`);
    } catch (err) {
      toast.error(errorMessage(err, "上传参考图失败"));
    } finally {
      setUploading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="xl" className="h-[min(84dvh,760px)]">
        <DialogHeader>
          <DialogTitle>选择参考图 · {slotLabel}</DialogTitle>
          <DialogDescription>
            从参考库选择，或直接本地上传。
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3 border-b border-line bg-g0 px-6 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-48 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
              <Input
                value={query}
                onChange={(e) => {
                  const val = e.target.value;
                  setQuery(val);
                  if (val.trim() && category === "NONE") {
                    handleCategoryChange("ALL");
                  }
                }}
                placeholder="搜索标题、提示词或标签…"
                className="pl-9"
              />
            </div>
            <button
              type="button"
              onClick={() => setMineOnly((v) => !v)}
              className={cn(
                "inline-flex h-10 items-center gap-1.5 border px-3 font-mono text-[11px] uppercase transition-colors",
                mineOnly
                  ? "border-accent bg-accent font-semibold text-black"
                  : "border-line bg-g1 text-muted hover:text-fg"
              )}
            >
              <FolderHeart className="size-3.5" />
              仅看我的
            </button>
            {onUploadDirect && (
              <>
                <Button
                  type="button"
                  size="md"
                  variant="accent"
                  loading={uploading}
                  onClick={() => fileRef.current?.click()}
                >
                  <Upload className="size-3.5" />
                  本地上传图片
                </Button>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="hidden"
                  onChange={(e) => {
                    void handleUploadFile(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
              </>
            )}
          </div>
          {onUploadDirect && <UploadDisclaimer compact />}

          <div className="no-scrollbar flex items-center gap-1 overflow-x-auto">
            <button
              type="button"
              onClick={() => handleCategoryChange("ALL")}
              className={cn(
                "shrink-0 border px-3 py-1 font-mono text-[11px] transition-colors",
                category === "ALL"
                  ? "border-accent bg-accent font-semibold text-black"
                  : "border-line bg-g1 text-muted hover:text-fg"
              )}
            >
              全部
            </button>
            {categories.filter(({ key }) => key !== "NONE").map(({ key: c, label }) => (
              <button
                key={c}
                type="button"
                onClick={() => handleCategoryChange(c)}
                className={cn(
                  "shrink-0 border px-3 py-1 font-mono text-[11px] transition-colors",
                  category === c
                    ? "border-accent bg-accent font-semibold text-black"
                    : "border-line bg-g1 text-muted hover:text-fg"
                )}
              >
                {label}
              </button>
            ))}
          </div>

          {category !== "NONE" && (
            <div className="no-scrollbar flex items-center gap-1 overflow-x-auto">
              <span className="swiss-mono shrink-0 text-subtle">快速标签</span>
              <button
                type="button"
                onClick={() => setSelectedTag("")}
                className={cn(
                  "shrink-0 border px-2.5 py-0.5 font-mono text-[11px] transition-colors",
                  !selectedTag
                    ? "border-fg bg-g2 text-fg"
                    : "border-line bg-g1 text-muted hover:text-fg"
                )}
              >
                全部
              </button>
              {(Object.hasOwn(QUICK_TAGS_BY_CATEGORY, category) ? QUICK_TAGS_BY_CATEGORY[category] : QUICK_TAGS_BY_CATEGORY.ALL)
                .filter((tag) => showNsfw || !isNsfwTagName(tag))
                .map((tag) => {
                const active = selectedTag === tag;
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setSelectedTag(active ? "" : tag)}
                    className={cn(
                      "shrink-0 border px-2.5 py-0.5 font-mono text-[11px] transition-colors",
                      active
                        ? "border-accent bg-accent font-semibold text-black"
                        : "border-line bg-g1 text-muted hover:border-subtle hover:text-fg"
                    )}
                  >
                    #{tag}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <DialogBody className="flex-1 overflow-y-auto">
          {category === "NONE" ? (
            <div className="flex flex-col items-center justify-center gap-3 py-16 text-center text-muted">
              <Layers className="size-8 opacity-40" />
              <div className="space-y-1">
                <p className="text-sm font-medium text-fg">
                  「{slotLabel}」暂无对应参考库分类
                </p>
                <p className="max-w-md text-xs text-subtle">
                  当前默认无参考图。你可以直接本地上传图片，或手动切换上方分类从参考库挑选。
                </p>
              </div>
              <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => handleCategoryChange("ALL")}
                >
                  查看全部参考库
                </Button>
                {onUploadDirect && (
                  <Button
                    type="button"
                    size="sm"
                    variant="accent"
                    loading={uploading}
                    onClick={() => fileRef.current?.click()}
                  >
                    <Upload className="size-3.5" />
                    本地上传图片
                  </Button>
                )}
              </div>
            </div>
          ) : loading ? (
            <div className="grid grid-cols-2 gap-0 border-t border-l border-line sm:grid-cols-3 md:grid-cols-4">
              {Array.from({ length: 8 }).map((_, i) => (
                <Skeleton key={i} className="aspect-[3/4] border-r border-b border-line" />
              ))}
            </div>
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-16 text-center text-muted">
              <Layers className="size-8 opacity-40" />
              <p className="text-sm">当前筛选下没有带封面的参考图</p>
              <p className="text-xs text-subtle">
                你可以切换「全部」分类，或直接点击右上角「本地上传图片」
              </p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-0 border-t border-l border-line sm:grid-cols-3 md:grid-cols-4">
                {items.map((item, idx) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSelect(item);
                      onOpenChange(false);
                    }}
                    className={cn(
                      "group relative flex flex-col overflow-hidden border-r border-b border-line text-left outline-none hover:z-10 hover:outline hover:outline-2 hover:outline-accent hover:-outline-offset-2",
                      ["bg-g1", "bg-g2", "bg-g3", "bg-g4"][idx % 4]
                    )}
                  >
                    <div className="relative aspect-[3/4] w-full overflow-hidden bg-g2">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={item.coverMedia!.thumbUrl}
                        alt={item.title}
                        loading="lazy"
                        className="size-full object-cover"
                      />
                      <div className="swiss-hatch pointer-events-none absolute inset-0" />
                      <div className="absolute inset-x-0 top-0 flex items-center justify-between p-1.5">
                        <Badge variant="solid" size="sm">
                          {meta(item.category).zh}
                        </Badge>
                      </div>
                      <div className="absolute inset-0 flex items-center justify-center bg-black/55 opacity-0 transition-opacity group-hover:opacity-100">
                        <span className="inline-flex items-center gap-1 bg-accent px-3 py-1 font-mono text-xs font-bold text-black">
                          <Check className="size-3.5" />
                          选用此图
                        </span>
                      </div>
                    </div>
                    <div className="border-t border-line p-2.5">
                      <div className="truncate text-xs font-medium text-fg">
                        {item.title}
                      </div>
                      {(item.promptZh || item.promptEn) && (
                        <div className="mt-0.5 truncate text-[11px] text-muted">
                          {item.promptZh || item.promptEn}
                        </div>
                      )}
                    </div>
                  </button>
                ))}
              </div>
              {items.length < total && (
                <div className="mt-4 flex justify-center">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    loading={loadingMore}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    加载更多（已显示 {items.length} / {total}）
                  </Button>
                </div>
              )}
            </>
          )}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
