"use client";

import * as React from "react";
import type { QuickTagConfigMap, TagDTO } from "@/types/api";
import { cn } from "@/lib/utils";
import { useCategoryCatalog } from "@/components/category-catalog";
import type { CategoryFilter } from "./filter-bar";

const CELL_W = 104;
const CELL_H = 38;
const MIN_VISIBLE_ROWS = 5;
const DEFAULT_VISIBLE_ROWS = 7;
const MAX_VISIBLE_ROWS = 12;
const HEIGHT_STORAGE_KEY = "refbox.tagMatrixRows";
const VIEWPORT_EDGE_PADDING = 2;
const PANEL_CHROME_HEIGHT = 66; // Category row, resize handle, and borders.
const MIN_BAR_LEN = 14;
const FALLOFF_THRESHOLD = 280;
const PAN_PAD = 120;

function heightForRows(rows: number) {
  return rows * CELL_H + VIEWPORT_EDGE_PADDING;
}

function getVisibleRowLimit() {
  const availableHeight = window.innerWidth >= 1024
    ? window.innerHeight - 94 - PANEL_CHROME_HEIGHT
    : Math.floor(window.innerHeight * 0.6) - PANEL_CHROME_HEIGHT;
  const rows = Math.floor((availableHeight - VIEWPORT_EDGE_PADDING) / CELL_H);
  return Math.max(MIN_VISIBLE_ROWS, Math.min(MAX_VISIBLE_ROWS, rows));
}

interface MatrixNode {
  tagId: string;
  name: string;
  count: number;
  isQuick: boolean;
  x: number;
  y: number;
}

function generateSpiralGridOffsets(count: number): Array<{ gx: number; gy: number }> {
  const coords: Array<{ gx: number; gy: number }> = [{ gx: 0, gy: 0 }];
  if (count <= 1) return coords;

  let x = 0;
  let y = 0;
  let stepLen = 1;
  const dirs: Array<[number, number]> = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ];
  let dirIdx = 0;

  while (coords.length < count) {
    for (let repeat = 0; repeat < 2; repeat++) {
      const [dx, dy] = dirs[dirIdx % 4];
      for (let s = 0; s < stepLen; s++) {
        x += dx;
        y += dy;
        coords.push({ gx: x, gy: y });
        if (coords.length >= count) return coords;
      }
      dirIdx++;
    }
    stepLen++;
  }
  return coords;
}

