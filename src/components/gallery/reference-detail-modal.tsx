"use client";

import * as React from "react";
import { LoadingImage } from "@/components/ui/loading-image";
import { useRouter } from "next/navigation";
import {
  Check,
  Copy,
  Edit3,
  Hash,
  Layers,
  Maximize2,
  Sparkles,
  Trash2,
  Wand2,
} from "lucide-react";
import { toast } from "sonner";
import type { PromptItemDTO } from "@/types/api";
import { api, errorMessage } from "@/hooks/api";
import { formatDate } from "@/components/labels";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { UserAvatar } from "@/components/navbar";
import { CategoryPill, FeaturedBadge, VisibilityBadge } from "./badges";
import { coverOriginalUrl, coverThumbUrl } from "./reference-card";
import type { CopyLang } from "./use-copy-prompt";

function PromptBlock({
  title,
  langLabel,
  content,
  lang,
  onCopy,
  muted,
}: {
  title: string;
  langLabel: string;
  content: string;
  lang: CopyLang;
  onCopy: () => Promise<boolean>;
  muted?: boolean;
}) {
  const [copied, setCopied] = React.useState(false);

  const handle = async () => {
    const ok = await onCopy();
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }
  };

  return (
    <div
      className={
        muted
          ? "rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5"
          : "rounded-xl border border-white/[0.08] bg-white/[0.03] p-4"
      }
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-ivory/90">{title}</span>
          <span className="rounded border border-white/[0.08] bg-white/[0.04] px-1.5 py-0.5 font-mono text-[10px] tracking-wider text-muted uppercase">
            {langLabel}
          </span>
        </div>
        {content.trim() && (
          <Button
            type="button"
            variant={lang === "negative" ? "ghost" : "secondary"}
            size="sm"
            className="h-7 px-2.5 text-xs"
            onClick={handle}
          >
            {copied ? <Check className="size-3.5 animate-pop text-emerald-300" /> : <Copy className="size-3.5" />}
            {copied ? "已复制" : "复制"}
          </Button>
        )}
      </div>
      {content.trim() ? (
        <p className="whitespace-pre-wrap break-words font-mono text-[12.5px] leading-relaxed text-ivory/85 select-all">
          {content}
        </p>
      ) : (
        <p className="text-xs italic text-subtle">暂未填写</p>
      )}
    </div>
  );
}

