"use client";

import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useRouter } from "next/navigation";
import {
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Edit3,
  EyeOff,
  Hash,
  Layers,
  Maximize2,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from "lucide-react";
import {
  animate,
  AnimatePresence,
  motion,
  useMotionValue,
  useReducedMotion,
  useTransform,
} from "motion/react";
import { toast } from "sonner";
import type { PromptItemDTO } from "@/types/api";
import { api, errorMessage } from "@/hooks/api";
import { isPromptNsfw } from "@/lib/nsfw";
import { cn } from "@/lib/utils";
import {
  EASE_EXIT,
  EASE_INDUSTRIAL,
  SPRING_FLY,
  SPRING_FLY_CLOSE,
  SPRING_SOFT,
} from "@/lib/motion";
import { useAuth } from "@/components/auth-provider";
import { useNsfw } from "@/components/nsfw-provider";
import { formatDate } from "@/components/labels";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog, DialogDescription, DialogPortal, DialogTitle } from "@/components/ui/dialog";
import { LoadingImage } from "@/components/ui/loading-image";
import { ResizeHandle, usePersistedColumnWeights } from "@/components/ui/resizable-panel";
import { UserAvatar } from "@/components/navbar";
import { CategoryPill, FeaturedBadge, NsfwBadge, VisibilityBadge } from "./badges";
import { CollectionPickerDialog } from "./collection-picker-dialog";
import { coverOriginalUrl, coverThumbUrl, itemRatio } from "./reference-card";
import { ReferenceCoverFlight } from "./reference-cover-flight";
import type { CopyLang } from "./use-copy-prompt";

type Phase = "idle" | "opening" | "open" | "closing";

function clampRectToViewport(rect: DOMRect | null | undefined): DOMRect | null {
  if (!rect || typeof window === "undefined") return null;
  const left = Math.max(0, rect.left);
  const top = Math.max(0, rect.top);
  const right = Math.min(window.innerWidth, rect.right);
  const bottom = Math.min(window.innerHeight, rect.bottom);
  const width = right - left;
  const height = bottom - top;
  if (width <= 0 || height <= 0) return null;
  return new DOMRect(left, top, width, height);
}

function isRectVisibleInViewport(rect: DOMRect | null | undefined): boolean {
  if (!rect || typeof window === "undefined") return false;
  return (
    rect.width > 0 &&
    rect.height > 0 &&
    rect.bottom > 0 &&
    rect.top < window.innerHeight &&
    rect.right > 0 &&
    rect.left < window.innerWidth
  );
}