export function TagMatrixPanel({
  category,
  selectedTags,
  counts,
  tags,
  matchingTagCounts,
  quickTagsConfig,
  onSelectCategory,
  onToggleTag,
  onClearTags,
}: {
  category: CategoryFilter;
  selectedTags: string[];
  counts: Record<string, number> | null;
  tags: TagDTO[];
  matchingTagCounts: Record<string, number> | null;
  quickTagsConfig: QuickTagConfigMap;
  onSelectCategory: (cat: CategoryFilter) => void;
  onToggleTag: (tagName: string) => void;
  onClearTags: () => void;
}) {
  const { categories, meta } = useCategoryCatalog();
  const stripRef = React.useRef<HTMLDivElement | null>(null);
  const stripDragRef = React.useRef({ down: false, startX: 0, startScroll: 0, justDragged: false });

  const viewportRef = React.useRef<HTMLDivElement | null>(null);
  const viewportRowRef = React.useRef<HTMLDivElement | null>(null);
  const resizeDragRef = React.useRef<{ pointerId: number; startY: number; startHeight: number } | null>(null);
  const [isResizing, setIsResizing] = React.useState(false);
  const [preferredRows, setPreferredRows] = React.useState(DEFAULT_VISIBLE_ROWS);
  const [rowLimit, setRowLimit] = React.useState(MAX_VISIBLE_ROWS);
  const visibleRows = Math.min(preferredRows, rowLimit);
  const canvasRef = React.useRef<HTMLDivElement | null>(null);
  const edgeLayerRef = React.useRef<HTMLDivElement | null>(null);
  const nodeElsRef = React.useRef<Map<string, HTMLButtonElement>>(new Map());

  const panRef = React.useRef({
    x: 0,
    y: 0,
    minX: 0,
    maxX: 0,
    minY: 0,
    maxY: 0,
    rafId: null as number | null,
    justDragged: false,
  });

  React.useLayoutEffect(() => {
    try {
      const saved = Number(window.localStorage.getItem(HEIGHT_STORAGE_KEY));
      if (Number.isInteger(saved) && saved >= MIN_VISIBLE_ROWS && saved <= MAX_VISIBLE_ROWS) {
        setPreferredRows(saved);
      }
    } catch {
      // Resizing also works when local storage is unavailable.
    }
    const updateRowLimit = () => setRowLimit(getVisibleRowLimit());
    updateRowLimit();
    window.addEventListener("resize", updateRowLimit);
    return () => window.removeEventListener("resize", updateRowLimit);
  }, []);

  const saveVisibleRows = (rows: number) => {
    if (rows === visibleRows) return;
    setPreferredRows(rows);
    try {
      window.localStorage.setItem(HEIGHT_STORAGE_KEY, String(rows));
    } catch {
      // Keep the current height for this page.
    }
  };

  const primaryCategories = React.useMemo(() => {
    const keys = categories.map(({ key }) => key);
    if (counts) {
      for (const k of Object.keys(counts)) {
        if (k !== "ALL" && !keys.includes(k) && counts[k] > 0) {
          keys.push(k);
        }
      }
    }
    if (category !== "ALL" && !keys.includes(category)) {
      keys.push(category);
    }
    return keys.map((key) => ({ value: key, ...meta(key) }));
  }, [categories, meta, counts, category]);

  // Only show secondary tags hitting the current primary category,
  // with configured quick tags placed first (deduplicated) and remaining sorted by count desc.
  const orderedTags = React.useMemo(() => {
    const hittingByLower = new Map<string, TagDTO>();
    for (const t of tags) {
      if (t.name === "PoseWear") continue;
      if ((t.promptCount ?? 0) <= 0) continue;
      const key = t.name.toLowerCase();
      if (!hittingByLower.has(key)) {
        hittingByLower.set(key, t);
      }
    }

    const quickList = quickTagsConfig[category] ?? [];
    const seen = new Set<string>();
    const result: Array<Pick<MatrixNode, "tagId" | "name" | "count" | "isQuick">> = [];

    for (const rawName of quickList) {
      const hit = hittingByLower.get(rawName.toLowerCase());
      if (!hit) continue;
      const lower = hit.name.toLowerCase();
      if (seen.has(lower)) continue;
      seen.add(lower);
      result.push({ tagId: hit.id, name: hit.name, count: hit.promptCount ?? 0, isQuick: true });
    }

    const rest: typeof result = [];
    for (const hit of hittingByLower.values()) {
      const lower = hit.name.toLowerCase();
      if (seen.has(lower)) continue;
      seen.add(lower);
      rest.push({ tagId: hit.id, name: hit.name, count: hit.promptCount ?? 0, isQuick: false });
    }

    rest.sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return a.name.localeCompare(b.name, "zh-CN");
    });

    return result.concat(rest);
  }, [tags, quickTagsConfig, category]);

  // Compute deterministic center-out spiral 2D grid coordinates & canvas dimensions
  const layout = React.useMemo(() => {
    const spiral = generateSpiralGridOffsets(Math.max(orderedTags.length, 9));
    let minGX = -3;
    let maxGX = 3;
    let minGY = -3;
    let maxGY = 3;

    for (let i = 0; i < orderedTags.length; i++) {
      const { gx, gy } = spiral[i];
      if (gx < minGX) minGX = gx;
      if (gx > maxGX) maxGX = gx;
      if (gy < minGY) minGY = gy;
      if (gy > maxGY) maxGY = gy;
    }

    const halfSpanX = Math.max(4, Math.abs(minGX), Math.abs(maxGX)) * CELL_W + 200;
    const halfSpanY = Math.max(4, Math.abs(minGY), Math.abs(maxGY)) * CELL_H + 180;
    const canvasW = Math.max(960, halfSpanX * 2);
    const canvasH = Math.max(720, halfSpanY * 2);
    const cx = canvasW / 2;
    const cy = canvasH / 2;

    const nodes: MatrixNode[] = orderedTags.map((item, i) => {
      const { gx, gy } = spiral[i];
      return { ...item, x: cx + gx * CELL_W, y: cy + gy * CELL_H };
    });

    return { canvasW, canvasH, nodes };
  }, [orderedTags]);

  const selectedSet = React.useMemo(
    () => new Set(selectedTags.map((t) => t.toLowerCase())),
    [selectedTags]
  );

  // Keep latest values in refs for imperative 60fps pan + beacon rendering
  const nodesRef = React.useRef<MatrixNode[]>(layout.nodes);
  const selectedSetRef = React.useRef<Set<string>>(selectedSet);
  const canvasDimsRef = React.useRef({ w: layout.canvasW, h: layout.canvasH });

  nodesRef.current = layout.nodes;
  selectedSetRef.current = selectedSet;
  canvasDimsRef.current = { w: layout.canvasW, h: layout.canvasH };

  const updatePanBounds = React.useCallback(() => {
    const vp = viewportRef.current;
    const vw = vp?.clientWidth || 300;
    const vh = vp?.clientHeight || heightForRows(DEFAULT_VISIBLE_ROWS);
    const { w, h } = canvasDimsRef.current;
    panRef.current.minX = Math.min(0, vw - w - PAN_PAD);
    panRef.current.maxX = PAN_PAD;
    panRef.current.minY = Math.min(0, vh - h - PAN_PAD);
    panRef.current.maxY = PAN_PAD;
  }, []);

  const clampPan = React.useCallback((x: number, y: number) => {
    const p = panRef.current;
    return {
      x: Math.max(p.minX, Math.min(p.maxX, x)),
      y: Math.max(p.minY, Math.min(p.maxY, y)),
    };
  }, []);

  const applyPanRef = React.useRef<(x: number, y: number, smooth: boolean) => void>(() => {});

  const locateTagNode = React.useCallback((node: MatrixNode) => {
    const vp = viewportRef.current;
    const vw = vp?.clientWidth || 300;
    const vh = vp?.clientHeight || heightForRows(DEFAULT_VISIBLE_ROWS);
    applyPanRef.current(vw / 2 - node.x, vh / 2 - node.y, true);

    const el = nodeElsRef.current.get(node.name);
    if (el) {
      el.classList.remove("animate-[tag-target-lock_1.05s_ease-out]");
      void el.offsetWidth;
      el.classList.add("animate-[tag-target-lock_1.05s_ease-out]");
    }
  }, []);

  const updateEdgeBeacons = React.useCallback(() => {
    const layer = edgeLayerRef.current;
    const vp = viewportRef.current;
    if (!layer || !vp) return;

    const vw = vp.clientWidth || 300;
    const vh = vp.clientHeight || heightForRows(DEFAULT_VISIBLE_ROWS);
    const halfW = CELL_W / 2;
    const halfH = CELL_H / 2;
    const { x: panX, y: panY } = panRef.current;
    const sel = selectedSetRef.current;

    const frag = document.createDocumentFragment();

    for (const node of nodesRef.current) {
      if (!sel.has(node.name.toLowerCase())) continue;
      const sx = node.x + panX;
      const sy = node.y + panY;

      const checks: Array<{
        dir: "top" | "bottom" | "left" | "right";
        exitPx: number;
        cellAxis: number;
        maxLen: number;
        horiz: boolean;
        coord: number;
      }> = [];

      const exitTop = halfH - sy;
      if (exitTop > 2) {
        checks.push({ dir: "top", exitPx: exitTop, cellAxis: CELL_H, maxLen: CELL_W, horiz: true, coord: sx });
      }
      const exitBottom = sy + halfH - vh;
      if (exitBottom > 2) {
        checks.push({ dir: "bottom", exitPx: exitBottom, cellAxis: CELL_H, maxLen: CELL_W, horiz: true, coord: sx });
      }
      const exitLeft = halfW - sx;
      if (exitLeft > 2) {
        checks.push({ dir: "left", exitPx: exitLeft, cellAxis: CELL_W, maxLen: CELL_H, horiz: false, coord: sy });
      }
      const exitRight = sx + halfW - vw;
      if (exitRight > 2) {
        checks.push({ dir: "right", exitPx: exitRight, cellAxis: CELL_W, maxLen: CELL_H, horiz: false, coord: sy });
      }

      for (const c of checks) {
        const exitRatio = Math.max(0, Math.min(1, c.exitPx / c.cellAxis));
        const entryAlpha = exitRatio * exitRatio;
        const dist = Math.max(0, c.exitPx - c.cellAxis);
        const rawT = Math.min(1, dist / FALLOFF_THRESHOLD);
        const easedT = 1 - Math.pow(1 - rawT, 2);

        const barLen = Math.round(c.maxLen - (c.maxLen - MIN_BAR_LEN) * easedT);
        const opacity = (1.0 - 0.3 * easedT) * entryAlpha;

        const spanLimit = c.horiz ? vw : vh;
        const clampedPos = Math.max(
          MIN_BAR_LEN / 2 + 1,
          Math.min(spanLimit - MIN_BAR_LEN / 2 - 1, c.coord)
        );

        const beacon = document.createElement("button");
        beacon.type = "button";
        beacon.dataset.edgeBeacon = "1";
        beacon.title = `${node.name}（点击定位）`;
        beacon.ariaLabel = `定位已选标签 ${node.name}`;
        beacon.style.position = "absolute";
        beacon.style.pointerEvents = "auto";
        beacon.style.cursor = "pointer";
        beacon.style.background = "transparent";
        beacon.style.border = "none";
        beacon.style.padding = "0";
        beacon.style.zIndex = String(Math.round(1000 - Math.min(999, dist)));

        const line = document.createElement("span");
        line.style.position = "absolute";
        line.style.pointerEvents = "none";
        line.style.background = "#38bdf8";
        line.style.opacity = opacity.toFixed(3);
        line.style.transition = "background-color 0.14s ease, opacity 0.14s ease, height 0.14s ease, width 0.14s ease";

        if (c.dir === "top") {
          beacon.style.top = "0px";
          beacon.style.left = `${Math.round(clampedPos)}px`;
          beacon.style.width = `${Math.max(28, barLen)}px`;
          beacon.style.height = "14px";
          beacon.style.transform = "translateX(-50%)";

          line.style.top = "0px";
          line.style.left = "50%";
          line.style.width = `${barLen}px`;
          line.style.height = "2px";
          line.style.transform = "translateX(-50%)";
        } else if (c.dir === "bottom") {
          beacon.style.bottom = "0px";
          beacon.style.left = `${Math.round(clampedPos)}px`;
          beacon.style.width = `${Math.max(28, barLen)}px`;
          beacon.style.height = "14px";
          beacon.style.transform = "translateX(-50%)";

          line.style.bottom = "0px";
          line.style.left = "50%";
          line.style.width = `${barLen}px`;
          line.style.height = "2px";
          line.style.transform = "translateX(-50%)";
        } else if (c.dir === "left") {
          beacon.style.left = "0px";
          beacon.style.top = `${Math.round(clampedPos)}px`;
          beacon.style.width = "14px";
          beacon.style.height = `${Math.max(28, barLen)}px`;
          beacon.style.transform = "translateY(-50%)";

          line.style.left = "0px";
          line.style.top = "50%";
          line.style.width = "2px";
          line.style.height = `${barLen}px`;
          line.style.transform = "translateY(-50%)";
        } else {
          beacon.style.right = "0px";
          beacon.style.top = `${Math.round(clampedPos)}px`;
          beacon.style.width = "14px";
          beacon.style.height = `${Math.max(28, barLen)}px`;
          beacon.style.transform = "translateY(-50%)";

          line.style.right = "0px";
          line.style.top = "50%";
          line.style.width = "2px";
          line.style.height = `${barLen}px`;
          line.style.transform = "translateY(-50%)";
        }

        beacon.addEventListener("mouseenter", () => {
          line.style.opacity = "1";
          line.style.background = "#e8be6a";
          if (c.horiz) line.style.height = "3px";
          else line.style.width = "3px";
        });
        beacon.addEventListener("mouseleave", () => {
          line.style.opacity = opacity.toFixed(3);
          line.style.background = "#38bdf8";
          if (c.horiz) line.style.height = "2px";
          else line.style.width = "2px";
        });
        beacon.addEventListener("click", (e) => {
          e.stopPropagation();
          locateTagNode(node);
        });

        beacon.appendChild(line);
        frag.appendChild(beacon);
      }
    }

    layer.innerHTML = "";
    layer.appendChild(frag);
  }, [locateTagNode]);

  const renderPanTransform = React.useCallback(() => {
    const canvas = canvasRef.current;
    if (canvas) {
      canvas.style.transform = `translate3d(${Math.round(panRef.current.x)}px, ${Math.round(panRef.current.y)}px, 0)`;
    }
    updateEdgeBeacons();
  }, [updateEdgeBeacons]);

  const applyPan = React.useCallback(
    (x: number, y: number, smooth: boolean) => {
      if (panRef.current.rafId !== null) {
        cancelAnimationFrame(panRef.current.rafId);
        panRef.current.rafId = null;
      }
      const clamped = clampPan(x, y);
      if (!smooth) {
        panRef.current.x = clamped.x;
        panRef.current.y = clamped.y;
        renderPanTransform();
        return;
      }
      const startX = panRef.current.x;
      const startY = panRef.current.y;
      const dx = clamped.x - startX;
      const dy = clamped.y - startY;
      const startTime = performance.now();
      const duration = 260;

      const step = (now: number) => {
        const t = Math.min(1, (now - startTime) / duration);
        const ease = 1 - Math.pow(1 - t, 3);
        panRef.current.x = startX + dx * ease;
        panRef.current.y = startY + dy * ease;
        renderPanTransform();
        if (t < 1) {
          panRef.current.rafId = requestAnimationFrame(step);
        } else {
          panRef.current.rafId = null;
        }
      };
      panRef.current.rafId = requestAnimationFrame(step);
    },
    [clampPan, renderPanTransform]
  );

  applyPanRef.current = applyPan;

  const syncPanToViewport = React.useCallback(() => {
    updatePanBounds();
    const { x, y } = panRef.current;
    applyPan(x, y, false);
  }, [applyPan, updatePanBounds]);

  const centerViewport = React.useCallback(
    (smooth: boolean) => {
      updatePanBounds();
      const vp = viewportRef.current;
      const vw = vp?.clientWidth || 300;
      const vh = vp?.clientHeight || heightForRows(DEFAULT_VISIBLE_ROWS);
      const { w, h } = canvasDimsRef.current;
      applyPan(vw / 2 - w / 2, vh / 2 - h / 2, smooth);
    },
    [applyPan, updatePanBounds]
  );

  // Recenter whenever category or layout dimensions change
  React.useLayoutEffect(() => {
    if (!resizeDragRef.current) centerViewport(false);
  }, [category, layout.canvasW, layout.canvasH, centerViewport]);

  // Update edge beacons whenever selection or tag list updates
  React.useEffect(() => {
    if (!resizeDragRef.current) updateEdgeBeacons();
  }, [selectedTags, layout.nodes, updateEdgeBeacons]);

  // Keep the viewport position as the available space changes.
  React.useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const ro = new ResizeObserver(() => {
      if (!resizeDragRef.current) syncPanToViewport();
    });
    ro.observe(vp);
    return () => ro.disconnect();
  }, [syncPanToViewport]);

  React.useLayoutEffect(() => {
    if (isResizing) return;
    viewportRowRef.current?.style.removeProperty("--drag-height");
    syncPanToViewport();
  }, [isResizing, visibleRows, syncPanToViewport]);

  // Layer 1 horizontal wheel & drag scrolling
  React.useEffect(() => {
    const strip = stripRef.current;
    if (!strip) return;

    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        strip.scrollLeft += e.deltaY;
      }
    };
    strip.addEventListener("wheel", onWheel, { passive: false });

    const onPointerMove = (e: PointerEvent) => {
      const st = stripDragRef.current;
      if (!st.down) return;
      const dx = e.clientX - st.startX;
      if (Math.abs(dx) > 4) st.justDragged = true;
      strip.scrollLeft = st.startScroll - dx;
    };

    const onPointerUp = () => {
      const st = stripDragRef.current;
      if (!st.down) return;
      st.down = false;
      strip.classList.remove("cursor-grabbing");
      window.setTimeout(() => {
        st.justDragged = false;
      }, 30);
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    return () => {
      strip.removeEventListener("wheel", onWheel);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };
  }, []);

  // Layer 2 4-way pointer drag + 2D wheel panning
  React.useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;

    let dragging = false;
    let startX = 0;
    let startY = 0;
    let originPanX = 0;
    let originPanY = 0;

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("[data-edge-beacon]")) return;
      if (e.button !== 0) return;

      dragging = true;
      startX = e.clientX;
      startY = e.clientY;
      originPanX = panRef.current.x;
      originPanY = panRef.current.y;
      panRef.current.justDragged = false;
      vp.classList.add("cursor-grabbing");

      if (panRef.current.rafId !== null) {
        cancelAnimationFrame(panRef.current.rafId);
        panRef.current.rafId = null;
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!dragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (Math.hypot(dx, dy) > 5) {
        panRef.current.justDragged = true;
      }
      const clamped = clampPan(originPanX + dx, originPanY + dy);
      panRef.current.x = clamped.x;
      panRef.current.y = clamped.y;
      renderPanTransform();
    };

    const onPointerUp = () => {
      if (!dragging) return;
      dragging = false;
      vp.classList.remove("cursor-grabbing");
      window.setTimeout(() => {
        panRef.current.justDragged = false;
      }, 30);
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const clamped = clampPan(panRef.current.x - e.deltaX, panRef.current.y - e.deltaY);
      panRef.current.x = clamped.x;
      panRef.current.y = clamped.y;
      renderPanTransform();
    };

    vp.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    vp.addEventListener("wheel", onWheel, { passive: false });

    return () => {
      vp.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      vp.removeEventListener("wheel", onWheel);
      if (panRef.current.rafId !== null) {
        cancelAnimationFrame(panRef.current.rafId);
      }
    };
  }, [clampPan, renderPanTransform]);

  const handleCategoryClick = (catKey: CategoryFilter) => {
    if (category === catKey && selectedTags.length === 0) {
      centerViewport(true);
      return;
    }
    onSelectCategory(catKey);
  };

  const startResize = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || resizeDragRef.current) return;
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    syncPanToViewport();
    resizeDragRef.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startHeight: heightForRows(visibleRows),
    };
    setIsResizing(true);
  };

  const getDraggedHeight = (drag: NonNullable<typeof resizeDragRef.current>, clientY: number) => {
    const height = drag.startHeight + clientY - drag.startY;
    return Math.max(heightForRows(MIN_VISIBLE_ROWS), Math.min(heightForRows(rowLimit), height));
  };

  const moveResize = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = resizeDragRef.current;
    if (drag?.pointerId !== event.pointerId) return;
    viewportRowRef.current?.style.setProperty("--drag-height", `${getDraggedHeight(drag, event.clientY)}px`);
  };

  const finishResize = (event: React.PointerEvent<HTMLDivElement>, commit: boolean) => {
    const drag = resizeDragRef.current;
    if (drag?.pointerId !== event.pointerId) return;
    resizeDragRef.current = null;
    if (commit) {
      const height = getDraggedHeight(drag, event.clientY);
      saveVisibleRows(Math.round((height - VIEWPORT_EDGE_PADDING) / CELL_H));
    }
    setIsResizing(false);
  };

  return (
    <aside
      aria-label="标签选择系统"
      className="relative flex w-full shrink-0 flex-col overflow-hidden border border-[#2d384b] bg-[#0c0f14] select-none rounded-none lg:sticky lg:top-20 lg:w-[384px] lg:border-l-0"
    >
      {/* L-shaped sharp tech corner brackets */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-0 left-0 z-20 h-2 w-2 border-t border-l border-[#e8be6a]"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute right-0 bottom-0 z-20 h-2 w-2 border-r border-b border-[#38bdf8]"
      />

      <div inert={isResizing} className={cn("shrink-0", isResizing && "blur-[4px]")}>
        {/* Row 1: Fixed ALL + Horizontal Scrollable Primary Categories (40px) */}
        <div className="flex h-[40px] shrink-0 items-stretch border-b border-[#2d384b] bg-[#0c0f14]">
          <button
            type="button"
            onClick={() => handleCategoryClick("ALL")}
            className={cn(
              "relative flex w-[84px] shrink-0 items-center justify-center gap-1 border-r border-[#2d384b] px-1.5 text-[11px] font-semibold whitespace-nowrap transition-colors rounded-none",
              category === "ALL"
                ? "bg-[#e8be6a]/[0.14] text-[#e8be6a] after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:bg-[#e8be6a]"
                : "bg-[#121721] text-[#8c98ab] hover:bg-[#171e2b] hover:text-[#eef2f7]"
            )}
          >
            <span>全部</span>
            <span
              className={cn(
                "font-mono text-[10px] tabular-nums",
                category === "ALL" ? "text-[#e8be6a]" : "text-[#566173]"
              )}
            >
              {counts?.ALL ?? "·"}
            </span>
          </button>

          <div
            ref={stripRef}
            role="tablist"
            aria-label="主分类"
            onPointerDown={(e) => {
              const strip = stripRef.current;
              if (!strip) return;
              stripDragRef.current = {
                down: true,
                startX: e.clientX,
                startScroll: strip.scrollLeft,
                justDragged: false,
              };
              strip.classList.add("cursor-grabbing");
            }}
            className="no-scrollbar flex flex-1 cursor-grab items-stretch overflow-x-auto overflow-y-hidden"
          >
            {primaryCategories.map((c) => {
              const active = category === c.value;
              const count = counts?.[c.value];
              return (
                <button
                  key={c.value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    if (stripDragRef.current.justDragged) return;
                    handleCategoryClick(c.value);
                  }}
                  className={cn(
                    "relative flex shrink-0 items-center gap-1.5 border-r border-[#1f2735] px-2.5 text-xs whitespace-nowrap transition-colors rounded-none",
                    active
                      ? "bg-[#121721] text-[#e8be6a] after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:bg-[#e8be6a]"
                      : "bg-transparent text-[#8c98ab] hover:bg-[#121721] hover:text-[#eef2f7]"
                  )}
                >
                  <span className={cn("size-1.5 shrink-0 rounded-none", c.dot)} style={{ backgroundColor: c.color }} />
                  <span>
                    {c.zh}
                    {c.en && (
                      <span className="ml-1 text-[10px] text-[#566173]">{c.en}</span>
                    )}
                  </span>
                  <span
                    className={cn(
                      "font-mono text-[10px] tabular-nums",
                      active ? "text-[#e8be6a]" : "text-[#566173]"
                    )}
                  >
                    {count ?? "·"}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Row 2: Fixed Clear Tags + 2D Seamless Tag Matrix */}
        <div
          ref={viewportRowRef}
          className="flex shrink-0 items-stretch overflow-hidden"
          style={{ height: `var(--drag-height, ${heightForRows(visibleRows)}px)` }}
        >
          <button
            type="button"
            disabled={selectedTags.length === 0}
            onClick={onClearTags}
            className={cn(
              "flex h-full w-[84px] shrink-0 flex-col items-center justify-center gap-1 border-r border-[#2d384b] px-1.5 font-mono text-[11px] leading-tight transition-colors rounded-none",
              selectedTags.length > 0
                ? "bg-[#121721] text-[#38bdf8] hover:bg-[#fb7185]/15 hover:text-[#fb7185]"
                : "cursor-default bg-[#0c0f14] text-[#566173]"
            )}
          >
            <span>✕</span>
            <span>清除标签</span>
          </button>

          <div
            ref={viewportRef}
            tabIndex={0}
            aria-label="次级标签二维面板"
            className="relative h-full flex-1 cursor-grab overflow-hidden bg-[#07080b] touch-none outline-none"
          >
            <div
              ref={canvasRef}
              style={{ width: layout.canvasW, height: layout.canvasH }}
              className="absolute top-0 left-0 z-[2] origin-top-left will-change-transform"
            >
              {layout.nodes.map((node) => {
                const selected = selectedSet.has(node.name.toLowerCase());
                const count = selectedTags.length === 0
                  ? node.count
                  : matchingTagCounts ? matchingTagCounts[node.tagId] ?? 0 : null;
                return (
                  <button
                    key={node.name}
                    ref={(el) => {
                      if (el) nodeElsRef.current.set(node.name, el);
                      else nodeElsRef.current.delete(node.name);
                    }}
                    type="button"
                    title={count === null
                      ? node.name
                      : selectedTags.length > 0
                        ? `${node.name} · 共同命中 ${count} 条`
                        : `${node.name} (${count})`}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (panRef.current.justDragged) return;
                      onToggleTag(node.name);
                    }}
                    style={{ left: node.x, top: node.y }}
                    className={cn(
                      "absolute flex h-[39px] w-[105px] -translate-x-1/2 -translate-y-1/2 items-center justify-between gap-1.5 border px-[9px] text-xs transition-[border-color,background-color,box-shadow,color] duration-100 rounded-none",
                      selected
                        ? "z-[5] border-[#38bdf8] bg-[#38bdf8]/[0.18] text-white shadow-[inset_0_0_0_1px_rgba(56,189,248,0.45),0_0_12px_rgba(56,189,248,0.22)]"
                        : node.isQuick
                          ? "border-[#1f2735] bg-[#141a26] text-[#eef2f7] hover:z-[4] hover:border-[#e8be6a] hover:bg-[#171e2b]"
                          : "border-[#1f2735] bg-[#121721] text-[#eef2f7] hover:z-[4] hover:border-[#e8be6a] hover:bg-[#171e2b]"
                    )}
                  >
                    {node.isQuick && (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute top-0 left-0 h-1 w-1 bg-[#e8be6a]"
                      />
                    )}
                    <span className="truncate font-medium">{node.name}</span>
                    <span
                      className={cn(
                        "shrink-0 font-mono text-[10px] tabular-nums",
                        selected ? "text-[#38bdf8]" : "text-[#566173]"
                      )}
                    >
                      {count ?? "…"}
                    </span>
                  </button>
                );
              })}
            </div>

            {layout.nodes.length === 0 && (
              <div className="pointer-events-none absolute inset-0 z-[3] flex items-center justify-center font-mono text-[11px] text-[#566173]">
                当前分类暂无可用标签
              </div>
            )}

            {/* Solid sharp-cornered side-edge caliper ticks */}
            <div
              ref={edgeLayerRef}
              className="pointer-events-none absolute inset-0 z-10 overflow-hidden"
            />
          </div>
        </div>
      </div>

      <div
        role="separator"
        aria-label="调整标签面板高度"
        aria-orientation="horizontal"
        aria-valuemin={MIN_VISIBLE_ROWS}
        aria-valuemax={rowLimit}
        aria-valuenow={visibleRows}
        aria-valuetext={`显示 ${visibleRows} 行标签`}
        tabIndex={0}
        title="上下拖动调整标签面板高度"
        className="group relative z-20 flex h-6 shrink-0 cursor-ns-resize touch-none items-center justify-center border-t border-[#2d384b] bg-[#0c0f14] outline-none focus-visible:bg-[#171e2b]"
        onPointerDown={startResize}
        onPointerMove={moveResize}
        onPointerUp={(event) => finishResize(event, true)}
        onPointerCancel={(event) => finishResize(event, false)}
        onLostPointerCapture={(event) => finishResize(event, false)}
        onKeyDown={(event) => {
          const keys: Record<string, number> = {
            ArrowUp: Math.max(MIN_VISIBLE_ROWS, visibleRows - 1),
            ArrowDown: Math.min(rowLimit, visibleRows + 1),
            Home: MIN_VISIBLE_ROWS,
            End: rowLimit,
          };
          if (isResizing || !Object.hasOwn(keys, event.key)) return;
          event.preventDefault();
          saveVisibleRows(keys[event.key]);
        }}
      >
        <span
          aria-hidden="true"
          className={cn(
            "pointer-events-none h-[3px] w-9 rounded-full bg-[#566173] group-hover:bg-[#e8be6a] group-focus-visible:bg-[#e8be6a]",
            isResizing && "bg-[#e8be6a]"
          )}
        />
      </div>
    </aside>
  );
}