export function ReferenceDetailModal({
  item: propItem,
  open,
  onOpenChange,
  onCopy,
  onTagClick,
  onEdit,
  onDeleted,
}: {
  item: PromptItemDTO | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCopy: (item: PromptItemDTO, lang: CopyLang) => Promise<boolean>;
  onTagClick: (tag: string) => void;
  onEdit: (item: PromptItemDTO) => void;
  onDeleted: (id: string) => void;
}) {
  const router = useRouter();
  const [cachedItem, setCachedItem] = React.useState<PromptItemDTO | null>(propItem);
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const [activeMediaId, setActiveMediaId] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (propItem) {
      setCachedItem(propItem);
      setActiveMediaId(propItem.coverMediaId ?? null);
    }
  }, [propItem]);

  const item = propItem ?? cachedItem;
  if (!item) return null;

  const allMedia = [
    ...(item.coverMedia ? [item.coverMedia] : []),
    ...item.extraMedia.filter((m) => m.id !== item.coverMedia?.id),
  ];
  const currentMedia = allMedia.find((m) => m.id === activeMediaId) ?? item.coverMedia;
  const imgUrl = currentMedia?.url || coverOriginalUrl(item) || coverThumbUrl(item);

  const handleDelete = async () => {
    try {
      await api(`/api/prompts/${item.id}`, { method: "DELETE" });
      toast.success("已删除参考卡片");
      onDeleted(item.id);
      onOpenChange(false);
    } catch (err) {
      toast.error(errorMessage(err, "删除失败"));
      throw err;
    }
  };

  return (
    <>
      <Dialog open={open && Boolean(propItem)} onOpenChange={onOpenChange}>
        <DialogContent size="full" className="h-[min(88dvh,820px)] p-0">
          <div className="grid h-full min-h-0 grid-cols-1 lg:grid-cols-[1.15fr_1fr]">
            {/* Left visual showcase */}
            <div className="relative flex min-h-[260px] flex-col justify-between overflow-hidden border-b border-white/[0.06] bg-[#060608] lg:border-b-0 lg:border-r">
              <div className="relative flex flex-1 items-center justify-center overflow-hidden p-4 sm:p-6">
                {imgUrl ? (
                  <LoadingImage
                    key={imgUrl}
                    src={imgUrl}
                    alt={item.title}
                    className="absolute inset-0 rounded-xl"
                  />
                ) : (
                  <div className="flex flex-col items-center gap-2 text-muted">
                    <Layers className="size-8 opacity-40" />
                    <span className="text-xs">纯提示词参考（无封面图）</span>
                  </div>
                )}

                {imgUrl && (
                  <a
                    href={imgUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="absolute bottom-4 right-4 inline-flex size-8 items-center justify-center rounded-full border border-white/10 bg-black/60 text-ivory/80 backdrop-blur-md transition-colors hover:bg-black/80 hover:text-white"
                    title="在新标签页查看原图"
                  >
                    <Maximize2 className="size-3.5" />
                  </a>
                )}
              </div>

              {/* Extra media strip */}
              {allMedia.length > 1 && (
                <div className="flex gap-2 overflow-x-auto border-t border-white/[0.06] bg-black/40 px-4 py-2.5">
                  {allMedia.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setActiveMediaId(m.id)}
                      className={
                        m.id === (currentMedia?.id ?? item.coverMediaId)
                          ? "size-12 shrink-0 overflow-hidden rounded-lg ring-2 ring-amber transition-all duration-200 hover:scale-105 active:scale-95"
                          : "size-12 shrink-0 overflow-hidden rounded-lg opacity-60 transition-all duration-200 hover:scale-105 hover:opacity-100 active:scale-95"
                      }
                    >
                      <LoadingImage src={m.thumbUrl} alt="" imageClassName="object-cover" compact retry={false} />
                    </button>
                  ))}
                </div>
              )}

              {/* Metadata footer */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] bg-surface/60 px-5 py-3 text-xs text-muted">
                <div className="flex items-center gap-2">
                  <UserAvatar name={item.author.displayName || item.author.username} className="size-6 text-[11px]" />
                  <span className="text-ivory/85">{item.author.displayName || item.author.username}</span>
                  <span>·</span>
                  <span>{formatDate(item.createdAt)}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                  {currentMedia?.width && currentMedia?.height && (
                    <span>
                      {currentMedia.width}×{currentMedia.height}
                    </span>
                  )}
                  {item.aspectRatio && (
                    <Badge variant="muted" size="sm">
                      {item.aspectRatio}
                    </Badge>
                  )}
                  {item.modelHint && (
                    <Badge variant="muted" size="sm">
                      {item.modelHint}
                    </Badge>
                  )}
                </div>
              </div>
            </div>

            {/* Right prompt details */}
            <div className="flex min-h-0 flex-col">
              <div className="border-b border-white/[0.06] px-6 pb-4 pt-5 pr-14">
                <div className="mb-2.5 flex flex-wrap items-center gap-1.5">
                  <CategoryPill category={item.category} />
                  <VisibilityBadge visibility={item.visibility} showPublic />
                  {item.isFeatured && <FeaturedBadge />}
                  <Badge variant="muted" size="sm" className="ml-auto tabular-nums">
                    <Copy />
                    已复制 {item.copyCount}
                  </Badge>
                </div>
                <DialogTitle className="text-lg font-semibold leading-snug">{item.title}</DialogTitle>
                <DialogDescription className="sr-only">
                  参考详情、双语提示词与标签
                </DialogDescription>
              </div>

              <div className="flex flex-1 flex-col gap-3.5 overflow-y-auto px-6 py-5">
                <PromptBlock
                  title="中文提示词"
                  langLabel="ZH"
                  content={item.promptZh}
                  lang="zh"
                  onCopy={() => onCopy(item, "zh")}
                />
                <PromptBlock
                  title="English Prompt"
                  langLabel="EN"
                  content={item.promptEn}
                  lang="en"
                  onCopy={() => onCopy(item, "en")}
                />
                {item.negativePrompt.trim() && (
                  <PromptBlock
                    title="负面提示词 Negative"
                    langLabel="NEG"
                    content={item.negativePrompt}
                    lang="negative"
                    muted
                    onCopy={() => onCopy(item, "negative")}
                  />
                )}

                {item.notes.trim() && (
                  <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5">
                    <div className="mb-1 text-xs font-medium text-muted">创作笔记 Notes</div>
                    <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-ivory/80">
                      {item.notes}
                    </p>
                    {item.notes.includes("搬运自 PoseWear (https://posewear.pages.dev/)") && (
                      <a
                        href="https://posewear.pages.dev/"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-2 inline-block text-sm text-muted underline underline-offset-4"
                      >
                        查看素材来源与许可：PoseWear
                      </a>
                    )}
                  </div>
                )}

                {item.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {item.tags.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          onTagClick(t.name);
                          onOpenChange(false);
                        }}
                        className="inline-flex h-7 items-center gap-1 rounded-full border border-white/[0.08] bg-white/[0.03] px-2.5 text-xs text-ivory/80 transition-all duration-150 hover:-translate-y-px hover:border-amber/40 hover:bg-amber/10 hover:text-amber active:scale-95"
                      >
                        <Hash className="size-3 opacity-60" />
                        {t.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] bg-black/25 px-6 py-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="accent"
                    size="sm"
                    onClick={() => {
                      onOpenChange(false);
                      router.push(`/workbench?loadPromptId=${encodeURIComponent(item.id)}`);
                    }}
                  >
                    <Wand2 />
                    载入生图工作台
                  </Button>
                  {item.coverMediaId && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        onOpenChange(false);
                        router.push(
                          `/workbench?loadPromptId=${encodeURIComponent(item.id)}&mode=edit`
                        );
                      }}
                    >
                      <Sparkles />
                      以此图改图
                    </Button>
                  )}
                </div>

                {item.canEdit && (
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        onOpenChange(false);
                        onEdit(item);
                      }}
                    >
                      <Edit3 />
                      编辑
                    </Button>
                    <Button
                      type="button"
                      variant="danger"
                      size="sm"
                      onClick={() => setConfirmOpen(true)}
                    >
                      <Trash2 />
                      删除
                    </Button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="删除参考卡片"
        description={`确定要永久删除「${item.title}」吗？此操作无法撤销。`}
        confirmLabel="确认删除"
        onConfirm={handleDelete}
      />
    </>
  );
}
