"use client";

import * as React from "react";
import {
  Camera,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  Link2,
  MessageSquare,
  RefreshCw,
  Sparkles,
  Trash2,
} from "lucide-react";
import { LoadingImage } from "@/components/ui/loading-image";
import { cn } from "@/lib/utils";
import type {
  GenerationBatchDTO,
  GenerationBatchItemDTO,
  GenerationBatchRefSlot,
  PromptCategory,
} from "@/types/api";
import {
  CAMERA_ANGLE_OPTIONS,
  GLOBAL_BUBBLE_STYLE_PRESETS,
  GLOBAL_REF_QUICK_ROLES,
  PANEL_BUBBLE_STYLE_PRESETS,
  PANEL_REF_QUICK_ROLES,
  SHOT_SIZE_OPTIONS,
  mediaThumbUrl,
} from "./constants";

const SLOT_STEP_BG = ["bg-g1", "bg-g2", "bg-g3", "bg-g4", "bg-g5"] as const;

export function buildVisibleSlotKeys(
  activeItem: GenerationBatchItemDTO | null,
  batch: GenerationBatchDTO,
  globalExpanded: boolean,
  extraVisiblePanelSlots?: { camera?: boolean; dialogue?: boolean },
  extraVisibleGlobalBubble?: boolean
): string[] {
  const keys: string[] = [];
  if (activeItem) {
    for (const ref of activeItem.panelRefs) {
      keys.push(`panelRef:${ref.id}`);
    }
    if (
      extraVisiblePanelSlots?.camera ||
      Boolean(activeItem.shotSize) ||
      Boolean(activeItem.cameraAngle)
    ) {
      keys.push("camera");
    }
    if (
      extraVisiblePanelSlots?.dialogue ||
      Boolean(activeItem.dialogue) ||
      Boolean(activeItem.bubbleStyle)
    ) {
      keys.push("dialogue");
    }
    keys.push("prompt", "chain");
  }
  if (globalExpanded) {
    for (const ref of batch.globalRefs) {
      keys.push(`globalRef:${ref.id}`);
    }
    if (extraVisibleGlobalBubble || Boolean(batch.globalBubbleStyle)) {
      keys.push("globalBubble");
    }
    keys.push("globalStyle");
  }
  return keys;
}

