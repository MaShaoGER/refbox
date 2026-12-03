"use client";

import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import Link from "next/link";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  History,
  ImageOff,
  Maximize2,
  RotateCcw,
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
import { FullScreenLoader, useAuth } from "@/components/auth-provider";
import { formatDate } from "@/components/labels";
import { LoginRequiredGate, SectionHero } from "@/components/studio";
import { useSectionDotFeedback } from "@/components/section-dot-field";
import { ReferenceCoverFlight } from "@/components/gallery/reference-cover-flight";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogDescription, DialogPortal, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, fieldBase } from "@/components/ui/input";
import { LoadingImage } from "@/components/ui/loading-image";
import { ResizeHandle, usePersistedColumnWeights } from "@/components/ui/resizable-panel";
import { Skeleton } from "@/components/ui/skeleton";
import { api, errorMessage } from "@/hooks/api";
import {
  EASE_EXIT,
  EASE_INDUSTRIAL,
  SPRING_FLY,
  SPRING_FLY_CLOSE,
  SPRING_SOFT,
  SPRING_TACTILE,
} from "@/lib/motion";
import { cn } from "@/lib/utils";
import type {
  GenerationHistoryDetail,
  GenerationHistoryGroup,
  GenerationHistoryResponse,
  GenerationHistoryTurn,
} from "@/types/api";

const STATUS = {
  SUCCEEDED: "生成成功",
  FAILED: "生成失败",
  RUNNING: "正在生图",
  PENDING: "等待生成",
} as const;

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
  const safeRatio = ratio > 0 && Number.isFinite(ratio) ? ratio : 1;
  let w = aw;
  let h = ah;
  if (aw / ah > safeRatio) {
    h = ah;
    w = h * safeRatio;
  } else {
    w = aw;
    h = w / safeRatio;
  }
  return new DOMRect(
    container.left + (container.width - w) / 2,
    container.top + (container.height - h) / 2,
    w,
    h
  );
}

function groupRatio(group: GenerationHistoryGroup): number {
  const m = group.cover.outputMedia;
  if (m?.width && m?.height) return m.width / m.height;
  return 1;
}

function useHistoryData<T>(url: string) {
  const [revision, setRevision] = React.useState(0);
  const key = `${revision}:${url}`;
  const [result, setResult] = React.useState<{ key: string; data?: T; error?: string }>();
  React.useEffect(() => {
    const controller = new AbortController();
    api<T>(url, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setResult({ key, data });
      })
      .catch((err) => {
        if (!controller.signal.aborted) setResult({ key, error: errorMessage(err, "加载生图历史失败") });
      });
    return () => controller.abort();
  }, [key, url]);
  return {
    data: result?.key === key ? result.data : undefined,
    error: result?.key === key ? result.error : undefined,
    retry: () => setRevision((value) => value + 1),
  };
}

function dateBoundary(value: string, daysToAdd: number) {
  const date = new Date(`${value}T00:00:00`);
  date.setDate(date.getDate() + daysToAdd);
  return String(date.getTime());
}

export function GenerationHistory() {
  const { user, loading } = useAuth();
  if (loading) return <FullScreenLoader label="加载生图历史…" />;
  if (!user) return <LoginRequiredGate title="请登录后查看生图历史" next="/workbench/history" />;
  return <HistoryView key={user.id} />;
}

