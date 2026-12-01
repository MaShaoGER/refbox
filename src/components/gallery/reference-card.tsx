"use client";

import * as React from "react";
import { Check, Copy, ImageOff, Languages } from "lucide-react";
import { motion } from "motion/react";
import type { PromptItemDTO } from "@/types/api";
import { cn } from "@/lib/utils";
import { DURATION, EASE_INDUSTRIAL } from "@/lib/motion";
import { useCategoryCatalog } from "@/components/category-catalog";
import { FeaturedBadge, NsfwBadge, VisibilityBadge } from "./badges";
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

const INFO_COL_BG = ["bg-g1", "bg-g2", "bg-g3", "bg-g4", "bg-g5"] as const;

function CardImage({ item }: { item: PromptItemDTO }) {
  const { meta } = useCategoryCatalog();
  const category = meta(item.category);
  const [loaded, setLoaded] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const src = coverThumbUrl(item);

  return (
    <div className="relative aspect-[3/4] w-full overflow-hidden bg-g2">
      {src && !failed ? (
        <>
          {!loaded && <div className="absolute inset-0 bg-g2" />}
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
              "absolute inset-0 size-full object-cover transition-opacity duration-150",
              loaded ? "opacity-100" : "opacity-0"
            )}
          />
        </>
      ) : (
        <div className="absolute inset-0 flex flex-col justify-between bg-g2 p-4 pt-9">
          <div className="swiss-mono flex items-center gap-1.5">
            {failed ? <ImageOff className="size-3.5" /> : null}
            {category.en ?? category.zh}
          </div>
          <p className="line-clamp-5 text-[13px] leading-relaxed text-muted">
            {item.promptZh || item.promptEn || item.title}
          </p>
        </div>
      )}
      <div aria-hidden="true" className="swiss-hatch pointer-events-none absolute inset-0" />
    </div>
  );
}

export function ReferenceCard({
  item,
  index,
  displayNumber,
  colIndex = 0,
  staggerDelayMs,
  onOpen,
  onCopy,
}: {
  item: PromptItemDTO;
  index?: number;
  displayNumber?: number;
  colIndex?: number;
  staggerDelayMs?: number;
  onOpen: (item: PromptItemDTO) => void;
  onCopy: (item: PromptItemDTO, lang: CopyLang) => Promise<boolean>;
}) {
  const { meta } = useCategoryCatalog();
  const category = meta(item.category);
  const [copied, setCopied] = React.useState<CopyLang | null>(null);
  const seq = String(displayNumber ?? (index ?? 0) + 1).padStart(4, "0");
  const infoBg = INFO_COL_BG[colIndex % INFO_COL_BG.length];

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
      className={cn(
        "group relative border-r border-b border-line bg-g0",
        staggerDelayMs !== undefined && "animate-card-in"
      )}
      style={
        staggerDelayMs !== undefined
          ? { animationDelay: `${staggerDelayMs}ms` }
          : undefined
      }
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
        className="relative flex h-full w-full flex-col text-left outline-none hover:z-10 hover:outline hover:outline-2 hover:outline-accent hover:-outline-offset-2 focus-visible:z-10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent focus-visible:-outline-offset-2"
      >
        <div className="relative overflow-hidden">
          <CardImage item={item} />

          {/* Top-left mono sequence badge */}
          <span className="pointer-events-none absolute top-0 left-0 z-10 border-r border-b border-line bg-g0 px-2.5 py-1 font-mono text-[11px] tabular-nums text-fg">
            {seq}
          </span>

          {/* Top-right status badges */}
          {(item.isFeatured || item.isNsfw || item.visibility !== "PUBLIC") && (
            <div className="pointer-events-none absolute top-1.5 right-1.5 z-10 flex flex-col items-end gap-1">
              {item.isFeatured && <FeaturedBadge />}
              {item.isNsfw && <NsfwBadge />}
              <VisibilityBadge visibility={item.visibility} />
            </div>
          )}

          {/* Hover quick copy bar */}
          <div className="absolute inset-x-0 bottom-0 z-10 grid translate-y-1.5 grid-cols-2 border-t border-line bg-g0 opacity-0 transition-[transform,opacity] duration-180 ease-[var(--ease-out-expo)] group-hover:translate-y-0 group-hover:opacity-100 group-focus-within:translate-y-0 group-focus-within:opacity-100 [@media(hover:none)]:hidden">
            <button
              type="button"
              onClick={(e) => handleCopy(e, "zh")}
              className="flex h-8 items-center justify-center gap-1 border-r border-line bg-accent font-mono text-[11px] font-bold uppercase text-black transition-opacity duration-150 hover:opacity-90"
            >
              <motion.span
                key={copied === "zh" ? "check" : "copy"}
                initial={{ opacity: 0, scale: 0.75 }}
                animate={{
                  opacity: 1,
                  scale: 1,
                  transition: { duration: DURATION.fast, ease: EASE_INDUSTRIAL },
                }}
                className="inline-flex items-center"
              >
                {copied === "zh" ? <Check className="size-3" /> : <Copy className="size-3" />}
              </motion.span>
              复制中文
            </button>
            <button
              type="button"
              onClick={(e) => handleCopy(e, "en")}
              className="flex h-8 items-center justify-center gap-1 bg-g1 font-mono text-[11px] uppercase text-fg transition-colors duration-150 hover:bg-g2"
            >
              <motion.span
                key={copied === "en" ? "check" : "lang"}
                initial={{ opacity: 0, scale: 0.75 }}
                animate={{
                  opacity: 1,
                  scale: 1,
                  transition: { duration: DURATION.fast, ease: EASE_INDUSTRIAL },
                }}
                className="inline-flex items-center"
              >
                {copied === "en" ? <Check className="size-3 text-accent" /> : <Languages className="size-3" />}
              </motion.span>
              Copy EN
            </button>
          </div>
        </div>

        {/* Info bar stepped by column */}
        <div className={cn("flex flex-1 flex-col justify-between gap-2 border-t border-line px-4 pt-3 pb-4", infoBg)}>
          <div className="flex items-start justify-between gap-2">
            <h3 className="truncate text-[15px] font-semibold tracking-[-0.01em] text-fg">
              {item.title}
            </h3>
            <span
              className={cn(
                "flex shrink-0 items-center gap-1 pt-0.5 font-mono text-[11px] tabular-nums",
                copied !== null ? "text-accent" : "text-muted"
              )}
            >
              <Copy className="size-3" />
              {item.copyCount}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            <span className="inline-block border border-accent px-2 py-0.5 font-mono text-[11px] uppercase tracking-[0.04em] text-accent">
              {category.zh}
            </span>
            {(item.promptZh || item.promptEn) && (
              <span className="inline-block border border-line px-2 py-0.5 font-mono text-[11px] uppercase tracking-[0.04em] text-muted">
                {item.promptZh && item.promptEn ? "中/EN" : item.promptZh ? "ZH" : "EN"}
              </span>
            )}
            {item.tags.slice(0, 2).map((t) => (
              <span
                key={t.id}
                className="inline-block max-w-[6.5rem] truncate border border-line px-2 py-0.5 font-mono text-[11px] text-muted"
              >
                {t.name}
              </span>
            ))}
          </div>
        </div>
      </div>
    </article>
  );
}
