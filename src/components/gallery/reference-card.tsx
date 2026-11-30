"use client";

import * as React from "react";
import { Check, Copy, ImageOff, Languages } from "lucide-react";
import type { PromptItemDTO } from "@/types/api";
import { cn } from "@/lib/utils";
import { useCategoryCatalog } from "@/components/category-catalog";
import { CategoryPill, FeaturedBadge, VisibilityBadge } from "./badges";
import type { CopyLang } from "./use-copy-prompt";

export function itemRatio(item: PromptItemDTO): number {
  const m = item.coverMedia;
  if (m?.width && m?.height) return m.width / m.height;
  if (item.aspectRatio) {
    const [a, b] = item.aspectRatio.split(/[:/x×]/).map((s) => parseFloat(s));
    if (a > 0 && b > 0) return a / b;
  }
  return 3 / 4;
}

export function coverThumbUrl(item: PromptItemDTO) {
  if (!item.coverMediaId) return null;
  return item.coverMedia?.thumbUrl || `/api/media/${item.coverMediaId}?variant=thumb`;
}

export function coverOriginalUrl(item: PromptItemDTO) {
  if (!item.coverMediaId) return null;
  return item.coverMedia?.url || `/api/media/${item.coverMediaId}`;
}

function CardImage({ item }: { item: PromptItemDTO }) {
  const { meta } = useCategoryCatalog();
  const category = meta(item.category);
  const [loaded, setLoaded] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const src = coverThumbUrl(item);
  const ratio = Math.min(Math.max(itemRatio(item), 0.45), 2.2);

  return (
    <div className="relative w-full overflow-hidden bg-surface-2" style={{ aspectRatio: String(ratio) }}>
      {src && !failed ? (
        <>
          {!loaded && <div className="absolute inset-0 animate-pulse bg-white/[0.03]" />}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={src}
            alt={item.title}
            loading="lazy"
            decoding="async"
            draggable={false}
            onLoad={() => setLoaded(true)}
            onError={() => setFailed(true)}
            className={cn(
              "absolute inset-0 size-full object-cover transition-[opacity,transform] duration-500 ease-out group-hover:scale-[1.045]",
              loaded ? "opacity-100 scale-100" : "opacity-0 scale-[1.03]"
            )}
          />
        </>
      ) : (
        <div className="absolute inset-0 flex flex-col justify-between bg-[radial-gradient(120%_80%_at_0%_0%,rgba(229,169,82,0.14),transparent_60%),linear-gradient(160deg,#18181c,#0e0e11)] p-4">
          <div className="flex items-center gap-1.5 text-[11px] tracking-[0.2em] text-muted uppercase">
            {failed ? <ImageOff className="size-3.5" /> : null}
            {category.en ?? category.zh}
          </div>
          <p className="line-clamp-5 text-[13px] leading-relaxed text-ivory/70">
            {item.promptZh || item.promptEn || item.title}
          </p>
        </div>
      )}
    </div>
  );
}

export function ReferenceCard({
  item,
  index,
  onOpen,
  onCopy,
}: {
  item: PromptItemDTO;
  index?: number;
  onOpen: (item: PromptItemDTO) => void;
  onCopy: (item: PromptItemDTO, lang: CopyLang) => Promise<boolean>;
}) {
  const [copied, setCopied] = React.useState<CopyLang | null>(null);
  const snippet = item.promptZh || item.promptEn;

  const handleCopy = async (e: React.MouseEvent, lang: CopyLang) => {
    e.stopPropagation();
    const ok = await onCopy(item, lang);
    if (ok) {
      setCopied(lang);
      window.setTimeout(() => setCopied((c) => (c === lang ? null : c)), 1400);
    }
  };

  return (
    <article
      className="group relative animate-card-in"
      style={{ animationDelay: `${Math.min(index ?? 0, 12) * 35}ms` }}
    >
      <div
        role="button"
        tabIndex={0}
        onClick={() => onOpen(item)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onOpen(item);
          }
        }}
        className="relative block w-full overflow-hidden rounded-xl border border-white/[0.06] bg-surface text-left outline-none transition-all duration-300 ease-out hover:-translate-y-1 hover:border-amber/25 hover:shadow-[0_24px_56px_-20px_rgba(0,0,0,0.9),0_0_0_1px_rgba(229,169,82,0.12)] active:scale-[0.99] focus-visible:ring-2 focus-visible:ring-amber/50"
      >
        <CardImage item={item} />

        {/* top badges */}
        <div className="pointer-events-none absolute inset-x-2.5 top-2.5 flex items-start justify-between gap-2">
          <CategoryPill category={item.category} showEn={false} />
          <div className="flex flex-col items-end gap-1">
            {item.isFeatured && <FeaturedBadge />}
            <VisibilityBadge
              visibility={item.visibility}
              variant="solid"
              className={item.visibility === "PRIVATE" ? "text-red-200" : "text-sky-200"}
            />
          </div>
        </div>

        {/* hover overlay */}
        <div className="absolute inset-x-0 bottom-0 flex translate-y-1 flex-col gap-2.5 bg-gradient-to-t from-black/95 via-black/70 to-transparent p-3 pt-14 opacity-0 transition-all duration-300 group-hover:translate-y-0 group-hover:opacity-100 group-focus-within:translate-y-0 group-focus-within:opacity-100 [@media(hover:none)]:hidden">
          <div className="min-w-0">
            <h3 className="truncate text-sm font-medium text-white">{item.title}</h3>
            {snippet && (
              <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-white/65">{snippet}</p>
            )}
          </div>
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={(e) => handleCopy(e, "zh")}
              className="inline-flex h-7 flex-1 items-center justify-center gap-1 rounded-md bg-ivory text-[11.5px] font-medium text-canvas transition-all duration-150 hover:bg-white active:scale-95"
            >
              {copied === "zh" ? <Check className="size-3.5 animate-pop" /> : <Copy className="size-3.5" />}
              复制中文
            </button>
            <button
              type="button"
              onClick={(e) => handleCopy(e, "en")}
              className="inline-flex h-7 flex-1 items-center justify-center gap-1 rounded-md border border-white/15 bg-white/10 text-[11.5px] font-medium text-white backdrop-blur-md transition-all duration-150 hover:bg-white/20 active:scale-95"
            >
              {copied === "en" ? <Check className="size-3.5 animate-pop" /> : <Languages className="size-3.5" />}
              Copy EN
            </button>
          </div>
        </div>
      </div>

      {/* caption */}
      <div className="flex items-center justify-between gap-2 px-1 pt-2">
        <p className="min-w-0 truncate text-[13px] text-ivory/80 transition-colors group-hover:text-ivory">{item.title}</p>
        <span
          className={cn(
            "flex shrink-0 items-center gap-1 text-[11px] tabular-nums transition-colors duration-300",
            copied !== null ? "text-amber" : "text-subtle"
          )}
        >
          <Copy className="size-3" />
          {item.copyCount}
        </span>
      </div>
    </article>
  );
}