function HistoryView() {
  const [page, setPage] = React.useState(1);
  const [from, setFrom] = React.useState("");
  const [to, setTo] = React.useState("");
  const [tag, setTag] = React.useState("");
  const [detailState, setDetailState] = React.useState<{
    group: GenerationHistoryGroup;
    sourceRect: DOMRect | null;
  } | null>(null);
  const [overlayActive, setOverlayActive] = React.useState(false);
  const [hiddenCoverId, setHiddenCoverId] = React.useState<string | null>(null);
  const [caughtId, setCaughtId] = React.useState<string | null>(null);
  const prefersReduced = useReducedMotion();
  const coverElsRef = React.useRef<Map<string, HTMLElement>>(new Map());
  const cardBtnElsRef = React.useRef<Map<string, HTMLButtonElement>>(new Map());
  const catchTimerRef = React.useRef<number | null>(null);

  const params = new URLSearchParams({ page: String(page) });
  if (from) params.set("from", dateBoundary(from, 0));
  if (to) params.set("until", dateBoundary(to, 1));
  if (tag) params.set("tag", tag);
  const { data, error, retry } = useHistoryData<GenerationHistoryResponse>(`/api/ai/history?${params}`);
  const [tagOptions, setTagOptions] = React.useState<GenerationHistoryResponse["tags"]>([]);
  const [dotFeedback, signalDots] = useSectionDotFeedback();
  const loadedFilters = React.useRef<string | null>(null);
  const filterKey = JSON.stringify([from, to, tag]);
  React.useEffect(() => {
    if (!data) return;
    setTagOptions(data.tags);
    if (loadedFilters.current !== null && loadedFilters.current !== filterKey) signalDots("update");
    loadedFilters.current = filterKey;
  }, [data, filterKey, signalDots]);
  const filtered = Boolean(from || to || tag);
  const historyGridRef = React.useRef<HTMLDivElement>(null);
  const historyCols = usePersistedColumnWeights("refbox.historyCols", [1, 1, 1, 1], 0.45);

  const registerCoverRef = React.useCallback((id: string, el: HTMLElement | null) => {
    if (el) coverElsRef.current.set(id, el);
    else coverElsRef.current.delete(id);
  }, []);

  const registerCardBtnRef = React.useCallback((id: string, el: HTMLButtonElement | null) => {
    if (el) cardBtnElsRef.current.set(id, el);
    else cardBtnElsRef.current.delete(id);
  }, []);

  const getCardRect = React.useCallback((id: string, atRest = false): DOMRect | null => {
    const rect = coverElsRef.current.get(id)?.getBoundingClientRect();
    const grid = historyGridRef.current;
    if (!rect || !atRest || !grid) return rect ?? null;
    const scale = Number.parseFloat(getComputedStyle(grid).scale);
    if (!scale || scale === 1) return rect;
    const bounds = grid.getBoundingClientRect();
    const cx = bounds.left + bounds.width / 2;
    const cy = bounds.top + bounds.height / 2;
    return new DOMRect(
      cx + (rect.left - cx) / scale,
      cy + (rect.top - cy) / scale,
      rect.width / scale,
      rect.height / scale
    );
  }, []);

  const handleOpenDetail = React.useCallback(
    (group: GenerationHistoryGroup) => {
      const sourceRect = getCardRect(group.id);
      setDetailState((current) => current ?? { group, sourceRect });
    },
    [getCardRect]
  );

  const handleSelectGroup = React.useCallback((group: GenerationHistoryGroup) => {
    setDetailState((current) => (current ? { ...current, group } : null));
  }, []);

  const handleRestoreFocus = React.useCallback((id: string) => {
    cardBtnElsRef.current.get(id)?.focus({ preventScroll: true });
  }, []);

  const handleCardLanded = React.useCallback((id: string) => {
    if (catchTimerRef.current !== null) window.clearTimeout(catchTimerRef.current);
    setCaughtId(id);
    catchTimerRef.current = window.setTimeout(() => {
      setCaughtId((curr) => (curr === id ? null : curr));
      catchTimerRef.current = null;
    }, 360);
  }, []);

  React.useEffect(() => () => {
    if (catchTimerRef.current !== null) window.clearTimeout(catchTimerRef.current);
  }, []);

  const COL_BG = ["bg-g1", "bg-g2", "bg-g3", "bg-g4"] as const;

  return (
    <div className="flex w-full flex-1 flex-col bg-g0">
      <SectionHero
        number="04"
        dotFeedback={dotFeedback}
        eyebrow="History"
        eyebrowZh="生图历史"
        title="回溯与复用每次生成。"
        actions={
          <Button asChild variant="secondary" size="sm">
            <Link href="/workbench"><ArrowLeft /> 生图工作台</Link>
          </Button>
        }
      />

      <div className="flex flex-wrap items-end gap-4 border-b border-line bg-g1 px-6 py-4">
        <Field label="开始日期" htmlFor="history-from">
          <Input id="history-from" type="date" value={from} max={to || undefined}
            onChange={(e) => { setFrom(e.target.value); setPage(1); }} />
        </Field>
        <Field label="结束日期" htmlFor="history-to">
          <Input id="history-to" type="date" value={to} min={from || undefined}
            onChange={(e) => { setTo(e.target.value); setPage(1); }} />
        </Field>
        <Field label="入库标签" htmlFor="history-tag">
          <select id="history-tag" value={tag} className={cn(fieldBase, "h-10 min-w-36 px-3")}
            onChange={(e) => { setTag(e.target.value); setPage(1); }}>
            <option value="">全部标签</option>
            {tagOptions.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </select>
        </Field>
        {filtered && (
          <Button variant="ghost" onClick={() => { setFrom(""); setTo(""); setTag(""); setPage(1); }}>
            清除筛选
          </Button>
        )}
        <Button variant="secondary" onClick={retry}><RotateCcw /> 刷新</Button>
      </div>

      {error ? <div className="p-6"><HistoryError message={error} retry={retry} /></div> : !data ? (
        <div className="grid grid-cols-2 gap-0 sm:grid-cols-3 lg:grid-cols-4" aria-label="加载历史">
          {Array.from({ length: 8 }, (_, index) => (
            <div key={index} className="border-r border-b border-line">
              <Skeleton className="aspect-square w-full" />
              <div className={cn("border-t border-line p-4", COL_BG[index % 4])}>
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="mt-2 h-3 w-1/2" />
              </div>
            </div>
          ))}
        </div>
      ) : data.total === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 border-b border-line bg-g1 p-16 text-center text-muted">
          <History className="size-6 text-accent" />
          <p className="text-sm text-fg">{filtered ? "没有符合筛选条件的生图记录" : "还没有生图记录"}</p>
          {!filtered && <Button asChild variant="primary"><Link href="/workbench">开始生图</Link></Button>}
        </div>
      ) : (
        <>
          <motion.div
            ref={historyGridRef}
            animate={
              prefersReduced
                ? undefined
                : { scale: overlayActive ? 0.985 : 1 }
            }
            transition={SPRING_SOFT}
            className="relative grid origin-center grid-cols-2 gap-0 sm:grid-cols-3 lg:[grid-template-columns:var(--hist-cols)]"
            style={{ "--hist-cols": historyCols.templateColumns } as React.CSSProperties}
          >
            {historyCols.dividerPercents.map((pct, i) => (
              <ResizeHandle
                key={`col-${i}`}
                axis="x"
                edge="column"
                style={{ left: `${pct}%` }}
                onDelta={(d) =>
                  historyCols.adjustDivider(i, d, historyGridRef.current?.clientWidth ?? 0)
                }
                onReset={historyCols.reset}
                className="hidden lg:block"
              />
            ))}
            {data.items.map((group, idx) => {
              const isCoverHidden = hiddenCoverId === group.id;
              const isCaught = caughtId === group.id;
              return (
                <motion.button
                  key={group.id}
                  ref={(el) => registerCardBtnRef(group.id, el)}
                  type="button"
                  onClick={() => handleOpenDetail(group)}
                  whileTap={prefersReduced ? undefined : { scale: 0.985 }}
                  animate={
                    isCaught && !prefersReduced
                      ? { scale: [1, 1.02, 1] }
                      : { scale: 1 }
                  }
                  transition={SPRING_TACTILE}
                  className={cn(
                    "group flex min-w-0 flex-col border-r border-b border-line bg-g0 text-left outline-none transition-[outline-color] duration-150 hover:z-10 hover:outline hover:outline-2 hover:outline-accent hover:-outline-offset-2 focus-visible:z-10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent focus-visible:-outline-offset-2",
                    isCaught && "z-10 outline outline-2 outline-accent -outline-offset-2"
                  )}
                >
                  <div
                    ref={(el) => registerCoverRef(group.id, el)}
                    className="relative aspect-square w-full overflow-hidden bg-g2"
                  >
                    <div
                      className={cn(
                        "size-full transition-opacity duration-100",
                        isCoverHidden && "opacity-0"
                      )}
                    >
                      {group.cover.outputMedia ? (
                        <LoadingImage
                          src={group.cover.outputMedia.thumbUrl}
                          alt="生图记录封面"
                          imageClassName="object-cover transition-transform duration-500 ease-[var(--ease-out-expo)] group-hover:scale-[1.06]"
                          loading="lazy"
                          compact
                          retry={false}
                        />
                      ) : <MissingOutput turn={group.cover} />}
                    </div>
                    <div className="swiss-hatch pointer-events-none absolute inset-0" />
                    <span className="absolute top-0 left-0 border-r border-b border-line bg-g0 px-2 py-1 font-mono text-[11px] tabular-nums text-fg transition-colors duration-150 group-hover:border-accent group-hover:bg-accent group-hover:text-black">
                      {String(idx + 1).padStart(4, "0")}
                    </span>
                    <Badge variant="solid" className="absolute bottom-2 right-2">
                      {group.roundCount} 轮
                    </Badge>
                  </div>
                  <div className={cn("flex-1 space-y-1.5 border-t border-line p-4", COL_BG[idx % 4])}>
                    <p className="line-clamp-2 min-h-10 text-sm font-medium text-fg">{group.cover.prompt}</p>
                    <p className="font-mono text-[11px] text-muted">{formatDate(group.updatedAt, true)}</p>
                  </div>
                </motion.button>
              );
            })}
          </motion.div>
          {data.items.length === 0 && <p className="py-8 text-center text-sm text-muted">此页已无记录</p>}
          <div className="border-t border-line bg-g0 px-6 py-4">
            <HistoryPagination page={page} totalPages={data.totalPages} onChange={setPage} />
          </div>
        </>
      )}

      <HistoryGroupModal
        group={detailState?.group ?? null}
        open={Boolean(detailState)}
        items={data?.items}
        sourceRect={detailState?.sourceRect ?? null}
        getCardRect={getCardRect}
        onOpenChange={(open) => { if (!open) setDetailState(null); }}
        onSelectGroup={handleSelectGroup}
        onOverlayActiveChange={setOverlayActive}
        onHiddenCoverChange={setHiddenCoverId}
        onLanded={handleCardLanded}
        onRestoreFocus={handleRestoreFocus}
      />
    </div>
  );
}