function computeFittedRect(container: DOMRect, ratio: number): DOMRect {
  const aw = container.width;
  const ah = container.height;
  const safeRatio = ratio > 0 && Number.isFinite(ratio) ? ratio : 3 / 4;
  let w = aw;
  let h = ah;
  if (aw / ah > safeRatio) {
    h = ah;
    w = h * safeRatio;
  } else {
    w = aw;
    h = w / safeRatio;
  }
  const left = container.left + (container.width - w) / 2;
  const top = container.top + (container.height - h) / 2;
  return new DOMRect(left, top, w, h);
}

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
      window.setTimeout(() => setCopied(false), 1500);
    }
  };

  return (
    <div
      className={
        muted
          ? "border border-line bg-g0/80 p-3.5"
          : "border border-line bg-g2/80 p-4"
      }
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-fg">{title}</span>
          <span className="border border-line bg-g0 px-1.5 py-0.5 font-interface text-[11px] tracking-wider text-muted uppercase">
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
            {copied ? <Check className="size-3.5 text-accent" /> : <Copy className="size-3.5" />}
            {copied ? "已复制" : "复制"}
          </Button>
        )}
      </div>
      {content.trim() ? (
        <p className="whitespace-pre-wrap break-words font-sans text-[12.5px] leading-relaxed text-fg select-all">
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
  items,
  sourceRect,
  getCardRect,
  onOpenChange,
  onSelectItem,
  onOverlayActiveChange,
  onHiddenCoverChange,
  onLanded,
  onRestoreFocus,
  onCopy,
  onTagClick,
  onEdit,
  onDeleted,
}: {
  item: PromptItemDTO | null;
  open: boolean;
  items?: PromptItemDTO[];
  sourceRect?: DOMRect | null;
  getCardRect?: (id: string, atRest?: boolean) => DOMRect | null;
  onOpenChange: (open: boolean) => void;
  onSelectItem?: (item: PromptItemDTO) => void;
  onOverlayActiveChange?: (active: boolean) => void;
  onHiddenCoverChange?: (id: string | null) => void;
  onLanded?: (id: string) => void;
  onRestoreFocus: (id: string) => void;
  onCopy: (item: PromptItemDTO, lang: CopyLang) => Promise<boolean>;
  onTagClick: (tag: string) => void;
  onEdit: (item: PromptItemDTO) => void;
  onDeleted: (id: string) => void;
}) {
  const router = useRouter();
  const prefersReduced = useReducedMotion();
  const { user } = useAuth();
  const { showNsfw, setShowNsfw } = useNsfw();

  const [phase, setPhase] = React.useState<Phase>("idle");
  const [cachedItem, setCachedItem] = React.useState<PromptItemDTO | null>(null);
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const [collectionPickerOpen, setCollectionPickerOpen] = React.useState(false);
  const [activeMediaId, setActiveMediaId] = React.useState<string | null>(null);
  const [stageImageReady, setStageImageReady] = React.useState(false);
  const [flightActive, setFlightActive] = React.useState(false);
  const [switching, setSwitching] = React.useState(false);
  const [panelElement, setPanelElement] = React.useState<HTMLDivElement | null>(null);

  const stageRef = React.useRef<HTMLDivElement>(null);
  const detailGridRef = React.useRef<HTMLDivElement>(null);
  const deleteButtonRef = React.useRef<HTMLButtonElement>(null);
  const deletePendingRef = React.useRef(false);
  const detailCols = usePersistedColumnWeights("refbox.detailCols", [1.15, 1], 0.45);
  const animTokenRef = React.useRef(0);
  const startedOpeningRef = React.useRef(-1);
  const phaseRef = React.useRef<Phase>("idle");
  const openerIdRef = React.useRef<string | null>(null);
  const nextItemIdRef = React.useRef<string | null>(null);
  const backdropPressedRef = React.useRef(false);
  const panAllowedRef = React.useRef(false);
  const panStartYRef = React.useRef(0);

  const backdropOpacity = useMotionValue(0);
  const panelOpacity = useMotionValue(0);
  const panelClip = useMotionValue("none");
  const dragY = useMotionValue(0);
  const dragScale = useTransform(dragY, [-240, 0, 240], [0.92, 1, 0.92]);
  const dragBackdropFactor = useTransform(dragY, [-260, 0, 260], [0.25, 1, 0.25]);
  const combinedBackdropOpacity = useTransform(() => backdropOpacity.get() * dragBackdropFactor.get());

  const flyLeft = useMotionValue(0);
  const flyTop = useMotionValue(0);
  const flyWidth = useMotionValue(0);
  const flyHeight = useMotionValue(0);
  const flyOpacity = useMotionValue(0);
  const flyScale = useMotionValue(1);

  const switchX = useMotionValue(0);
  const switchOpacity = useMotionValue(1);
  const stageSwitchX = useTransform(switchX, (x) => x * 0.9);
  const detailsOpacity = useMotionValue(1);
  const rightOpacity = useTransform(() => switchOpacity.get() * detailsOpacity.get());

  const updatePhase = React.useCallback((next: Phase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const item = phase === "closing" ? cachedItem ?? propItem : propItem ?? cachedItem;
  const thumbSrc = item ? coverThumbUrl(item) : null;
  const isHiddenNsfw = item ? !showNsfw && isPromptNsfw(item) : false;
  const allMedia = React.useMemo(() => item ? [
    ...(item.coverMedia ? [item.coverMedia] : []),
    ...item.extraMedia.filter((media) => media.id !== item.coverMedia?.id),
  ] : [], [item]);
  const currentMedia = allMedia.find((media) => media.id === activeMediaId) ?? item?.coverMedia;
  const imgUrl = item ? currentMedia?.url || coverOriginalUrl(item) || thumbSrc : null;

  const setFlightRect = React.useCallback((rect: DOMRect) => {
    flyLeft.jump(rect.left);
    flyTop.jump(rect.top);
    flyWidth.jump(rect.width);
    flyHeight.jump(rect.height);
    flyScale.jump(1);
  }, [flyHeight, flyLeft, flyScale, flyTop, flyWidth]);

  const finishClose = React.useCallback(
    (cardId: string | null, landedInViewport: boolean, token: number) => {
      if (animTokenRef.current !== token) return;
      flyOpacity.jump(0);
      setFlightActive(false);
      setConfirmOpen(false);
      onHiddenCoverChange?.(null);
      if (landedInViewport && cardId) onLanded?.(cardId);
      updatePhase("idle");
      setCachedItem(null);
    },
    [flyOpacity, onHiddenCoverChange, onLanded, updatePhase]
  );

  const startClosing = React.useCallback(() => {
    if (phaseRef.current === "idle" || phaseRef.current === "closing") return;
    const closingId = item?.id ?? null;
    const wasOpening = phaseRef.current === "opening";
    const token = ++animTokenRef.current;
    nextItemIdRef.current = null;
    panAllowedRef.current = false;
    switchX.stop();
    switchOpacity.stop();
    panelClip.stop();
    dragY.stop();
    if (panelElement?.contains(document.activeElement)) {
      panelElement.focus({ preventScroll: true });
    }

    updatePhase("closing");
    onOverlayActiveChange?.(false);
    animate(detailsOpacity, 0, { duration: 0.1 });

    const liveDest = closingId && !prefersReduced ? getCardRect?.(closingId, true) ?? null : null;
    const canLand = isRectVisibleInViewport(liveDest);
    const stage = stageRef.current;
    const canFly = !prefersReduced && item && thumbSrc && !isHiddenNsfw &&
      (wasOpening ? flyWidth.get() > 0 : stage);

    if (!canFly) {
      const duration = prefersReduced ? 0.15 : 0.18;
      Promise.all([
        animate(backdropOpacity, 0, { duration: prefersReduced ? 0.15 : 0.2, ease: EASE_EXIT }).finished,
        animate(panelOpacity, 0, { duration, ease: EASE_EXIT }).finished,
        animate(dragY, prefersReduced || canLand ? 0 : 12, { duration, ease: EASE_EXIT }).finished,
      ]).then(() => finishClose(closingId, canLand, token));
      return;
    }

    if (!wasOpening && stage && item) {
      const ratio = currentMedia?.width && currentMedia.height
        ? currentMedia.width / currentMedia.height
        : itemRatio(item);
      setFlightRect(computeFittedRect(stage.getBoundingClientRect(), ratio));
    }
    flyOpacity.jump(1);
    setFlightActive(true);
    setStageImageReady(false);

    const fade = [
      animate(backdropOpacity, 0, { duration: 0.24, ease: EASE_EXIT }).finished,
      animate(panelOpacity, 0, { duration: 0.16, ease: EASE_EXIT }).finished,
    ];
    if (canLand && liveDest) {
      Promise.all([
        ...fade,
        animate(flyLeft, liveDest.left, SPRING_FLY_CLOSE).finished,
        animate(flyTop, liveDest.top, SPRING_FLY_CLOSE).finished,
        animate(flyWidth, liveDest.width, SPRING_FLY_CLOSE).finished,
        animate(flyHeight, liveDest.height, SPRING_FLY_CLOSE).finished,
        animate(flyScale, 1, SPRING_FLY_CLOSE).finished,
      ]).then(() => finishClose(closingId, true, token));
    } else {
      flyLeft.stop();
      flyWidth.stop();
      flyHeight.stop();
      const targetTop = liveDest && liveDest.bottom <= 0
        ? -Math.max(120, flyHeight.get() * 0.6)
        : window.innerHeight - 24;
      Promise.all([
        ...fade,
        animate(flyTop, targetTop, { duration: 0.24, ease: EASE_EXIT }).finished,
        animate(flyOpacity, 0, { duration: 0.22, ease: EASE_EXIT }).finished,
        animate(flyScale, 0.9, { duration: 0.24, ease: EASE_EXIT }).finished,
      ]).then(() => finishClose(closingId, false, token));
    }
  }, [
    backdropOpacity, currentMedia, detailsOpacity, dragY, finishClose, flyHeight, flyLeft,
    flyOpacity, flyScale, flyTop, flyWidth, getCardRect, isHiddenNsfw, item, onOverlayActiveChange,
    panelClip, panelElement, panelOpacity, prefersReduced, setFlightRect, switchOpacity, switchX, thumbSrc,
    updatePhase,
  ]);

  const requestClose = React.useCallback(() => {
    if (phaseRef.current === "closing" || phaseRef.current === "idle") return;
    onOpenChange(false);
    startClosing();
  }, [onOpenChange, startClosing]);

  React.useLayoutEffect(() => {
    if (!open || !propItem) {
      startClosing();
      return;
    }
    if (phase === "closing") return;
    setCachedItem(propItem);
    if (phaseRef.current !== "idle") return;

    ++animTokenRef.current;
    openerIdRef.current = propItem.id;
    backdropOpacity.jump(0);
    panelOpacity.jump(0);
    panelClip.jump("none");
    dragY.jump(0);
    flyOpacity.jump(0);
    flyWidth.jump(0);
    switchX.jump(0);
    switchOpacity.jump(1);
    detailsOpacity.jump(1);
    setSwitching(false);
    setActiveMediaId(null);
    setStageImageReady(Boolean(prefersReduced));
    setFlightActive(false);
    onOverlayActiveChange?.(true);
    updatePhase("opening");
  }, [
    backdropOpacity, detailsOpacity, dragY, flyOpacity, flyWidth, onOverlayActiveChange, open,
    panelClip, panelOpacity, phase, prefersReduced, propItem, startClosing, switchOpacity, switchX, updatePhase,
  ]);

  // The portal can commit after its parent. Measure only once the panel ref has been attached.
  React.useLayoutEffect(() => {
    const token = animTokenRef.current;
    if (phaseRef.current !== "opening" || !panelElement || !item || startedOpeningRef.current === token) return;
    startedOpeningRef.current = token;

    const panelRect = panelElement.getBoundingClientRect();
    const origin = clampRectToViewport(sourceRect ?? getCardRect?.(item.id));
    const stageRect = stageRef.current?.getBoundingClientRect();
    const canMeasurePanel = panelRect.width > 0 && panelRect.height > 0;

    if (prefersReduced || !canMeasurePanel) {
      setStageImageReady(true);
      animate(backdropOpacity, 1, { duration: 0.15, ease: EASE_INDUSTRIAL });
      animate(panelOpacity, 1, { duration: 0.15, ease: EASE_INDUSTRIAL }).finished.then(() => {
        if (animTokenRef.current === token) updatePhase("open");
      });
      return;
    }

    const top = origin ? Math.max(0, origin.top - panelRect.top) : panelRect.height * 0.04;
    const right = origin ? Math.max(0, panelRect.right - origin.right) : panelRect.width * 0.04;
    const bottom = origin ? Math.max(0, panelRect.bottom - origin.bottom) : panelRect.height * 0.04;
    const left = origin ? Math.max(0, origin.left - panelRect.left) : panelRect.width * 0.04;
    panelClip.jump(`inset(${top}px ${right}px ${bottom}px ${left}px)`);
    panelOpacity.jump(0.45);
    const animations = [
      animate(backdropOpacity, 1, { duration: 0.3, ease: EASE_INDUSTRIAL }).finished,
      animate(panelOpacity, 1, { duration: 0.24, ease: EASE_INDUSTRIAL }).finished,
      animate(panelClip, "inset(0px 0px 0px 0px)", SPRING_FLY).finished,
    ];
    const hasFlight = origin && stageRect?.width && stageRect.height && thumbSrc && !isHiddenNsfw;
    if (hasFlight && origin && stageRect) {
      const dest = computeFittedRect(stageRect, itemRatio(item));
      setFlightRect(origin);
      flyOpacity.jump(1);
      setFlightActive(true);
      onHiddenCoverChange?.(item.id);
      animations.push(
        animate(flyLeft, dest.left, SPRING_FLY).finished,
        animate(flyTop, dest.top, SPRING_FLY).finished,
        animate(flyWidth, dest.width, SPRING_FLY).finished,
        animate(flyHeight, dest.height, SPRING_FLY).finished
      );
    } else {
      setStageImageReady(true);
    }

    Promise.all(animations).then(() => {
      if (animTokenRef.current !== token) return;
      panelClip.jump("none");
      setStageImageReady(true);
      updatePhase("open");
      if (hasFlight) {
        animate(flyOpacity, 0, { duration: 0.14, ease: EASE_INDUSTRIAL }).finished.then(() => {
          if (animTokenRef.current === token) setFlightActive(false);
        });
      }
    });
  }, [
    backdropOpacity, flyHeight, flyLeft, flyOpacity, flyTop, flyWidth, getCardRect, isHiddenNsfw,
    item, onHiddenCoverChange, panelClip, panelElement, panelOpacity, phase, prefersReduced,
    setFlightRect, sourceRect, thumbSrc, updatePhase,
  ]);

  React.useEffect(() => () => {
    ++animTokenRef.current;
  }, []);

  const currentIndex = React.useMemo(
    () => items && item ? items.findIndex((entry) => entry.id === item.id) : -1,
    [items, item]
  );
  const canPrev = currentIndex > 0;
  const canNext = Boolean(items && currentIndex >= 0 && currentIndex < items.length - 1);

  const goToSibling = (direction: -1 | 1) => {
    if (phaseRef.current !== "open" || nextItemIdRef.current || confirmOpen || currentIndex < 0) return;
    const next = items?.[currentIndex + direction];
    if (!next || !onSelectItem) return;

    const token = ++animTokenRef.current;
    nextItemIdRef.current = next.id;
    panelElement?.focus({ preventScroll: true });
    panAllowedRef.current = false;
    animate(dragY, 0, SPRING_SOFT);
    setSwitching(true);
    setFlightActive(false);
    const duration = prefersReduced ? 0.2 : 0.12;
    Promise.all([
      animate(switchOpacity, 0, { duration, ease: EASE_INDUSTRIAL }).finished,
      animate(switchX, prefersReduced ? 0 : -direction * 20, { duration, ease: EASE_INDUSTRIAL }).finished,
    ]).then(() => {
      if (animTokenRef.current !== token) return;
      switchX.jump(prefersReduced ? 0 : direction * 20);
      setActiveMediaId(null);
      onSelectItem(next);
    });
  };

  React.useLayoutEffect(() => {
    if (!item || nextItemIdRef.current !== item.id) return;
    nextItemIdRef.current = null;
    setSwitching(false);
    if (!prefersReduced) onHiddenCoverChange?.(thumbSrc && !isHiddenNsfw ? item.id : null);
    animate(switchOpacity, 1, { duration: 0.2, ease: EASE_INDUSTRIAL });
    animate(switchX, 0, { duration: 0.2, ease: EASE_INDUSTRIAL });
  }, [isHiddenNsfw, item, onHiddenCoverChange, prefersReduced, switchOpacity, switchX, thumbSrc]);

  if (phase === "idle" || !item) return null;

  const handleDelete = async () => {
    deletePendingRef.current = true;
    try {
      await api(`/api/prompts/${item.id}`, { method: "DELETE" });
      toast.success("已删除参考卡片");
      onDeleted(item.id);
      requestClose();
    } catch (err) {
      toast.error(errorMessage(err, "删除失败"));
      throw err;
    } finally {
      deletePendingRef.current = false;
    }
  };

  const isClosing = phase === "closing";
  const canInteract = phase === "open" && !switching && !confirmOpen;

  return (
    <Dialog open onOpenChange={(next) => !next && !confirmOpen && requestClose()}>
      <DialogPortal>
        <DialogPrimitive.Overlay asChild>
          <motion.div
            aria-hidden="true"
            style={{ opacity: combinedBackdropOpacity }}
            className={cn("fixed inset-0 z-50 bg-black/70", !prefersReduced && "backdrop-blur-[8px]")}
          />
        </DialogPrimitive.Overlay>
        <DialogPrimitive.Content
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-3 outline-none sm:p-4"
          onEscapeKeyDown={(event) => {
            if (collectionPickerOpen) {
              event.preventDefault();
              setCollectionPickerOpen(false);
              return;
            }
            // Escape can reach this layer before the confirmation portal registers its own handler.
            if (!confirmOpen) return;
            event.preventDefault();
            if (!deletePendingRef.current) setConfirmOpen(false);
          }}
          onOpenAutoFocus={(event) => {
            const panel = event.currentTarget instanceof HTMLElement
              ? event.currentTarget.querySelector<HTMLElement>("[data-reference-panel]")
              : null;
            if (panel) {
              event.preventDefault();
              panel.focus({ preventScroll: true });
            }
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const openerId = openerIdRef.current;
            if (openerId) onRestoreFocus(openerId);
          }}
          onPointerDown={(event) => {
            backdropPressedRef.current = event.button === 0 && event.target === event.currentTarget;
          }}
          onClick={(event) => {
            if (backdropPressedRef.current && event.target === event.currentTarget && !confirmOpen && !collectionPickerOpen) requestClose();
            backdropPressedRef.current = false;
          }}
          onKeyDown={(event) => {
            if (!canInteract || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
            if ((event.target as HTMLElement).closest("input, textarea, select, [contenteditable]")) return;
            if (event.key === "ArrowLeft" && canPrev) {
              event.preventDefault();
              goToSibling(-1);
            } else if (event.key === "ArrowRight" && canNext) {
              event.preventDefault();
              goToSibling(1);
            }
          }}
        >
          <DialogTitle className="sr-only">{isHiddenNsfw ? "NSFW 内容已隐藏" : item.title}</DialogTitle>
          <DialogDescription className="sr-only">参考详情、提示词与标签</DialogDescription>

          {flightActive && thumbSrc && !isHiddenNsfw && !prefersReduced && (
            <ReferenceCoverFlight
              key={thumbSrc}
              src={thumbSrc}
              ratio={itemRatio(item)}
              left={flyLeft}
              top={flyTop}
              width={flyWidth}
              height={flyHeight}
              opacity={flyOpacity}
              scale={flyScale}
            />
          )}

          {/* Main Detail Panel */}
          <motion.div
            ref={setPanelElement}
            data-reference-panel=""
            tabIndex={-1}
            style={{
              opacity: panelOpacity,
              clipPath: prefersReduced ? undefined : panelClip,
              y: prefersReduced ? 0 : dragY,
              scale: prefersReduced ? 1 : dragScale,
            }}
            className={cn(
              "swiss-glass relative z-[55] flex max-h-[calc(100dvh-2rem)] w-full flex-col overflow-hidden rounded-none border border-line text-fg outline-none",
              isHiddenNsfw ? "max-w-lg" : "h-[min(88dvh,820px)] max-w-6xl"
            )}
          >
            {/* Close button */}
            <button
              type="button"
              onClick={requestClose}
              className="group absolute right-0 top-0 z-20 inline-flex size-11 items-center justify-center border-b border-l border-line bg-g0/90 text-muted transition-[color,background-color] duration-150 ease-[var(--ease-press)] hover:bg-g2 hover:text-fg focus-visible:outline-1 focus-visible:outline-accent"
            >
              <X className="size-4 transition-transform duration-150 ease-[var(--ease-out-expo)] group-hover:scale-110 group-active:scale-95" />
              <span className="sr-only">关闭</span>
            </button>

            {isHiddenNsfw ? (
              <div className="flex flex-col items-center gap-4 bg-g1/90 px-8 py-12 text-center">
                <div className="flex size-12 items-center justify-center border border-danger/60 bg-g0 text-danger">
                  <EyeOff className="size-5" />
                </div>
                <div className="space-y-1.5">
                  <h3 className="text-base font-semibold text-fg">NSFW 内容已隐藏</h3>
                  <p className="text-xs leading-relaxed text-muted">
                    当前全局 NSFW 开关已关闭，该参考的图片、细节提示词与相关标签均已隐藏。
                  </p>
                </div>
                <div className="flex items-center gap-2 pt-2">
                  <Button type="button" variant="ghost" size="sm" onClick={requestClose}>
                    关闭
                  </Button>
                  <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    onClick={() => setShowNsfw(true)}
                  >
                    开启 NSFW 显示并查看
                  </Button>
                </div>
              </div>
            ) : (
              <div
                ref={detailGridRef}
                inert={switching || isClosing}
                className="relative grid h-full min-h-0 grid-cols-1 lg:[grid-template-columns:var(--detail-cols)]"
                style={{ "--detail-cols": detailCols.templateColumns } as React.CSSProperties}
              >
                <ResizeHandle
                  axis="x"
                  edge="column"
                  style={{ left: `${detailCols.dividerPercents[0]}%` }}
                  onDelta={(d) =>
                    detailCols.adjustDivider(0, d, detailGridRef.current?.clientWidth ?? 0)
                  }
                  onReset={detailCols.reset}
                  className="hidden lg:block"
                />

                {/* Left visual showcase (drag down/up to dismiss) */}
                <div className="relative flex min-h-[260px] flex-col justify-between overflow-hidden border-b border-line bg-g0/85 lg:border-b-0 lg:border-r">
                  <motion.div
                    ref={stageRef}
                    onPointerDownCapture={(event) => {
                      if (!event.isPrimary || event.button !== 0) return;
                      panAllowedRef.current = canInteract && !prefersReduced &&
                        !(event.target as Element).closest("button, a, input, [role='button']");
                      if (panAllowedRef.current) {
                        dragY.stop();
                        panStartYRef.current = dragY.get();
                      }
                    }}
                    onPan={(_, info) => {
                      if (panAllowedRef.current) dragY.set(panStartYRef.current + info.offset.y);
                    }}
                    onPanEnd={(event, info) => {
                      if (!panAllowedRef.current) return;
                      panAllowedRef.current = false;
                      if (event.type !== "pointercancel" &&
                          (Math.abs(info.offset.y) > 90 || Math.abs(info.velocity.y) > 500)) {
                        requestClose();
                      } else {
                        animate(dragY, 0, { ...SPRING_SOFT, velocity: info.velocity.y });
                      }
                    }}
                    className={cn(
                      "swiss-checker relative flex flex-1 items-center justify-center overflow-hidden p-4 sm:p-6",
                      !prefersReduced && "touch-pan-x"
                    )}
                  >
                    <motion.div
                      className="absolute inset-0 flex items-center justify-center"
                      style={{ x: stageSwitchX, opacity: switchOpacity }}
                    >
                      {imgUrl ? (
                        <AnimatePresence key={item.id} mode="popLayout" initial={false}>
                          <motion.div
                            key={imgUrl}
                            initial={
                              phase === "open" && !prefersReduced
                                ? { opacity: 0, x: 18 }
                                : false
                            }
                            animate={{
                              opacity: stageImageReady || prefersReduced ? 1 : 0,
                              x: 0,
                            }}
                            exit={
                              !prefersReduced
                                ? { opacity: 0, x: -18, transition: { duration: 0.14 } }
                                : { opacity: 0 }
                            }
                            transition={{ duration: 0.2, ease: EASE_INDUSTRIAL }}
                            className="absolute inset-0"
                          >
                            <LoadingImage
                              src={imgUrl}
                              alt={item.title}
                              className="absolute inset-0"
                            />
                          </motion.div>
                        </AnimatePresence>
                      ) : (
                        <div className="flex flex-col items-center gap-2 text-muted">
                          <Layers className="size-8 opacity-40" />
                          <span className="swiss-mono">纯提示词参考（无封面图）</span>
                        </div>
                      )}

                    </motion.div>

                    {/* Prev / Next item navigation buttons */}
                    {items && items.length > 1 && (
                      <>
                        {canPrev && (
                          <button
                            type="button"
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={() => goToSibling(-1)}
                            aria-disabled={!canInteract}
                            aria-label="上一张参考"
                            className="absolute left-3 top-1/2 z-10 inline-flex size-8 -translate-y-1/2 items-center justify-center border border-line bg-g0/85 text-muted backdrop-blur-sm transition-colors hover:border-accent hover:text-accent"
                          >
                            <ChevronLeft className="size-4" />
                          </button>
                        )}
                        {canNext && (
                          <button
                            type="button"
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={() => goToSibling(1)}
                            aria-disabled={!canInteract}
                            aria-label="下一张参考"
                            className="absolute right-3 top-1/2 z-10 inline-flex size-8 -translate-y-1/2 items-center justify-center border border-line bg-g0/85 text-muted backdrop-blur-sm transition-colors hover:border-accent hover:text-accent"
                          >
                            <ChevronRight className="size-4" />
                          </button>
                        )}
                      </>
                    )}

                    {imgUrl && (
                      <a
                        href={imgUrl}
                        target="_blank"
                        rel="noreferrer"
                        onPointerDown={(e) => e.stopPropagation()}
                        className="absolute bottom-3 right-3 z-10 inline-flex size-8 items-center justify-center border border-line bg-g0/90 text-fg transition-colors hover:border-accent hover:text-accent"
                        title="在新标签页查看原图"
                      >
                        <Maximize2 className="size-3.5" />
                      </a>
                    )}
                  </motion.div>

                  {/* Extra media strip */}
                  {allMedia.length > 1 && (
                    <div className="flex gap-2 overflow-x-auto border-t border-line bg-g1/90 px-4 py-2.5">
                      {allMedia.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setActiveMediaId(m.id)}
                          className={
                            m.id === (currentMedia?.id ?? item.coverMediaId)
                              ? "size-12 shrink-0 overflow-hidden border-2 border-accent"
                              : "size-12 shrink-0 overflow-hidden border border-line opacity-60 hover:opacity-100"
                          }
                        >
                          <LoadingImage
                            src={m.thumbUrl}
                            alt=""
                            imageClassName="object-cover"
                            compact
                            retry={false}
                          />
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Metadata footer */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-g1/90 px-5 py-3 text-xs text-muted">
                    <div className="flex items-center gap-2">
                      <UserAvatar
                        name={item.author.displayName || item.author.username}
                        className="size-6 text-[11px]"
                      />
                      <span className="text-fg">
                        {item.author.displayName || item.author.username}
                      </span>
                      <span>·</span>
                      <span className="font-mono text-[11px]">{formatDate(item.createdAt)}</span>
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
                <motion.div
                  key={item.id}
                  style={{ opacity: rightOpacity, x: switchX }}
                  className="flex min-h-0 flex-col bg-g1/75"
                >
                  {/* Header */}
                  <motion.div
                    initial={prefersReduced ? false : { opacity: 0, y: 12 }}
                    animate={
                      isClosing
                        ? { opacity: 0, y: 0, transition: { duration: 0.1 } }
                        : {
                            opacity: 1,
                            y: 0,
                            transition: { duration: 0.26, delay: 0.04, ease: EASE_INDUSTRIAL },
                          }
                    }
                    className="border-b border-line bg-g0/85 px-6 pb-4 pt-5 pr-14"
                  >
                    <div className="mb-2.5 flex flex-wrap items-center gap-1.5">
                      <CategoryPill category={item.category} />
                      <VisibilityBadge visibility={item.visibility} showPublic />
                      {item.isFeatured && <FeaturedBadge />}
                      {item.isNsfw && <NsfwBadge />}
                      <Badge variant="muted" size="sm" className="ml-auto tabular-nums">
                        <Copy />
                        已复制 {item.copyCount}
                      </Badge>
                    </div>
                    <h2 className="text-lg font-bold leading-snug tracking-[-0.01em] text-fg">
                      {item.title}
                    </h2>
                  </motion.div>

                  {/* Scrollable Body */}
                  <div className="flex flex-1 flex-col gap-3.5 overflow-y-auto px-6 py-5">
                    <motion.div
                      initial={prefersReduced ? false : { opacity: 0, y: 12 }}
                      animate={
                        isClosing
                          ? { opacity: 0, y: 0, transition: { duration: 0.1 } }
                          : {
                              opacity: 1,
                              y: 0,
                              transition: { duration: 0.26, delay: 0.09, ease: EASE_INDUSTRIAL },
                            }
                      }
                      className="flex flex-col gap-3.5"
                    >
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
                    </motion.div>

                    {(item.externalCredit || item.notes.trim() || item.tags.length > 0) && (
                      <motion.div
                        initial={prefersReduced ? false : { opacity: 0, y: 12 }}
                        animate={
                          isClosing
                            ? { opacity: 0, y: 0, transition: { duration: 0.1 } }
                            : {
                                opacity: 1,
                                y: 0,
                                transition: { duration: 0.26, delay: 0.14, ease: EASE_INDUSTRIAL },
                              }
                        }
                        className="flex flex-col gap-3.5"
                      >
                        {item.externalCredit && (
                          <div className="border border-line bg-g0/80 p-3.5 text-sm">
                            <a
                              href={item.externalCredit.originalUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-accent underline underline-offset-4"
                            >
                              {item.externalCredit.collection} · 查看原作
                            </a>
                            <p className="mt-1 font-mono text-[11px] text-muted">
                              {[item.externalCredit.creator, item.externalCredit.license]
                                .filter(Boolean)
                                .join(" · ")}
                            </p>
                          </div>
                        )}

                        {item.notes.trim() && (
                          <div className="border border-line bg-g0/80 p-3.5">
                            <div className="swiss-mono mb-1.5">创作笔记 Notes</div>
                            <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-fg">
                              {item.notes}
                            </p>
                            {item.notes.includes("搬运自 PoseWear (https://posewear.pages.dev/)") && (
                              <a
                                href="https://posewear.pages.dev/"
                                target="_blank"
                                rel="noopener noreferrer"
                                className="mt-2 inline-block text-sm text-muted underline underline-offset-4 hover:text-fg"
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
                                  requestClose();
                                }}
                                className="inline-flex h-7 items-center gap-1 border border-line bg-g0 px-2.5 font-mono text-[11px] text-muted transition-colors hover:border-accent hover:text-accent"
                              >
                                <Hash className="size-3 opacity-60" />
                                {t.name}
                              </button>
                            ))}
                          </div>
                        )}
                      </motion.div>
                    )}
                  </div>

                  {/* Footer Actions */}
                  <motion.div
                    initial={prefersReduced ? false : { opacity: 0, y: 12 }}
                    animate={
                      isClosing
                        ? { opacity: 0, y: 0, transition: { duration: 0.1 } }
                        : {
                            opacity: 1,
                            y: 0,
                            transition: { duration: 0.26, delay: 0.18, ease: EASE_INDUSTRIAL },
                          }
                    }
                    className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-g0/85 px-6 py-3.5"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        variant="accent"
                        size="sm"
                        onClick={() => {
                          openerIdRef.current = null;
                          requestClose();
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
                            openerIdRef.current = null;
                            requestClose();
                            router.push(
                              `/workbench?loadPromptId=${encodeURIComponent(item.id)}&mode=edit`
                            );
                          }}
                        >
                          <Sparkles />
                          以此图改图
                        </Button>
                      )}
                      {user && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setCollectionPickerOpen(true)}
                        >
                          <Bookmark />
                          收藏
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
                            openerIdRef.current = null;
                            requestClose();
                            onEdit(item);
                          }}
                        >
                          <Edit3 />
                          编辑
                        </Button>
                        <Button
                          type="button"
                          ref={deleteButtonRef}
                          variant="danger"
                          size="sm"
                          onClick={() => setConfirmOpen(true)}
                        >
                          <Trash2 />
                          删除
                        </Button>
                      </div>
                    )}
                  </motion.div>
                </motion.div>
              </div>
            )}
          </motion.div>

        </DialogPrimitive.Content>
      </DialogPortal>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (phaseRef.current === "opening" || phaseRef.current === "open") {
            deleteButtonRef.current?.focus({ preventScroll: true });
          }
        }}
        title="删除参考卡片"
        description={`确定要永久删除「${item.title}」吗？此操作无法撤销。`}
        confirmLabel="确认删除"
        onConfirm={handleDelete}
      />

      <CollectionPickerDialog
        open={collectionPickerOpen}
        promptId={item.id}
        promptTitle={item.title}
        onOpenChange={setCollectionPickerOpen}
      />
    </Dialog>
  );
}
