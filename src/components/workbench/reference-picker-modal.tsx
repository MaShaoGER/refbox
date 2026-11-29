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
import { PROMPT_CATEGORIES } from "@/types/api";
import { api, errorMessage } from "@/hooks/api";
import { CATEGORY_META } from "@/components/labels";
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
  const [category, setCategory] = React.useState<PromptCategory | "ALL" | "NONE">(
    defaultCategory
  );
  const [mineOnly, setMineOnly] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [debouncedQuery, setDebouncedQuery] = React.useState("");
  const [items, setItems] = React.useState<PromptItemDTO[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [uploading, setUploading] = React.useState(false);
  const fileRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (open) {
      setCategory(defaultCategory);
      setQuery("");
      setDebouncedQuery("");
    }
  }, [open, defaultCategory]);

  React.useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQuery(query.trim()), 240);
    return () => window.clearTimeout(t);
  }, [query]);

  React.useEffect(() => {
    if (!open) return;
    if (category === "NONE") {
      setItems([]);
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    const params = new URLSearchParams();
    if (category !== "ALL") params.set("category", category);
    if (debouncedQuery) params.set("q", debouncedQuery);
    if (mineOnly) params.set("mine", "1");
    params.set("pageSize", "36");
    params.set("sort", "latest");

    api<PromptsListResponse>(`/api/prompts?${params.toString()}`)
      .then((res) => {
        if (active) {
          setItems(res.items.filter((it) => Boolean(it.coverMedia)));
        }
      })
      .catch(() => {
        if (active) setItems([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [open, category, debouncedQuery, mineOnly]);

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
          <DialogTitle>为「{slotLabel}」选择或上传参考图</DialogTitle>
          <DialogDescription>
            可从参考库直接选用，也可点击右上角「本地上传」直接传图添加。
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3 border-b border-white/[0.06] px-6 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-48 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
              <Input
                value={query}
                onChange={(e) => {
                  const val = e.target.value;
                  setQuery(val);
                  if (val.trim() && category === "NONE") {
                    setCategory("ALL");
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
                "inline-flex h-10 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors",
                mineOnly
                  ? "border-amber/40 bg-amber/10 text-amber"
                  : "border-white/[0.08] bg-white/[0.03] text-muted hover:text-ivory"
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

          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
            <button
              type="button"
              onClick={() => setCategory("ALL")}
              className={cn(
                "shrink-0 rounded-full border px-3 py-1 text-xs transition-colors",
                category === "ALL"
                  ? "border-amber/40 bg-amber/15 text-amber"
                  : "border-white/[0.08] bg-white/[0.03] text-muted hover:text-ivory"
              )}
            >
              全部
            </button>
            {PROMPT_CATEGORIES.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCategory(c)}
                className={cn(
                  "shrink-0 rounded-full border px-3 py-1 text-xs transition-colors",
                  category === c
                    ? "border-amber/40 bg-amber/15 text-amber"
                    : "border-white/[0.08] bg-white/[0.03] text-muted hover:text-ivory"
                )}
              >
                {CATEGORY_META[c].zh}
              </button>
            ))}
          </div>
        </div>

        <DialogBody className="flex-1 overflow-y-auto">
          {category === "NONE" ? (
            <div className="flex flex-col items-center justify-center gap-3 py-16 text-center text-muted">
              <Layers className="size-8 opacity-40" />
              <div className="space-y-1">
                <p className="text-sm font-medium text-ivory">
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
                  onClick={() => setCategory("ALL")}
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
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
              {Array.from({ length: 8 }).map((_, i) => (
                <Skeleton key={i} className="aspect-[3/4] rounded-xl" />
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
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
              {items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onSelect(item);
                    onOpenChange(false);
                  }}
                  className="group relative flex flex-col overflow-hidden rounded-xl border border-white/[0.08] bg-surface-2 text-left transition-all hover:border-amber/50 hover:shadow-[0_12px_30px_-10px_rgba(0,0,0,0.8)]"
                >
                  <div className="relative aspect-[3/4] w-full overflow-hidden bg-black/40">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={item.coverMedia!.thumbUrl}
                      alt={item.title}
                      loading="lazy"
                      className="size-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                    <div className="absolute inset-x-0 top-0 flex items-center justify-between p-2">
                      <Badge variant="muted" size="sm" className="bg-black/60 backdrop-blur">
                        {CATEGORY_META[item.category].zh}
                      </Badge>
                    </div>
                    <div className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition-opacity group-hover:opacity-100">
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber px-3 py-1 text-xs font-medium text-canvas">
                        <Check className="size-3.5" />
                        选用此图
                      </span>
                    </div>
                  </div>
                  <div className="p-2.5">
                    <div className="truncate text-xs font-medium text-ivory">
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
          )}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