function HistoryGroupModal({
  group: propGroup,
  open,
  items,
  sourceRect,
  getCardRect,
  onOpenChange,
  onSelectGroup,
  onOverlayActiveChange,
  onHiddenCoverChange,
  onLanded,
  onRestoreFocus,
}: {
  group: GenerationHistoryGroup | null;
  open: boolean;
  items?: GenerationHistoryGroup[];
  sourceRect?: DOMRect | null;
  getCardRect?: (id: string, atRest?: boolean) => DOMRect | null;
  onOpenChange: (open: boolean) => void;
  onSelectGroup?: (group: GenerationHistoryGroup) => void;
  onOverlayActiveChange?: (active: boolean) => void;
  onHiddenCoverChange?: (id: string | null) => void;
  onLanded?: (id: string) => void;
  onRestoreFocus: (id: string) => void;
}) {
  const prefersReduced = useReducedMotion();
  const [phase, setPhase] = React.useState<Phase>("idle");
  const [cachedGroup, setCachedGroup] = React.useState<GenerationHistoryGroup | null>(null);
  const [panelElement, setPanelElement] = React.useState<HTMLDivElement | null>(null);
  const [flightActive, setFlightActive] = React.useState(false);
  const [stageImageReady, setStageImageReady] = React.useState(false);
  const [page, setPage] = React.useState(1);
  const [previewMedia, setPreviewMedia] = React.useState<{ url: string; round: number } | null>(null);

  const stageRef = React.useRef<HTMLDivElement>(null);
  const animTokenRef = React.useRef(0);
  const startedOpeningRef = React.useRef(-1);
  const phaseRef = React.useRef<Phase>("idle");
  const openerIdRef = React.useRef<string | null>(null);
  const backdropPressedRef = React.useRef(false);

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

  const updatePhase = React.useCallback((next: Phase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const group = phase === "closing" ? cachedGroup ?? propGroup : propGroup ?? cachedGroup;
  const thumbSrc = group?.cover.outputMedia?.thumbUrl ?? null;

  const detailUrl = group ? `/api/ai/history/${encodeURIComponent(group.id)}?page=${page}` : "";
  const { data, error, retry } = useHistoryData<GenerationHistoryDetail>(
    group ? detailUrl : "/api/ai/history/none"
  );

  React.useEffect(() => {
    setPage(1);
    setPreviewMedia(null);
  }, [group?.id]);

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
      onHiddenCoverChange?.(null);
      if (landedInViewport && cardId) onLanded?.(cardId);
      updatePhase("idle");
      setCachedGroup(null);
    },
    [flyOpacity, onHiddenCoverChange, onLanded, updatePhase]
  );

  const startClosing = React.useCallback(() => {
    if (phaseRef.current === "idle" || phaseRef.current === "closing") return;
    const closingId = group?.id ?? null;
    const wasOpening = phaseRef.current === "opening";
    const token = ++animTokenRef.current;
    panelClip.stop();
    dragY.stop();
    setPreviewMedia(null);
    if (panelElement?.contains(document.activeElement)) {
      panelElement.focus({ preventScroll: true });
    }

    updatePhase("closing");
    onOverlayActiveChange?.(false);

    const liveDest = closingId && !prefersReduced ? getCardRect?.(closingId, true) ?? null : null;
    const canLand = isRectVisibleInViewport(liveDest);
    const stage = stageRef.current;
    const canFly = !prefersReduced && group && thumbSrc && (wasOpening ? flyWidth.get() > 0 : stage);

    if (!canFly) {
      const duration = prefersReduced ? 0.15 : 0.18;
      Promise.all([
        animate(backdropOpacity, 0, { duration: prefersReduced ? 0.15 : 0.2, ease: EASE_EXIT }).finished,
        animate(panelOpacity, 0, { duration, ease: EASE_EXIT }).finished,
        animate(dragY, prefersReduced || canLand ? 0 : 12, { duration, ease: EASE_EXIT }).finished,
      ]).then(() => finishClose(closingId, canLand, token));
      return;
    }

    if (!wasOpening && stage && group) {
      setFlightRect(computeFittedRect(stage.getBoundingClientRect(), groupRatio(group)));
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
    backdropOpacity, dragY, finishClose, flyHeight, flyLeft, flyOpacity, flyScale, flyTop,
    flyWidth, getCardRect, group, onOverlayActiveChange, panelClip, panelElement, panelOpacity,
    prefersReduced, setFlightRect, thumbSrc, updatePhase,
  ]);

  const requestClose = React.useCallback(() => {
    if (phaseRef.current === "closing" || phaseRef.current === "idle") return;
    onOpenChange(false);
    startClosing();
  }, [onOpenChange, startClosing]);

  React.useLayoutEffect(() => {
    if (!open || !propGroup) {
      startClosing();
      return;
    }
    if (phase === "closing") return;
    setCachedGroup(propGroup);
    if (phaseRef.current !== "idle") return;

    ++animTokenRef.current;
    openerIdRef.current = propGroup.id;
    backdropOpacity.jump(0);
    panelOpacity.jump(0);
    panelClip.jump("none");
    dragY.jump(0);
    flyOpacity.jump(0);
    flyWidth.jump(0);
    setStageImageReady(Boolean(prefersReduced));
    setFlightActive(false);
    onOverlayActiveChange?.(true);
    updatePhase("opening");
  }, [
    backdropOpacity, dragY, flyOpacity, flyWidth, onOverlayActiveChange, open,
    panelClip, panelOpacity, phase, prefersReduced, propGroup, startClosing, updatePhase,
  ]);

  React.useLayoutEffect(() => {
    const token = animTokenRef.current;
    if (phaseRef.current !== "opening" || !panelElement || !group || startedOpeningRef.current === token) return;
    startedOpeningRef.current = token;

    const panelRect = panelElement.getBoundingClientRect();
    const origin = clampRectToViewport(sourceRect ?? getCardRect?.(group.id));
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
    const hasFlight = Boolean(origin && stageRect?.width && stageRect.height && thumbSrc);
    if (hasFlight && origin && stageRect) {
      const dest = computeFittedRect(stageRect, groupRatio(group));
      setFlightRect(origin);
      flyOpacity.jump(1);
      setFlightActive(true);
      onHiddenCoverChange?.(group.id);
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
    backdropOpacity, flyHeight, flyLeft, flyOpacity, flyTop, flyWidth, getCardRect,
    group, onHiddenCoverChange, panelClip, panelElement, panelOpacity, phase, prefersReduced,
    setFlightRect, sourceRect, thumbSrc, updatePhase,
  ]);

  React.useEffect(() => () => {
    ++animTokenRef.current;
  }, []);

  const currentIndex = React.useMemo(
    () => (items && group ? items.findIndex((entry) => entry.id === group.id) : -1),
    [items, group]
  );
  const canPrev = currentIndex > 0;
  const canNext = Boolean(items && currentIndex >= 0 && currentIndex < items.length - 1);

  if (phase === "idle" || !group) return null;

  return (
    <Dialog open onOpenChange={(next) => { if (!next) requestClose(); }}>
      <DialogPortal forceMount>
        <DialogPrimitive.Overlay forceMount asChild>
          <motion.div
            style={{ opacity: combinedBackdropOpacity }}
            className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md motion-reduce:backdrop-blur-none"
          />
        </DialogPrimitive.Overlay>

        <DialogPrimitive.Content
          forceMount
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-3 outline-none sm:p-4"
          onEscapeKeyDown={(event) => {
            if (previewMedia) {
              event.preventDefault();
              setPreviewMedia(null);
            }
          }}
          onOpenAutoFocus={(event) => {
            const panel = event.currentTarget instanceof HTMLElement
              ? event.currentTarget.querySelector<HTMLElement>("[data-history-panel]")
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
            if (backdropPressedRef.current && event.target === event.currentTarget) requestClose();
            backdropPressedRef.current = false;
          }}
          onKeyDown={(event) => {
            if (phase !== "open" || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
            if (event.key === "ArrowLeft" && canPrev && items && onSelectGroup) {
              event.preventDefault();
              onSelectGroup(items[currentIndex - 1]!);
            } else if (event.key === "ArrowRight" && canNext && items && onSelectGroup) {
              event.preventDefault();
              onSelectGroup(items[currentIndex + 1]!);
            }
          }}
        >
          <DialogTitle className="sr-only">生图记录详情</DialogTitle>
          <DialogDescription className="sr-only">查看生图轮次详情并复原到工作台</DialogDescription>

          {flightActive && thumbSrc && !prefersReduced && (
            <ReferenceCoverFlight
              key={thumbSrc}
              src={thumbSrc}
              ratio={groupRatio(group)}
              left={flyLeft}
              top={flyTop}
              width={flyWidth}
              height={flyHeight}
              opacity={flyOpacity}
              scale={flyScale}
            />
          )}

          <motion.div
            ref={setPanelElement}
            data-history-panel=""
            tabIndex={-1}
            style={{
              opacity: panelOpacity,
              clipPath: prefersReduced ? undefined : panelClip,
              y: prefersReduced ? 0 : dragY,
              scale: prefersReduced ? 1 : dragScale,
            }}
            className="swiss-glass relative z-[55] flex h-[min(88dvh,820px)] max-h-[calc(100dvh-2rem)] w-full max-w-6xl flex-col overflow-hidden rounded-none border border-line text-fg outline-none"
          >
            <button
              type="button"
              onClick={requestClose}
              className="group absolute right-0 top-0 z-20 inline-flex size-11 items-center justify-center border-b border-l border-line bg-g0/90 text-muted transition-[color,background-color] duration-150 ease-[var(--ease-press)] hover:bg-g2 hover:text-fg focus-visible:outline-1 focus-visible:outline-accent"
            >
              <X className="size-4 transition-transform duration-150 ease-[var(--ease-out-expo)] group-hover:scale-110 group-active:scale-95" />
              <span className="sr-only">关闭</span>
            </button>

            <div className="grid h-full min-h-0 grid-cols-1 lg:grid-cols-[minmax(0,40%)_minmax(0,60%)]">
              {/* Left Cover Showcase */}
              <div className="relative flex min-h-[220px] flex-col justify-between overflow-hidden border-b border-line bg-g0/85 lg:border-b-0 lg:border-r">
                <div
                  ref={stageRef}
                  className="swiss-checker relative flex flex-1 items-center justify-center overflow-hidden p-4 sm:p-6"
                >
                  {group.cover.outputMedia ? (
                    <motion.div
                      initial={false}
                      animate={{ opacity: stageImageReady || prefersReduced ? 1 : 0 }}
                      transition={{ duration: 0.2, ease: EASE_INDUSTRIAL }}
                      className="absolute inset-0"
                    >
                      <LoadingImage
                        src={group.cover.outputMedia.url}
                        alt="生图系列封面"
                        imageClassName="object-contain p-3"
                        compact={false}
                      />
                    </motion.div>
                  ) : (
                    <MissingOutput turn={group.cover} />
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-g1 px-4 py-3">
                  <div className="flex items-center gap-2 font-mono text-[11px] text-muted">
                    <span>共 {data?.total ?? group.roundCount} 轮</span>
                    <span>·</span>
                    <span>{formatDate(group.updatedAt, true)}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {items && items.length > 1 && onSelectGroup && (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={!canPrev}
                          onClick={() => canPrev && onSelectGroup(items[currentIndex - 1]!)}
                        >
                          <ChevronLeft className="size-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={!canNext}
                          onClick={() => canNext && onSelectGroup(items[currentIndex + 1]!)}
                        >
                          <ChevronRight className="size-3.5" />
                        </Button>
                      </>
                    )}
                    <Button asChild size="sm" variant="primary">
                      <Link href={`/workbench?restoreJobId=${encodeURIComponent(group.cover.id)}`}>
                        <Wand2 className="size-3.5" />
                        复原到工作台
                      </Link>
                    </Button>
                  </div>
                </div>
              </div>

              {/* Right Round List */}
              <div className="flex min-h-0 flex-col bg-g0">
                <div className="flex items-center justify-between border-b border-line px-5 py-3.5 pr-14">
                  <div>
                    <h3 className="text-sm font-semibold text-fg">生图记录详情</h3>
                    <p className="mt-0.5 text-xs text-muted">
                      选择任意轮次可一键复原完整工作台上下文
                    </p>
                  </div>
                </div>

                <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-5">
                  {error ? (
                    <HistoryError message={error} retry={retry} />
                  ) : !data ? (
                    <Skeleton className="h-48 w-full" />
                  ) : (
                    <>
                      {data.items.map((turn, index) => {
                        const round = (page - 1) * data.pageSize + index + 1;
                        return (
                          <motion.div
                            key={turn.id}
                            initial={prefersReduced ? false : { opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{
                              duration: 0.24,
                              delay: prefersReduced ? 0 : Math.min(index, 8) * 0.035,
                              ease: EASE_INDUSTRIAL,
                            }}
                          >
                            <Card className="grid min-w-0 gap-4 p-3 sm:grid-cols-[minmax(0,170px)_minmax(0,1fr)]">
                              <button
                                type="button"
                                disabled={!turn.outputMedia}
                                onClick={() =>
                                  turn.outputMedia && setPreviewMedia({ url: turn.outputMedia.url, round })
                                }
                                className="group/thumb swiss-checker relative h-44 overflow-hidden border border-line text-left disabled:cursor-default"
                              >
                                {turn.outputMedia ? (
                                  <>
                                    <LoadingImage
                                      src={turn.outputMedia.url}
                                      alt={`第 ${round} 轮成图`}
                                      loading="lazy"
                                      imageClassName="object-cover transition-transform duration-300 ease-[var(--ease-out-expo)] group-hover/thumb:scale-[1.04]"
                                    />
                                    <span className="pointer-events-none absolute right-1.5 bottom-1.5 inline-flex size-7 items-center justify-center border border-line bg-g0/85 text-fg opacity-0 transition-opacity duration-150 group-hover/thumb:opacity-100">
                                      <Maximize2 className="size-3.5" />
                                    </span>
                                  </>
                                ) : (
                                  <MissingOutput turn={turn} />
                                )}
                              </button>
                              <div className="min-w-0 space-y-2 self-center">
                                <div className="flex flex-wrap items-center gap-2 text-xs">
                                  <span className="font-mono font-semibold text-fg">
                                    ROUND {String(round).padStart(2, "0")}
                                  </span>
                                  <Badge variant={turn.status === "FAILED" ? "danger" : "muted"}>
                                    {STATUS[turn.status]}
                                  </Badge>
                                  {turn.parentJobId && (
                                    <Badge size="sm" variant="info">基于 #{turn.parentJobId.slice(0, 6)}</Badge>
                                  )}
                                  {(turn.candidatesCount ?? 0) > 1 && (
                                    <Badge size="sm" variant="amber">{turn.candidatesCount} 候选</Badge>
                                  )}
                                  <span className="font-mono text-[11px] text-muted">
                                    {formatDate(turn.createdAt, true)}
                                  </span>
                                </div>
                                <p className="break-all font-mono text-[11px] text-muted">
                                  {turn.modelId}
                                  {turn.outputMedia?.width && turn.outputMedia?.height
                                    ? ` · ${turn.outputMedia.width}×${turn.outputMedia.height}`
                                    : ""}
                                </p>
                                <p className="max-h-28 overflow-auto whitespace-pre-wrap break-words font-mono text-[12px] text-fg">
                                  {turn.prompt}
                                </p>
                                {turn.negativePrompt && (
                                  <p className="max-h-20 overflow-auto whitespace-pre-wrap break-words font-mono text-xs text-muted">
                                    NEG · {turn.negativePrompt}
                                  </p>
                                )}
                                {turn.errorMessage && (
                                  <p className="break-words text-xs text-danger">{turn.errorMessage}</p>
                                )}
                                <div className="flex flex-wrap items-center gap-2 pt-1">
                                  <Button asChild size="sm" variant="secondary">
                                    <Link href={`/workbench?restoreJobId=${encodeURIComponent(turn.id)}`}>
                                      <Wand2 className="size-3" />
                                      复原本轮
                                    </Link>
                                  </Button>
                                  {turn.outputMedia && (
                                    <a
                                      href={turn.outputMedia.url}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="inline-flex font-mono text-xs text-accent hover:underline"
                                    >
                                      查看原图 ↗
                                    </a>
                                  )}
                                </div>
                              </div>
                            </Card>
                          </motion.div>
                        );
                      })}
                      <HistoryPagination page={page} totalPages={data.totalPages} onChange={setPage} />
                    </>
                  )}
                </div>
              </div>
            </div>
          </motion.div>

          {/* Lightbox preview for individual round image */}
          <AnimatePresence>
            {previewMedia && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18, ease: EASE_INDUSTRIAL }}
                onClick={() => setPreviewMedia(null)}
                className="fixed inset-0 z-[70] flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
              >
                <motion.div
                  initial={prefersReduced ? false : { scale: 0.94, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={prefersReduced ? { opacity: 0 } : { scale: 0.96, opacity: 0 }}
                  transition={SPRING_SOFT}
                  onClick={(e) => e.stopPropagation()}
                  className="relative max-h-[90dvh] max-w-[90vw] border border-line bg-g0 p-2"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={previewMedia.url}
                    alt={`第 ${previewMedia.round} 轮大图`}
                    className="max-h-[82dvh] max-w-[85vw] object-contain"
                  />
                  <div className="mt-2 flex items-center justify-between px-1 font-mono text-xs text-muted">
                    <span>ROUND {String(previewMedia.round).padStart(2, "0")}</span>
                    <button
                      type="button"
                      onClick={() => setPreviewMedia(null)}
                      className="text-fg hover:text-accent"
                    >
                      关闭 [ESC]
                    </button>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>
        </DialogPrimitive.Content>
      </DialogPortal>
    </Dialog>
  );
}

function MissingOutput({ turn }: { turn: GenerationHistoryTurn }) {
  return (
    <div className="flex size-full flex-col items-center justify-center gap-2 p-2 text-center font-mono text-xs text-muted">
      <ImageOff className="size-5" />
      {turn.status === "SUCCEEDED" ? "成图已不可用" : STATUS[turn.status]}
    </div>
  );
}

function HistoryError({ message, retry }: { message: string; retry: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 border border-danger bg-g1 p-3 text-sm text-danger">
      {message}
      <Button size="sm" variant="ghost" onClick={retry}>重试</Button>
    </div>
  );
}

function HistoryPagination({ page, totalPages, onChange }: { page: number; totalPages: number; onChange: (page: number) => void }) {
  if (page === 1 && totalPages < 2) return null;
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="swiss-mono tabular-nums">Page {page} / {totalPages}</span>
      <div className="flex items-center gap-2">
        <Button size="sm" disabled={page <= 1} onClick={() => onChange(page - 1)}><ChevronLeft /> 上一页</Button>
        <Button size="sm" disabled={page >= totalPages} onClick={() => onChange(page + 1)}>下一页 <ChevronRight /></Button>
      </div>
    </div>
  );
}