export function CrossLeftAccordion({
  batch,
  activeItem,
  activeIndex,
  prevItem,
  focusedSlotKey,
  expandedSlotKey,
  globalGroupOpen,
  extraPanelSlots,
  extraGlobalBubbleSlot,
  onShowGlobalBubbleSlot,
  onHideGlobalBubbleSlot,
  onShowExtraPanelSlot,
  onHideExtraPanelSlot,
  onToggleGlobalGroup,
  onFocusSlot,
  onToggleExpandSlot,
  onPatchItem,
  onPatchBatch,
  onOpenPanelRefPicker,
  onOpenGlobalRefPicker,
  onOpenPromptChat,
}: {
  batch: GenerationBatchDTO;
  activeItem: GenerationBatchItemDTO | null;
  activeIndex: number;
  prevItem: GenerationBatchItemDTO | null;
  focusedSlotKey: string;
  expandedSlotKey: string | null;
  globalGroupOpen: boolean;
  extraPanelSlots: { camera: boolean; dialogue: boolean };
  extraGlobalBubbleSlot: boolean;
  onShowGlobalBubbleSlot: () => void;
  onHideGlobalBubbleSlot: () => void;
  onShowExtraPanelSlot: (slot: "camera" | "dialogue") => void;
  onHideExtraPanelSlot: (slot: "camera" | "dialogue") => void;
  onToggleGlobalGroup: () => void;
  onFocusSlot: (key: string) => void;
  onToggleExpandSlot: (key: string) => void;
  onPatchItem: (
    itemId: string,
    patch: Partial<{
      title: string;
      shotSize: string;
      cameraAngle: string;
      prompt: string;
      negativePrompt: string;
      dialogue: string;
      bubbleStyle: string;
      chainPrev: boolean;
      mutedGlobalRefIds: string[];
      panelRefs: GenerationBatchRefSlot[];
    }>,
    options?: { immediate?: boolean }
  ) => void;
  onPatchBatch: (patch: {
    globalStylePrompt?: string;
    globalBubbleStyle?: string;
    globalRefs?: GenerationBatchRefSlot[];
  }) => void;
  onOpenPanelRefPicker: (params: {
    roleKey: string;
    roleLabel: string;
    defaultCategory: PromptCategory | "ALL";
    replaceRefId?: string;
  }) => void;
  onOpenGlobalRefPicker: (params: {
    roleKey: string;
    roleLabel: string;
    defaultCategory: PromptCategory | "ALL";
    replaceRefId?: string;
  }) => void;
  onOpenPromptChat?: (prefill?: string) => void;
}) {
  const isBatchRunning = batch.status === "RUNNING";
  const isItemLocked = isBatchRunning || activeItem?.status === "RUNNING";

  const [globalStyleDraft, setGlobalStyleDraft] = React.useState(batch.globalStylePrompt);
  React.useEffect(() => {
    setGlobalStyleDraft(batch.globalStylePrompt);
  }, [batch.id, batch.globalStylePrompt]);

  const [globalBubbleStyleDraft, setGlobalBubbleStyleDraft] = React.useState(
    batch.globalBubbleStyle
  );
  React.useEffect(() => {
    setGlobalBubbleStyleDraft(batch.globalBubbleStyle);
  }, [batch.id, batch.globalBubbleStyle]);

  if (!activeItem) {
    return (
      <aside className="flex flex-col border-r border-[#3B3E42] bg-g0 p-4 text-xs text-muted">
        请先新增一个分镜格。
      </aside>
    );
  }

  const mutedSet = new Set(activeItem.mutedGlobalRefIds);

  const toggleMuteGlobalRef = (refId: string) => {
    const next = mutedSet.has(refId)
      ? activeItem.mutedGlobalRefIds.filter((id) => id !== refId)
      : [...activeItem.mutedGlobalRefIds, refId];
    onPatchItem(activeItem.id, { mutedGlobalRefIds: next }, { immediate: true });
  };

  const removePanelRef = (refId: string) => {
    onPatchItem(
      activeItem.id,
      { panelRefs: activeItem.panelRefs.filter((r) => r.id !== refId) },
      { immediate: true }
    );
  };

  const removeGlobalRef = (refId: string) => {
    onPatchBatch({
      globalRefs: batch.globalRefs.filter((r) => r.id !== refId),
    });
  };

  const showCameraSlot =
    extraPanelSlots.camera || Boolean(activeItem.shotSize) || Boolean(activeItem.cameraAngle);
  const showDialogueSlot =
    extraPanelSlots.dialogue || Boolean(activeItem.dialogue) || Boolean(activeItem.bubbleStyle);
  const showGlobalBubbleSlot = extraGlobalBubbleSlot || Boolean(batch.globalBubbleStyle);

  const isCameraExpanded = expandedSlotKey === "camera";
  const isDialogueExpanded = expandedSlotKey === "dialogue";
  const isPromptExpanded = expandedSlotKey === "prompt";
  const isChainExpanded = expandedSlotKey === "chain";
  const isGlobalBubbleExpanded = expandedSlotKey === "globalBubble";
  const isGlobalStyleExpanded = expandedSlotKey === "globalStyle";

  const panelInsertedCount =
    activeItem.panelRefs.length + (showCameraSlot ? 1 : 0) + (showDialogueSlot ? 1 : 0);

  return (
    <aside className="flex min-h-0 flex-col overflow-y-auto border-r border-[#3B3E42] bg-g0">
      {/* L1 Region Header */}
      <div className="flex h-[34px] shrink-0 items-center justify-between gap-2 border-b border-[#3B3E42] bg-g2 px-3.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="grid size-[18px] shrink-0 place-items-center border border-[#3B3E42] bg-[#090A0B] font-mono text-[10px] font-bold text-fg">
            Y
          </span>
          <span className="truncate text-xs font-bold text-fg">
            分镜槽位 · {activeItem.code}
          </span>
        </div>
        <span className="font-mono text-[10px] uppercase text-subtle">SLOTS</span>
      </div>

      {/* Group A: Current Panel Inserted Slots + Base Fallback Slots */}
      <div className="flex h-[32px] shrink-0 items-center justify-between gap-2 border-b border-line bg-g1 px-3.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="size-1.5 shrink-0 bg-fg" />
          <span className="truncate text-[11px] font-bold tracking-[0.02em] text-fg">
            当前格 {activeItem.code} 槽位编排
          </span>
        </div>
        <span className="font-mono text-[10px] text-subtle">
          {panelInsertedCount} 插入 + 2 基础
        </span>
      </div>

      <div className="flex flex-col">
        {/* 1. Inserted Panel Reference Slots */}
        {activeItem.panelRefs.map((ref, idx) => {
          const slotKey = `panelRef:${ref.id}`;
          const isExpanded = expandedSlotKey === slotKey;
          const isFocused = focusedSlotKey === slotKey;
          const stepBg = SLOT_STEP_BG[idx % SLOT_STEP_BG.length];

          return (
            <div
              key={ref.id}
              className={cn(
                "border-b border-[#1D1F21] transition-colors",
                stepBg,
                isFocused && !isExpanded && "bg-g2 shadow-[inset_3px_0_0_#FFC400]",
                isExpanded && "border-b-[#3B3E42] bg-[#0B0C0D]"
              )}
            >
              <div
                role="button"
                tabIndex={0}
                onClick={() => {
                  onFocusSlot(slotKey);
                  onToggleExpandSlot(slotKey);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onFocusSlot(slotKey);
                    onToggleExpandSlot(slotKey);
                  }
                }}
                className={cn(
                  "grid min-h-[52px] cursor-pointer grid-cols-[46px_1fr_auto] items-center hover:bg-white/[0.025]",
                  isExpanded && "bg-g2 shadow-[inset_3px_0_0_#FFC400]"
                )}
              >
                <div className="grid h-[52px] w-[46px] place-items-center overflow-hidden border-r border-[#1D1F21] bg-[#090A0B]">
                  <LoadingImage
                    src={mediaThumbUrl(ref.mediaId)}
                    alt={ref.label || ref.roleLabel}
                    compact
                    imageClassName="object-cover"
                  />
                </div>
                <div className="flex min-w-0 flex-col gap-0.5 px-2.5 py-1.5">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-xs font-bold text-fg">
                      {ref.label || ref.roleLabel}
                    </span>
                    <span className="border border-line bg-[#090A0B] px-1.5 py-0.5 font-mono text-[9px] text-muted">
                      {ref.roleLabel}
                    </span>
                  </div>
                  <span className="truncate font-mono text-[10px] text-subtle">
                    PANEL INSERT · {ref.roleKey.toUpperCase()}
                  </span>
                </div>
                <div className="flex items-center gap-1 pr-2.5 pl-1">
                  {!isItemLocked && (
                    <button
                      type="button"
                      title="移除本格插入"
                      onClick={(e) => {
                        e.stopPropagation();
                        removePanelRef(ref.id);
                      }}
                      className="grid size-6 place-items-center text-muted hover:text-danger"
                    >
                      <Trash2 className="size-3" />
                    </button>
                  )}
                  {isExpanded ? (
                    <ChevronDown className="size-3.5 text-fg" />
                  ) : (
                    <ChevronRight className="size-3.5 text-subtle" />
                  )}
                </div>
              </div>

              {isExpanded && (
                <div className="ml-3.5 flex items-center justify-between gap-2 border-t border-line border-l-2 border-l-[#FFC400] bg-[#0B0C0D] py-2.5 pr-3 pl-3.5">
                  <span className="truncate font-mono text-[10px] text-muted">
                    仅作用于当前格 {activeItem.code}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isItemLocked}
                      onClick={() =>
                        onOpenPanelRefPicker({
                          roleKey: ref.roleKey,
                          roleLabel: ref.roleLabel,
                          defaultCategory: "ALL",
                          replaceRefId: ref.id,
                        })
                      }
                      className="inline-flex h-6 items-center gap-1 border border-line bg-g1 px-2 text-[11px] text-fg hover:border-fg disabled:opacity-45"
                    >
                      <RefreshCw className="size-3" />
                      更换
                    </button>
                    <button
                      type="button"
                      disabled={isItemLocked}
                      onClick={() => removePanelRef(ref.id)}
                      className="inline-flex h-6 items-center gap-1 border border-line bg-g1 px-2 text-[11px] text-danger hover:border-danger disabled:opacity-45"
                    >
                      移除
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}

        {/* 2. Optional Inserted Slot: Camera (Shot Size + Camera Angle) */}
        {showCameraSlot && (
          <div
            className={cn(
              "border-b border-[#1D1F21] bg-g2 transition-colors",
              focusedSlotKey === "camera" &&
                !isCameraExpanded &&
                "shadow-[inset_3px_0_0_#FFC400]",
              isCameraExpanded && "border-b-[#3B3E42] bg-[#0B0C0D]"
            )}
          >
            <div
              role="button"
              tabIndex={0}
              onClick={() => {
                onFocusSlot("camera");
                onToggleExpandSlot("camera");
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onFocusSlot("camera");
                  onToggleExpandSlot("camera");
                }
              }}
              className={cn(
                "grid min-h-[52px] cursor-pointer grid-cols-[46px_1fr_auto] items-center hover:bg-white/[0.025]",
                isCameraExpanded && "bg-g2 shadow-[inset_3px_0_0_#FFC400]"
              )}
            >
              <div className="grid h-[52px] w-[46px] place-items-center border-r border-[#1D1F21] bg-[#090A0B]">
                <Camera className="size-4 text-fg" />
              </div>
              <div className="flex min-w-0 flex-col gap-0.5 px-2.5 py-1.5">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-xs font-bold text-fg">镜头设置</span>
                  <span className="border border-line bg-[#090A0B] px-1.5 py-0.5 font-mono text-[9px] text-muted">
                    CAMERA
                  </span>
                </div>
                <span className="truncate text-[10px] text-muted">
                  {[activeItem.shotSize || "未定景别", activeItem.cameraAngle || "未定机位"].join(
                    " · "
                  )}
                </span>
              </div>
              <div className="flex items-center gap-1 pr-2.5 pl-1">
                {!isItemLocked && (
                  <button
                    type="button"
                    title="移除镜头设置"
                    onClick={(e) => {
                      e.stopPropagation();
                      onHideExtraPanelSlot("camera");
                      onPatchItem(
                        activeItem.id,
                        { shotSize: "", cameraAngle: "" },
                        { immediate: true }
                      );
                    }}
                    className="grid size-6 place-items-center text-muted hover:text-danger"
                  >
                    <Trash2 className="size-3" />
                  </button>
                )}
                {isCameraExpanded ? (
                  <ChevronDown className="size-3.5 text-fg" />
                ) : (
                  <ChevronRight className="size-3.5 text-subtle" />
                )}
              </div>
            </div>

            {isCameraExpanded && (
              <div className="ml-3.5 flex flex-col gap-2 border-t border-line border-l-2 border-l-[#FFC400] bg-[#0B0C0D] py-2.5 pr-3 pl-3.5">
                <div className="space-y-1">
                  <span className="block font-mono text-[10px] uppercase tracking-[0.06em] text-subtle">
                    景别 SHOT SIZE
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {SHOT_SIZE_OPTIONS.map((shot) => (
                      <button
                        key={shot}
                        type="button"
                        disabled={isItemLocked}
                        onClick={() =>
                          onPatchItem(
                            activeItem.id,
                            { shotSize: activeItem.shotSize === shot ? "" : shot },
                            { immediate: true }
                          )
                        }
                        className={cn(
                          "h-[23px] border px-2 text-[11px] transition-colors",
                          activeItem.shotSize === shot
                            ? "border-fg bg-g4 font-semibold text-fg"
                            : "border-line bg-g0 text-muted hover:border-muted hover:text-fg"
                        )}
                      >
                        {shot}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1">
                  <span className="block font-mono text-[10px] uppercase tracking-[0.06em] text-subtle">
                    机位 ANGLE
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {CAMERA_ANGLE_OPTIONS.map((angle) => (
                      <button
                        key={angle}
                        type="button"
                        disabled={isItemLocked}
                        onClick={() =>
                          onPatchItem(
                            activeItem.id,
                            { cameraAngle: activeItem.cameraAngle === angle ? "" : angle },
                            { immediate: true }
                          )
                        }
                        className={cn(
                          "h-[23px] border px-2 text-[11px] transition-colors",
                          activeItem.cameraAngle === angle
                            ? "border-fg bg-g4 font-semibold text-fg"
                            : "border-line bg-g0 text-muted hover:border-muted hover:text-fg"
                        )}
                      >
                        {angle}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* 3. Optional Inserted Slot: Dialogue */}
        {showDialogueSlot && (
          <div
            className={cn(
              "border-b border-[#1D1F21] bg-g3 transition-colors",
              focusedSlotKey === "dialogue" &&
                !isDialogueExpanded &&
                "bg-g2 shadow-[inset_3px_0_0_#FFC400]",
              isDialogueExpanded && "border-b-[#3B3E42] bg-[#0B0C0D]"
            )}
          >
            <div
              role="button"
              tabIndex={0}
              onClick={() => {
                onFocusSlot("dialogue");
                onToggleExpandSlot("dialogue");
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onFocusSlot("dialogue");
                  onToggleExpandSlot("dialogue");
                }
              }}
              className={cn(
                "grid min-h-[52px] cursor-pointer grid-cols-[46px_1fr_auto] items-center hover:bg-white/[0.025]",
                isDialogueExpanded && "bg-g2 shadow-[inset_3px_0_0_#FFC400]"
              )}
            >
              <div className="grid h-[52px] w-[46px] place-items-center border-r border-[#1D1F21] bg-[#090A0B]">
                <MessageSquare className="size-4 text-fg" />
              </div>
              <div className="flex min-w-0 flex-col gap-0.5 px-2.5 py-1.5">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-xs font-bold text-fg">对话泡</span>
                  <span className="border border-line bg-[#090A0B] px-1.5 py-0.5 font-mono text-[9px] text-muted">
                    BUBBLE
                  </span>
                </div>
                <span className="truncate text-[10px] text-muted">
                  {activeItem.dialogue || activeItem.bubbleStyle || "输入台词与对话泡样式（AI 直出）…"}
                </span>
              </div>
              <div className="flex items-center gap-1 pr-2.5 pl-1">
                {!isItemLocked && (
                  <button
                    type="button"
                    title="移除对话泡"
                    onClick={(e) => {
                      e.stopPropagation();
                      onHideExtraPanelSlot("dialogue");
                      onPatchItem(
                        activeItem.id,
                        { dialogue: "", bubbleStyle: "" },
                        { immediate: true }
                      );
                    }}
                    className="grid size-6 place-items-center text-muted hover:text-danger"
                  >
                    <Trash2 className="size-3" />
                  </button>
                )}
                {isDialogueExpanded ? (
                  <ChevronDown className="size-3.5 text-fg" />
                ) : (
                  <ChevronRight className="size-3.5 text-subtle" />
                )}
              </div>
            </div>

            {isDialogueExpanded && (
              <div className="ml-3.5 flex flex-col gap-2.5 border-t border-line border-l-2 border-l-[#FFC400] bg-[#0B0C0D] py-2.5 pr-3 pl-3.5">
                <div className="flex flex-col gap-1.5">
                  <span className="block font-mono text-[10px] uppercase tracking-[0.06em] text-subtle">
                    对话内容 DIALOGUE
                  </span>
                  <textarea
                    rows={2}
                    value={activeItem.dialogue}
                    disabled={isItemLocked}
                    onChange={(e) => onPatchItem(activeItem.id, { dialogue: e.target.value })}
                    placeholder="输入本格台词（支持换行写多句，AI 将直接渲染进对话泡）…"
                    className="min-h-[52px] w-full resize-y border border-line bg-g0 px-2.5 py-1.5 text-xs leading-relaxed text-fg outline-none focus:border-[#3B3E42] disabled:opacity-50"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <span className="block font-mono text-[10px] uppercase tracking-[0.06em] text-subtle">
                    气泡样式 / 位置 BUBBLE STYLE
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {PANEL_BUBBLE_STYLE_PRESETS.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        disabled={isItemLocked}
                        onClick={() =>
                          onPatchItem(
                            activeItem.id,
                            { bubbleStyle: preset.value },
                            { immediate: true }
                          )
                        }
                        className={cn(
                          "border px-1.5 py-0.5 text-[10px] transition-colors disabled:opacity-45",
                          activeItem.bubbleStyle === preset.value
                            ? "border-fg bg-g4 font-semibold text-fg"
                            : "border-line bg-g1 text-muted hover:border-muted hover:text-fg"
                        )}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    value={activeItem.bubbleStyle}
                    disabled={isItemLocked}
                    onChange={(e) => onPatchItem(activeItem.id, { bubbleStyle: e.target.value })}
                    placeholder="可选：如 右上角圆角气泡指向主角，留空则沿用全话气泡样式…"
                    className="w-full border border-line bg-g0 px-2.5 py-1.5 text-xs text-fg outline-none focus:border-[#3B3E42] disabled:opacity-50"
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {/* Quick-insert bar for current panel */}
        <div className="flex flex-wrap items-center gap-1 border-b border-line bg-g0 px-3.5 py-2">
          <span className="mr-1 font-mono text-[10px] uppercase text-subtle">+ 本格插入</span>
          {PANEL_REF_QUICK_ROLES.map((role) => (
            <button
              key={role.roleKey}
              type="button"
              disabled={isItemLocked || activeItem.panelRefs.length >= 8}
              onClick={() =>
                onOpenPanelRefPicker({
                  roleKey: role.roleKey,
                  roleLabel: role.roleLabel,
                  defaultCategory: role.defaultCategory,
                })
              }
              className="border border-[#1D1F21] bg-g1 px-1.5 py-0.5 font-mono text-[10px] text-muted transition-colors hover:border-fg hover:text-fg disabled:opacity-40"
            >
              + {role.roleLabel}
            </button>
          ))}
          <button
            type="button"
            disabled={isItemLocked}
            onClick={() => {
              onShowExtraPanelSlot("camera");
              onFocusSlot("camera");
              if (expandedSlotKey !== "camera") onToggleExpandSlot("camera");
            }}
            className="border border-[#1D1F21] bg-g1 px-1.5 py-0.5 font-mono text-[10px] text-muted transition-colors hover:border-fg hover:text-fg disabled:opacity-40"
          >
            + 镜头
          </button>
          <button
            type="button"
            disabled={isItemLocked}
            onClick={() => {
              onShowExtraPanelSlot("dialogue");
              onFocusSlot("dialogue");
              if (expandedSlotKey !== "dialogue") onToggleExpandSlot("dialogue");
            }}
            className="border border-[#1D1F21] bg-g1 px-1.5 py-0.5 font-mono text-[10px] text-muted transition-colors hover:border-fg hover:text-fg disabled:opacity-40"
          >
            + 对话泡
          </button>
        </div>

        {/* Fixed Base / Fallback Slots Subheader */}
        <div className="flex h-[24px] items-center justify-between border-b border-[#1D1F21] bg-[#0B0C0D] px-3.5">
          <span className="font-mono text-[9px] uppercase tracking-[0.08em] text-subtle">
            基础兜底 BASE SLOTS
          </span>
          <span className="font-mono text-[9px] text-subtle">FIXED</span>
        </div>

        {/* Base Slot 1: Prompt & Negative Prompt only */}
        <div
          className={cn(
            "border-b border-[#1D1F21] transition-colors",
            SLOT_STEP_BG[0],
            focusedSlotKey === "prompt" &&
              !isPromptExpanded &&
              "bg-g2 shadow-[inset_3px_0_0_#FFC400]",
            isPromptExpanded && "border-b-[#3B3E42] bg-[#0B0C0D]"
          )}
        >
          <div
            role="button"
            tabIndex={0}
            onClick={() => {
              onFocusSlot("prompt");
              onToggleExpandSlot("prompt");
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onFocusSlot("prompt");
                onToggleExpandSlot("prompt");
              }
            }}
            className={cn(
              "grid min-h-[52px] cursor-pointer grid-cols-[46px_1fr_auto] items-center hover:bg-white/[0.025]",
              isPromptExpanded && "bg-g2 shadow-[inset_3px_0_0_#FFC400]"
            )}
          >
            <div className="grid h-[52px] w-[46px] place-items-center border-r border-[#1D1F21] bg-[#090A0B]">
              <span className="font-mono text-[11px] font-bold text-fg">TXT</span>
            </div>
            <div className="flex min-w-0 flex-col gap-0.5 px-2.5 py-1.5">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-xs font-bold text-fg">画面描述</span>
                <span className="border border-line bg-[#090A0B] px-1.5 py-0.5 font-mono text-[9px] text-muted">
                  BASE
                </span>
              </div>
              <span className="truncate text-[10px] text-muted">
                {activeItem.prompt || "点击填写本分镜正面与负面提示词…"}
              </span>
            </div>
            <div className="flex items-center gap-1.5 pr-2.5 pl-1 text-subtle">
              {isPromptExpanded ? (
                <ChevronDown className="size-3.5 text-fg" />
              ) : (
                <ChevronRight className="size-3.5" />
              )}
            </div>
          </div>

          {isPromptExpanded && (
            <div className="ml-3.5 flex flex-col gap-2 border-t border-line border-l-2 border-l-[#FFC400] bg-[#0B0C0D] py-2.5 pr-3 pl-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-subtle">
                    提示词 PROMPT
                  </span>
                  {onOpenPromptChat && (
                    <button
                      type="button"
                      disabled={isItemLocked}
                      onClick={() => onOpenPromptChat()}
                      className="inline-flex h-5 items-center gap-1 border border-[#3B3E42] bg-g1 px-1.5 font-mono text-[10px] text-[#FFC400] transition-colors hover:border-[#FFC400] hover:bg-g2 disabled:opacity-45"
                    >
                      <Sparkles className="size-2.5" />
                      对话润色
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  value={activeItem.title}
                  disabled={isItemLocked}
                  onChange={(e) => onPatchItem(activeItem.id, { title: e.target.value })}
                  placeholder="分镜小标题…"
                  className="w-32 border border-line bg-g0 px-2 py-0.5 text-[11px] text-fg outline-none focus:border-[#3B3E42]"
                />
              </div>

              <textarea
                value={activeItem.prompt}
                disabled={isItemLocked}
                onChange={(e) => onPatchItem(activeItem.id, { prompt: e.target.value })}
                placeholder="描述这一格的角色动作、表情、光影与环境细节…"
                className="min-h-[82px] w-full resize-y border border-line bg-g0 px-2.5 py-2 text-xs leading-relaxed text-fg outline-none focus:border-[#3B3E42] disabled:opacity-50"
              />

              <div className="space-y-1">
                <span className="block font-mono text-[10px] uppercase tracking-[0.06em] text-subtle">
                  负面提示词 NEGATIVE
                </span>
                <input
                  type="text"
                  value={activeItem.negativePrompt}
                  disabled={isItemLocked}
                  onChange={(e) =>
                    onPatchItem(activeItem.id, { negativePrompt: e.target.value })
                  }
                  placeholder="可选：需要排除的画面元素…"
                  className="w-full border border-line bg-g0 px-2.5 py-1.5 text-xs text-fg outline-none focus:border-[#3B3E42]"
                />
              </div>
            </div>
          )}
        </div>

        {/* Base Slot 2: Chain Prev continuity anchor */}
        <div
          className={cn(
            "border-b border-[#1D1F21] transition-colors",
            SLOT_STEP_BG[1],
            focusedSlotKey === "chain" &&
              !isChainExpanded &&
              "bg-g2 shadow-[inset_3px_0_0_#FFC400]",
            isChainExpanded && "border-b-[#3B3E42] bg-[#0B0C0D]"
          )}
        >
          <div
            role="button"
            tabIndex={0}
            onClick={() => {
              onFocusSlot("chain");
              onToggleExpandSlot("chain");
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onFocusSlot("chain");
                onToggleExpandSlot("chain");
              }
            }}
            className={cn(
              "grid min-h-[52px] cursor-pointer grid-cols-[46px_1fr_auto] items-center hover:bg-white/[0.025]",
              isChainExpanded && "bg-g2 shadow-[inset_3px_0_0_#FFC400]"
            )}
          >
            <div className="grid h-[52px] w-[46px] place-items-center overflow-hidden border-r border-[#1D1F21] bg-[#090A0B]">
              {prevItem?.outputMedia?.thumbUrl || prevItem?.outputMedia?.url ? (
                <LoadingImage
                  src={prevItem.outputMedia.thumbUrl || prevItem.outputMedia.url}
                  alt={prevItem.code}
                  compact
                  imageClassName="object-cover"
                />
              ) : (
                <Link2 className="size-4 text-muted" />
              )}
            </div>

            <div className="flex min-w-0 flex-col gap-0.5 px-2.5 py-1.5">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-xs font-bold text-fg">承接上一格</span>
                <span className="border border-line bg-[#090A0B] px-1.5 py-0.5 font-mono text-[9px] text-muted">
                  CHAIN BASE
                </span>
              </div>
              <span className="truncate text-[10px] text-muted">
                {activeIndex === 0
                  ? "首格无前置分镜"
                  : activeItem.chainPrev
                    ? `置底注入 ${prevItem?.code ?? "上一格"} 成图作连贯兜底`
                    : "关闭后本格独立并行生图"}
              </span>
            </div>

            <div className="flex items-center gap-1.5 pr-2.5 pl-1">
              <button
                type="button"
                disabled={isItemLocked || activeIndex === 0}
                onClick={(e) => {
                  e.stopPropagation();
                  onPatchItem(
                    activeItem.id,
                    { chainPrev: !activeItem.chainPrev },
                    { immediate: true }
                  );
                }}
                className={cn(
                  "border px-1.5 py-0.5 font-mono text-[9px] transition-colors disabled:opacity-40",
                  activeItem.chainPrev && activeIndex > 0
                    ? "border-fg bg-g4 font-bold text-fg"
                    : "border-line bg-[#090A0B] text-muted hover:border-muted"
                )}
              >
                {activeIndex === 0 ? "N/A" : activeItem.chainPrev ? "ON" : "OFF"}
              </button>
              {isChainExpanded ? (
                <ChevronDown className="size-3.5 text-fg" />
              ) : (
                <ChevronRight className="size-3.5 text-subtle" />
              )}
            </div>
          </div>

          {isChainExpanded && (
            <div className="ml-3.5 flex flex-col gap-2 border-t border-line border-l-2 border-l-[#FFC400] bg-[#0B0C0D] py-2.5 pr-3 pl-3.5 text-xs text-muted">
              {activeIndex === 0 ? (
                <p>第 1 格为开场格，无法启用承接上一格。</p>
              ) : (
                <>
                  <p className="leading-relaxed">
                    作为基础兜底参考，开启后调度器会等待{" "}
                    <strong className="text-fg">{prevItem?.code}</strong>{" "}
                    完成并注入其成图，保证角色服饰、场景与光影连续。
                  </p>
                  <div className="flex items-center justify-between border border-line bg-g0 px-2.5 py-1.5">
                    <span className="font-mono text-[10px] text-fg">
                      前置格：{prevItem?.code} · {prevItem?.status}
                    </span>
                    <button
                      type="button"
                      disabled={isItemLocked}
                      onClick={() =>
                        onPatchItem(
                          activeItem.id,
                          { chainPrev: !activeItem.chainPrev },
                          { immediate: true }
                        )
                      }
                      className="border border-line bg-g2 px-2 py-0.5 font-mono text-[10px] text-fg hover:border-fg"
                    >
                      {activeItem.chainPrev ? "关闭承接" : "开启承接"}
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* L2 10px recessed gutter */}
      <div className="h-[10px] shrink-0 border-y border-line bg-[#090A0B]" />

      {/* Group B: Global Inserted Slots + Global Style Prefix Base */}
      <button
        type="button"
        onClick={onToggleGlobalGroup}
        className="flex h-[32px] w-full shrink-0 items-center justify-between gap-2 border-b border-line bg-g1 px-3.5 text-left hover:bg-g2"
      >
        <div className="flex min-w-0 items-center gap-2">
          <span className="size-1.5 shrink-0 bg-[#00B8A9]" />
          <span className="truncate text-[11px] font-bold tracking-[0.02em] text-fg">
            全话锁定槽位与画风 (GLOBAL)
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <span className="font-mono text-[10px] text-subtle">
            {batch.globalRefs.length} 插槽
          </span>
          {globalGroupOpen ? (
            <ChevronDown className="size-3.5 text-fg" />
          ) : (
            <ChevronRight className="size-3.5 text-muted" />
          )}
        </div>
      </button>

      {globalGroupOpen && (
        <div className="flex flex-col">
          {/* Global inserted reference slots */}
          {batch.globalRefs.map((gRef, idx) => {
            const slotKey = `globalRef:${gRef.id}`;
            const isMuted = mutedSet.has(gRef.id);
            const isExpanded = expandedSlotKey === slotKey;
            const isFocused = focusedSlotKey === slotKey;
            const stepBg = SLOT_STEP_BG[idx % SLOT_STEP_BG.length];

            return (
              <div
                key={gRef.id}
                className={cn(
                  "border-b border-[#1D1F21] transition-colors",
                  stepBg,
                  isFocused && !isExpanded && "bg-g2 shadow-[inset_3px_0_0_#FFC400]",
                  isExpanded && "border-b-[#3B3E42] bg-[#0B0C0D]"
                )}
              >
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    onFocusSlot(slotKey);
                    onToggleExpandSlot(slotKey);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onFocusSlot(slotKey);
                      onToggleExpandSlot(slotKey);
                    }
                  }}
                  className={cn(
                    "grid min-h-[52px] cursor-pointer grid-cols-[46px_1fr_auto] items-center hover:bg-white/[0.025]",
                    isExpanded && "bg-g2 shadow-[inset_3px_0_0_#FFC400]",
                    isMuted && "opacity-45"
                  )}
                >
                  <div className="grid h-[52px] w-[46px] place-items-center overflow-hidden border-r border-[#1D1F21] bg-[#090A0B]">
                    <LoadingImage
                      src={mediaThumbUrl(gRef.mediaId)}
                      alt={gRef.label || gRef.roleLabel}
                      compact
                      imageClassName="object-cover"
                    />
                  </div>
                  <div className="flex min-w-0 flex-col gap-0.5 px-2.5 py-1.5">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-xs font-bold text-fg">
                        {gRef.label || gRef.roleLabel}
                      </span>
                      <span className="border border-line bg-[#090A0B] px-1.5 py-0.5 font-mono text-[9px] text-[#00B8A9]">
                        全局·{gRef.roleLabel}
                      </span>
                    </div>
                    <span className="truncate text-[10px] text-muted">
                      {isMuted
                        ? `已在 ${activeItem.code} 屏蔽`
                        : `全话生效 · ${gRef.roleKey.toUpperCase()}`}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 pr-2.5 pl-1">
                    <button
                      type="button"
                      disabled={isItemLocked}
                      title={isMuted ? "在当前格恢复此全局插槽" : "在当前格屏蔽此全局插槽"}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleMuteGlobalRef(gRef.id);
                      }}
                      className={cn(
                        "inline-flex items-center gap-1 border px-1.5 py-0.5 font-mono text-[9px]",
                        isMuted
                          ? "border-line bg-[#090A0B] text-muted"
                          : "border-fg bg-g4 text-fg"
                      )}
                    >
                      {isMuted ? <EyeOff className="size-2.5" /> : <Eye className="size-2.5" />}
                      {isMuted ? "屏蔽" : "启用"}
                    </button>
                    {isExpanded ? (
                      <ChevronDown className="size-3.5 text-fg" />
                    ) : (
                      <ChevronRight className="size-3.5 text-subtle" />
                    )}
                  </div>
                </div>

                {isExpanded && (
                  <div className="ml-3.5 flex items-center justify-between gap-2 border-t border-line border-l-2 border-l-[#FFC400] bg-[#0B0C0D] py-2.5 pr-3 pl-3.5">
                    <button
                      type="button"
                      disabled={isItemLocked}
                      onClick={() => toggleMuteGlobalRef(gRef.id)}
                      className="inline-flex h-6 items-center gap-1 border border-line bg-g1 px-2 text-[11px] text-fg hover:border-fg disabled:opacity-45"
                    >
                      {isMuted ? "在当前格启用" : "仅在当前格屏蔽"}
                    </button>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isBatchRunning}
                        onClick={() =>
                          onOpenGlobalRefPicker({
                            roleKey: gRef.roleKey,
                            roleLabel: gRef.roleLabel,
                            defaultCategory: "ALL",
                            replaceRefId: gRef.id,
                          })
                        }
                        className="inline-flex h-6 items-center gap-1 border border-line bg-g1 px-2 text-[11px] text-fg hover:border-fg disabled:opacity-45"
                      >
                        替换
                      </button>
                      <button
                        type="button"
                        disabled={isBatchRunning}
                        onClick={() => removeGlobalRef(gRef.id)}
                        className="inline-flex h-6 items-center gap-1 border border-line bg-g1 px-2 text-[11px] text-danger hover:border-danger disabled:opacity-45"
                      >
                        删除
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}

          {/* Quick-insert bar for global slots */}
          <div className="flex flex-wrap items-center gap-1 border-b border-line bg-g0 px-3.5 py-2">
            <span className="mr-1 font-mono text-[10px] uppercase text-[#00B8A9]">
              + 全局插入
            </span>
            {GLOBAL_REF_QUICK_ROLES.map((role) => (
              <button
                key={role.roleKey}
                type="button"
                disabled={isBatchRunning || batch.globalRefs.length >= 8}
                onClick={() =>
                  onOpenGlobalRefPicker({
                    roleKey: role.roleKey,
                    roleLabel: role.roleLabel,
                    defaultCategory: role.defaultCategory,
                  })
                }
                className="border border-[#1D1F21] bg-g1 px-1.5 py-0.5 font-mono text-[10px] text-muted transition-colors hover:border-[#00B8A9] hover:text-fg disabled:opacity-40"
              >
                + {role.roleLabel}
              </button>
            ))}
            <button
              type="button"
              disabled={isBatchRunning}
              onClick={() => {
                onShowGlobalBubbleSlot();
                onFocusSlot("globalBubble");
                if (expandedSlotKey !== "globalBubble") onToggleExpandSlot("globalBubble");
              }}
              className="border border-[#1D1F21] bg-g1 px-1.5 py-0.5 font-mono text-[10px] text-muted transition-colors hover:border-[#00B8A9] hover:text-fg disabled:opacity-40"
            >
              + 对话泡
            </button>
          </div>

          {/* Global speech bubble style slot */}
          {showGlobalBubbleSlot && (
            <div
              className={cn(
                "border-b border-[#1D1F21] bg-g1 transition-colors",
                focusedSlotKey === "globalBubble" &&
                  !isGlobalBubbleExpanded &&
                  "bg-g2 shadow-[inset_3px_0_0_#FFC400]",
                isGlobalBubbleExpanded && "border-b-[#3B3E42] bg-[#0B0C0D]"
              )}
            >
              <div
                role="button"
                tabIndex={0}
                onClick={() => {
                  onFocusSlot("globalBubble");
                  onToggleExpandSlot("globalBubble");
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onFocusSlot("globalBubble");
                    onToggleExpandSlot("globalBubble");
                  }
                }}
                className={cn(
                  "grid min-h-[52px] cursor-pointer grid-cols-[46px_1fr_auto] items-center hover:bg-white/[0.025]",
                  isGlobalBubbleExpanded && "bg-g2 shadow-[inset_3px_0_0_#FFC400]"
                )}
              >
                <div className="grid h-[52px] w-[46px] place-items-center border-r border-[#1D1F21] bg-[#090A0B]">
                  <span className="font-mono text-[10px] font-bold text-[#00B8A9]">BBL</span>
                </div>
                <div className="flex min-w-0 flex-col gap-0.5 px-2.5 py-1.5">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-xs font-bold text-fg">全话对话泡样式</span>
                    <span className="border border-line bg-[#090A0B] px-1.5 py-0.5 font-mono text-[9px] text-muted">
                      GLOBAL
                    </span>
                  </div>
                  <span className="truncate text-[10px] text-muted">
                    {batch.globalBubbleStyle || "点击设定整话统一的对话气泡外观与字体风格…"}
                  </span>
                </div>
                <div className="flex items-center gap-1 pr-2.5 pl-1">
                  {!isBatchRunning && (
                    <button
                      type="button"
                      title="移除全话对话泡样式"
                      onClick={(e) => {
                        e.stopPropagation();
                        onHideGlobalBubbleSlot();
                        setGlobalBubbleStyleDraft("");
                        if (batch.globalBubbleStyle) {
                          onPatchBatch({ globalBubbleStyle: "" });
                        }
                      }}
                      className="grid size-6 place-items-center text-muted hover:text-danger"
                    >
                      <Trash2 className="size-3" />
                    </button>
                  )}
                  {isGlobalBubbleExpanded ? (
                    <ChevronDown className="size-3.5 text-fg" />
                  ) : (
                    <ChevronRight className="size-3.5 text-subtle" />
                  )}
                </div>
              </div>

              {isGlobalBubbleExpanded && (
                <div className="ml-3.5 flex flex-col gap-2 border-t border-line border-l-2 border-l-[#FFC400] bg-[#0B0C0D] py-2.5 pr-3 pl-3.5">
                  <div className="flex flex-wrap gap-1">
                    {GLOBAL_BUBBLE_STYLE_PRESETS.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        disabled={isBatchRunning}
                        onClick={() => {
                          setGlobalBubbleStyleDraft(preset.value);
                          onPatchBatch({ globalBubbleStyle: preset.value });
                        }}
                        className={cn(
                          "border px-1.5 py-0.5 text-[10px] transition-colors disabled:opacity-45",
                          globalBubbleStyleDraft.trim() === preset.value
                            ? "border-[#00B8A9] bg-g4 font-semibold text-fg"
                            : "border-line bg-g1 text-muted hover:border-muted hover:text-fg"
                        )}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                  <textarea
                    value={globalBubbleStyleDraft}
                    disabled={isBatchRunning}
                    onChange={(e) => setGlobalBubbleStyleDraft(e.target.value)}
                    onBlur={() => {
                      if (globalBubbleStyleDraft.trim() !== batch.globalBubbleStyle) {
                        onPatchBatch({ globalBubbleStyle: globalBubbleStyleDraft.trim() });
                      }
                    }}
                    placeholder="例如：日系彩漫白底细黑边圆角对话泡，清晰简体中文黑体字…"
                    className="min-h-[60px] w-full resize-y border border-line bg-g0 px-2.5 py-2 text-xs leading-relaxed text-fg outline-none focus:border-[#3B3E42] disabled:opacity-50"
                  />
                </div>
              )}
            </div>
          )}

          {/* Global style prefix fixed base slot */}
          <div
            className={cn(
              "border-b border-[#1D1F21] bg-g1 transition-colors",
              focusedSlotKey === "globalStyle" &&
                !isGlobalStyleExpanded &&
                "bg-g2 shadow-[inset_3px_0_0_#FFC400]",
              isGlobalStyleExpanded && "border-b-[#3B3E42] bg-[#0B0C0D]"
            )}
          >
            <div
              role="button"
              tabIndex={0}
              onClick={() => {
                onFocusSlot("globalStyle");
                onToggleExpandSlot("globalStyle");
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onFocusSlot("globalStyle");
                  onToggleExpandSlot("globalStyle");
                }
              }}
              className={cn(
                "grid min-h-[52px] cursor-pointer grid-cols-[46px_1fr_auto] items-center hover:bg-white/[0.025]",
                isGlobalStyleExpanded && "bg-g2 shadow-[inset_3px_0_0_#FFC400]"
              )}
            >
              <div className="grid h-[52px] w-[46px] place-items-center border-r border-[#1D1F21] bg-[#090A0B]">
                <span className="font-mono text-[10px] font-bold text-[#00B8A9]">STY</span>
              </div>
              <div className="flex min-w-0 flex-col gap-0.5 px-2.5 py-1.5">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-xs font-bold text-fg">全话共享画风前缀</span>
                  <span className="border border-line bg-[#090A0B] px-1.5 py-0.5 font-mono text-[9px] text-muted">
                    BASE
                  </span>
                </div>
                <span className="truncate text-[10px] text-muted">
                  {batch.globalStylePrompt || "点击设定全话通用画风、笔触或色调前缀…"}
                </span>
              </div>
              <div className="pr-2.5 pl-1 text-subtle">
                {isGlobalStyleExpanded ? (
                  <ChevronDown className="size-3.5 text-fg" />
                ) : (
                  <ChevronRight className="size-3.5" />
                )}
              </div>
            </div>

            {isGlobalStyleExpanded && (
              <div className="ml-3.5 flex flex-col gap-2 border-t border-line border-l-2 border-l-[#FFC400] bg-[#0B0C0D] py-2.5 pr-3 pl-3.5">
                <textarea
                  value={globalStyleDraft}
                  disabled={isBatchRunning}
                  onChange={(e) => setGlobalStyleDraft(e.target.value)}
                  onBlur={() => {
                    if (globalStyleDraft.trim() !== batch.globalStylePrompt) {
                      onPatchBatch({ globalStylePrompt: globalStyleDraft.trim() });
                    }
                  }}
                  placeholder="例如：日系赛博朋克漫画，细线平涂，高对比霓虹夜景光影…"
                  className="min-h-[68px] w-full resize-y border border-line bg-g0 px-2.5 py-2 text-xs leading-relaxed text-fg outline-none focus:border-[#3B3E42] disabled:opacity-50"
                />
              </div>
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
