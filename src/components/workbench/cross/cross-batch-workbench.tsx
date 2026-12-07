"use client";

import * as React from "react";
import Link from "next/link";
import { AlertCircle, RefreshCw, Trash2 } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { api } from "@/hooks/api";
import { useCrossBatch } from "@/hooks/use-cross-batch";
import { cn } from "@/lib/utils";
import type {
  AiProvidersResponse,
  AvailableAiProviderOption,
  GenerationBatchRefSlot,
  MediaAssetDTO,
  PromptCategory,
  PromptItemDTO,
  SafeUser,
  UserQuotaSummary,
} from "@/types/api";
import { ReferencePickerModal } from "../reference-picker-modal";
import { CrossBatchChat, type BatchChatTurn } from "./cross-batch-chat";
import { CrossCenterStage } from "./cross-center-stage";
import { CrossHub, HorizontalStoryStrip } from "./cross-hub-and-strip";
import { CrossLeftAccordion, buildVisibleSlotKeys } from "./cross-left-accordion";
import { CrossRightConsole } from "./cross-right-console";

type PickerTarget =
  | {
      kind: "panel";
      itemId: string;
      roleKey: string;
      roleLabel: string;
      defaultCategory: PromptCategory | "ALL";
      replaceRefId?: string;
    }
  | {
      kind: "global";
      roleKey: string;
      roleLabel: string;
      defaultCategory: PromptCategory | "ALL";
      replaceRefId?: string;
    };

function makeSlotId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function CrossBatchWorkbench({
  user,
  isAdmin,
  providers,
  providersLoaded,
  quota,
  onQuotaChange,
  onSwitchToSingle,
}: {
  user: SafeUser;
  isAdmin: boolean;
  providers: AvailableAiProviderOption[];
  providersLoaded: boolean;
  quota: UserQuotaSummary | null;
  onQuotaChange: (quota: UserQuotaSummary) => void;
  onSwitchToSingle: () => void;
}) {
  const defaultImageProvider = React.useMemo(
    () =>
      providers.find((p) => p.capability !== "CHAT" && p.isDefault) ??
      providers.find((p) => p.capability !== "CHAT") ??
      null,
    [providers]
  );

  const providersRef = React.useRef(providers);
  providersRef.current = providers;

  const [chatProviders, setChatProviders] = React.useState<AvailableAiProviderOption[]>(() =>
    providers.filter((p) => p.capability !== "IMAGE")
  );
  const [chatProvidersLoaded, setChatProvidersLoaded] = React.useState(false);

  const loadChatProviders = React.useCallback(async () => {
    try {
      const res = await api<AiProvidersResponse>("/api/ai/providers?capability=CHAT");
      setChatProviders(res.available);
      if (res.quota) onQuotaChange(res.quota);
    } catch {
      // Fallback to any CHAT/BOTH entries already present in parent providers
      setChatProviders(providersRef.current.filter((p) => p.capability !== "IMAGE"));
    } finally {
      setChatProvidersLoaded(true);
    }
  }, [onQuotaChange]);

  React.useEffect(() => {
    void loadChatProviders();
  }, [loadChatProviders, user.id]);

  const {
    batches,
    activeBatch,
    loadingList,
    loadingBatch,
    saving,
    actionBusy,
    publishing,
    downloadingZip,
    createNewBatch,
    selectBatch,
    deleteActiveBatch,
    refreshActiveBatch,
    patchBatch,
    patchItem,
    flushPendingItemSaves,
    addItem,
    duplicateItem,
    deleteItem,
    moveItem,
    applyPanelPatches,
    applyNewPanels,
    runAction,
    selectItemCandidate,
    publishPanels,
    downloadBatchZip,
  } = useCrossBatch({
    userId: user.id,
    defaultProviderId: defaultImageProvider?.id,
    defaultModelId:
      defaultImageProvider?.defaultModel || defaultImageProvider?.models[0] || undefined,
    onQuotaChange,
  });

  const [activeItemId, setActiveItemId] = React.useState<string | null>(null);
  const [centerView, setCenterView] = React.useState<"single" | "storyboard" | "chat">("single");
  const [storyboardLayout, setStoryboardLayout] = React.useState<"grid" | "webtoon">("grid");
  const [splitMode, setSplitMode] = React.useState(false);
  const [chatTurnsByBatchId, setChatTurnsByBatchId] = React.useState<
    Record<string, BatchChatTurn[]>
  >({});
  const [chatPrefill, setChatPrefill] = React.useState<{
    id: number;
    text: string;
    scope?: "panel" | "batch";
  } | null>(null);

  const [focusedSlotKey, setFocusedSlotKey] = React.useState("prompt");
  const [expandedSlotKey, setExpandedSlotKey] = React.useState<string | null>("prompt");
  const [globalGroupOpen, setGlobalGroupOpen] = React.useState(false);
  const [showGlobalBubbleSlot, setShowGlobalBubbleSlot] = React.useState(false);
  const [extraPanelSlotsById, setExtraPanelSlotsById] = React.useState<
    Record<string, { camera: boolean; dialogue: boolean }>
  >({});

  const [pickerTarget, setPickerTarget] = React.useState<PickerTarget | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = React.useState(false);

  const items = React.useMemo(() => activeBatch?.items ?? [], [activeBatch]);

  // Keep activeItemId pointing to a valid panel in the active batch
  React.useEffect(() => {
    if (items.length === 0) {
      setActiveItemId(null);
      return;
    }
    if (!activeItemId || !items.some((i) => i.id === activeItemId)) {
      setActiveItemId(items[0].id);
    }
  }, [activeItemId, items]);

  const activeIndex = React.useMemo(() => {
    if (!activeItemId) return 0;
    const idx = items.findIndex((i) => i.id === activeItemId);
    return idx >= 0 ? idx : 0;
  }, [activeItemId, items]);

  const activeItem = items[activeIndex] ?? null;
  const prevItem = activeIndex > 0 ? items[activeIndex - 1] : null;
  const nextItem = activeIndex < items.length - 1 ? items[activeIndex + 1] : null;

  const activeExtraSlots = React.useMemo(
    () =>
      activeItem
        ? (extraPanelSlotsById[activeItem.id] ?? { camera: false, dialogue: false })
        : { camera: false, dialogue: false },
    [activeItem, extraPanelSlotsById]
  );

  const visibleSlotKeys = React.useMemo(
    () =>
      activeBatch
        ? buildVisibleSlotKeys(
            activeItem,
            activeBatch,
            globalGroupOpen,
            activeExtraSlots,
            showGlobalBubbleSlot
          )
        : ["prompt"],
    [activeBatch, activeExtraSlots, activeItem, globalGroupOpen, showGlobalBubbleSlot]
  );

  const selectPanel = React.useCallback(
    (itemId: string) => {
      void flushPendingItemSaves();
      setActiveItemId(itemId);
      setSplitMode(false);
    },
    [flushPendingItemSaves]
  );

  // Global keyboard shortcuts (←/→ switch panel, ↑/↓ switch slot, Enter expand/collapse)
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target;
      if (
        target instanceof HTMLElement &&
        (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable)
      ) {
        return;
      }
      if (pickerTarget || deleteDialogOpen) return;

      if (e.key === "ArrowLeft") {
        if (items.length === 0) return;
        e.preventDefault();
        const prevIdx = Math.max(0, activeIndex - 1);
        selectPanel(items[prevIdx].id);
      } else if (e.key === "ArrowRight") {
        if (items.length === 0) return;
        e.preventDefault();
        const nextIdx = Math.min(items.length - 1, activeIndex + 1);
        selectPanel(items[nextIdx].id);
      } else if (e.key === "ArrowUp") {
        if (visibleSlotKeys.length === 0) return;
        e.preventDefault();
        const idx = visibleSlotKeys.indexOf(focusedSlotKey);
        const nextSlot =
          idx > 0 ? visibleSlotKeys[idx - 1] : visibleSlotKeys[visibleSlotKeys.length - 1];
        setFocusedSlotKey(nextSlot);
      } else if (e.key === "ArrowDown") {
        if (visibleSlotKeys.length === 0) return;
        e.preventDefault();
        const idx = visibleSlotKeys.indexOf(focusedSlotKey);
        const nextSlot =
          idx >= 0 && idx < visibleSlotKeys.length - 1
            ? visibleSlotKeys[idx + 1]
            : visibleSlotKeys[0];
        setFocusedSlotKey(nextSlot);
      } else if (e.key === "Enter") {
        if (!focusedSlotKey) return;
        e.preventDefault();
        setExpandedSlotKey((cur) => (cur === focusedSlotKey ? null : focusedSlotKey));
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeIndex,
    deleteDialogOpen,
    focusedSlotKey,
    items,
    pickerTarget,
    selectPanel,
    visibleSlotKeys,
  ]);

  const applyPickedMedia = (media: MediaAssetDTO, label: string, promptId?: string | null) => {
    if (!activeBatch || !pickerTarget) return;

    if (pickerTarget.kind === "panel") {
      const targetItem = items.find((i) => i.id === pickerTarget.itemId);
      if (!targetItem) return;

      let nextRefs: GenerationBatchRefSlot[];
      if (pickerTarget.replaceRefId) {
        nextRefs = targetItem.panelRefs.map((r) =>
          r.id === pickerTarget.replaceRefId
            ? { ...r, mediaId: media.id, label, promptId: promptId ?? null }
            : r
        );
      } else {
        nextRefs = [
          ...targetItem.panelRefs,
          {
            id: makeSlotId(),
            mediaId: media.id,
            roleKey: pickerTarget.roleKey,
            roleLabel: pickerTarget.roleLabel,
            label,
            promptId: promptId ?? null,
          },
        ].slice(0, 8);
      }
      void patchItem(targetItem.id, { panelRefs: nextRefs }, { immediate: true });
    } else {
      let nextGlobal: GenerationBatchRefSlot[];
      if (pickerTarget.replaceRefId) {
        nextGlobal = activeBatch.globalRefs.map((r) =>
          r.id === pickerTarget.replaceRefId
            ? { ...r, mediaId: media.id, label, promptId: promptId ?? null }
            : r
        );
      } else {
        nextGlobal = [
          ...activeBatch.globalRefs,
          {
            id: makeSlotId(),
            mediaId: media.id,
            roleKey: pickerTarget.roleKey,
            roleLabel: pickerTarget.roleLabel,
            label,
            promptId: promptId ?? null,
          },
        ].slice(0, 8);
      }
      void patchBatch({ globalRefs: nextGlobal });
    }
    setPickerTarget(null);
  };

  return (
    <div className="flex h-[calc(100vh-56px)] min-h-[640px] w-full flex-col overflow-hidden bg-g0">
      {/* L1 Compact Hero (50px) */}
      <header className="grid h-[50px] shrink-0 grid-cols-[300px_1fr] border-b-2 border-[#3B3E42] bg-g1 xl:grid-cols-[340px_1fr]">
        <div className="flex items-center justify-between border-r border-[#3B3E42] bg-g2 px-4">
          <div className="flex items-baseline gap-2.5">
            <span className="font-mono text-[26px] leading-none font-bold tracking-[-0.04em] text-[#FFC400]">
              02
            </span>
            <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted">
              CROSS WORKBENCH
            </span>
          </div>
          {saving && (
            <span className="font-mono text-[10px] uppercase text-muted">SAVING…</span>
          )}
        </div>

        <div className="flex min-w-0 items-center justify-between gap-4 px-4">
          <div className="flex min-w-0 items-center gap-3.5">
            <h1 className="truncate text-[17px] font-bold tracking-[-0.02em] text-fg">
              故事分镜批量工作台
            </h1>
            <div className="inline-flex shrink-0 border border-line bg-[#090A0B]">
              <button
                type="button"
                onClick={onSwitchToSingle}
                className="h-[25px] border-r border-[#1D1F21] px-2.5 text-xs text-muted transition-colors hover:bg-g1 hover:text-fg"
              >
                单图模式
              </button>
              <button
                type="button"
                className="h-[25px] bg-g4 px-2.5 text-xs font-semibold text-fg shadow-[inset_0_0_0_1px_var(--color-fg)]"
              >
                十字分镜模式
              </button>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2.5">
            {quota && (
              <div className="flex h-[30px] items-center gap-2 border border-line bg-g0 px-3">
                <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted">
                  Quota
                </span>
                <span
                  className={cn(
                    "font-mono text-xs font-bold tabular-nums",
                    !quota.unlimited && quota.remainingToday === 0
                      ? "text-danger"
                      : "text-fg"
                  )}
                >
                  {quota.unlimited || quota.dailyQuota < 0
                    ? `${quota.usedToday} / ∞`
                    : `${quota.usedToday} / ${quota.dailyQuota}`}
                </span>
              </div>
            )}
            <button
              type="button"
              onClick={() => {
                void refreshActiveBatch();
                void loadChatProviders();
              }}
              disabled={!activeBatch || loadingBatch}
              title="刷新当前批次状态"
              className="inline-flex h-[30px] items-center gap-1.5 border border-line bg-g1 px-2.5 text-xs font-semibold text-fg hover:border-muted hover:bg-g2 disabled:opacity-45"
            >
              <RefreshCw className={cn("size-3.5", loadingBatch && "animate-spin")} />
              刷新
            </button>
            <button
              type="button"
              onClick={() => setDeleteDialogOpen(true)}
              disabled={!activeBatch || activeBatch.status === "RUNNING"}
              title="删除当前分镜故事"
              className="inline-flex h-[30px] items-center gap-1.5 border border-line bg-g1 px-2.5 text-xs font-semibold text-danger hover:border-danger hover:bg-danger/10 disabled:opacity-45"
            >
              <Trash2 className="size-3.5" />
              删除故事
            </button>
          </div>
        </div>
      </header>

      {providersLoaded && providers.filter((p) => p.capability !== "CHAT").length === 0 && (
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-line bg-g1 px-4 py-2 text-xs text-muted">
          <div className="flex items-center gap-2">
            <AlertCircle className="size-4 text-[#FFC400]" />
            <span>尚未配置可用 AI 生图渠道，配置后即可执行批量分镜生图。</span>
          </div>
          {isAdmin && (
            <Link
              href="/admin?tab=ai"
              className="border border-line bg-g2 px-2.5 py-1 font-semibold text-fg hover:border-fg"
            >
              前往后台配置
            </Link>
          )}
        </div>
      )}

      {/* Main Cross-Axis 3x2 Grid */}
      {loadingList && !activeBatch ? (
        <div className="flex flex-1 items-center justify-center font-mono text-xs uppercase text-muted">
          正在加载十字分镜工作台…
        </div>
      ) : activeBatch ? (
        <div className="grid min-h-0 flex-1 grid-cols-[300px_minmax(0,1fr)_256px] grid-rows-[156px_minmax(0,1fr)] xl:grid-cols-[340px_minmax(0,1fr)_280px]">
          <CrossHub
            batch={activeBatch}
            centerView={centerView}
            onChangeCenterView={setCenterView}
            onTitleCommit={(title) => void patchBatch({ title })}
            disabled={activeBatch.status === "RUNNING"}
          />

          <HorizontalStoryStrip
            batches={batches}
            activeBatch={activeBatch}
            activeItemId={activeItem?.id ?? null}
            onSelectItem={selectPanel}
            onSelectBatch={(id) => void selectBatch(id)}
            onCreateBatch={() => void createNewBatch()}
            onAddItem={() =>
              void addItem({ insertAfterItemId: activeItem?.id }).then((updated) => {
                const inserted = updated?.items?.[activeIndex + 1];
                if (inserted) setActiveItemId(inserted.id);
              })
            }
            onMoveItem={(idx, delta) => void moveItem(idx, delta)}
            onDuplicateItem={(item) => void duplicateItem(item)}
            onDeleteItem={(id) => void deleteItem(id)}
          />

          <CrossLeftAccordion
            batch={activeBatch}
            activeItem={activeItem}
            activeIndex={activeIndex}
            prevItem={prevItem}
            focusedSlotKey={focusedSlotKey}
            expandedSlotKey={expandedSlotKey}
            globalGroupOpen={globalGroupOpen}
            extraPanelSlots={activeExtraSlots}
            extraGlobalBubbleSlot={showGlobalBubbleSlot}
            onShowGlobalBubbleSlot={() => setShowGlobalBubbleSlot(true)}
            onHideGlobalBubbleSlot={() => setShowGlobalBubbleSlot(false)}
            onShowExtraPanelSlot={(slot) => {
              if (!activeItem) return;
              setExtraPanelSlotsById((prev) => ({
                ...prev,
                [activeItem.id]: {
                  ...(prev[activeItem.id] ?? { camera: false, dialogue: false }),
                  [slot]: true,
                },
              }));
            }}
            onHideExtraPanelSlot={(slot) => {
              if (!activeItem) return;
              setExtraPanelSlotsById((prev) => ({
                ...prev,
                [activeItem.id]: {
                  ...(prev[activeItem.id] ?? { camera: false, dialogue: false }),
                  [slot]: false,
                },
              }));
            }}
            onToggleGlobalGroup={() => setGlobalGroupOpen((v) => !v)}
            onFocusSlot={setFocusedSlotKey}
            onToggleExpandSlot={(key) =>
              setExpandedSlotKey((cur) => (cur === key ? null : key))
            }
            onPatchItem={(id, patch, opts) => void patchItem(id, patch, opts)}
            onPatchBatch={(patch) => void patchBatch(patch)}
            onOpenPanelRefPicker={(params) => {
              if (!activeItem) return;
              setPickerTarget({
                kind: "panel",
                itemId: activeItem.id,
                ...params,
              });
            }}
            onOpenGlobalRefPicker={(params) =>
              setPickerTarget({ kind: "global", ...params })
            }
            onOpenPromptChat={(prefill) => {
              setChatPrefill({
                id: Date.now(),
                text: prefill ?? "",
                scope: "panel",
              });
              setCenterView("chat");
            }}
          />

          <div className="grid min-h-0 min-w-0 grid-cols-1 grid-rows-1 border-r border-[#3B3E42] bg-g1">
            <div
              hidden={centerView === "chat"}
              className={cn(
                "col-start-1 row-start-1 min-h-0 min-w-0 flex-col",
                centerView !== "chat" && "flex"
              )}
            >
              <CrossCenterStage
                batch={activeBatch}
                activeItem={activeItem}
                activeIndex={activeIndex}
                prevItem={prevItem}
                nextItem={nextItem}
                centerView={centerView === "storyboard" ? "storyboard" : "single"}
                splitMode={splitMode}
                storyboardLayout={storyboardLayout}
                actionBusy={actionBusy}
                publishing={publishing}
                downloadingZip={downloadingZip}
                onToggleSplitMode={() => setSplitMode((v) => !v)}
                onChangeStoryboardLayout={setStoryboardLayout}
                onSelectPanelAndRefine={(id) => {
                  selectPanel(id);
                  setCenterView("single");
                }}
                onRunSingleItem={(id) => void runAction("run_item", { itemId: id })}
                onSelectCandidate={(jobId, idx) => void selectItemCandidate(jobId, idx)}
                onSetNextChainAnchor={(nextId) =>
                  void patchItem(nextId, { chainPrev: true }, { immediate: true })
                }
                onPublishPanel={(item) => void publishPanels([item])}
                onPublishAllDone={() => void publishPanels(items)}
                onDownloadZip={() => void downloadBatchZip()}
              />
            </div>

            <div
              hidden={centerView !== "chat"}
              className={cn(
                "col-start-1 row-start-1 min-h-0 min-w-0 flex-col",
                centerView === "chat" && "flex"
              )}
            >
              <CrossBatchChat
                visible={centerView === "chat"}
                batch={activeBatch}
                activeItem={activeItem}
                chatProviders={chatProviders}
                chatProvidersLoaded={chatProvidersLoaded}
                isAdmin={isAdmin}
                disabled={activeBatch.status === "RUNNING"}
                turns={chatTurnsByBatchId[activeBatch.id] ?? []}
                onTurnsChange={(nextTurns) =>
                  setChatTurnsByBatchId((prev) => ({
                    ...prev,
                    [activeBatch.id]: nextTurns,
                  }))
                }
                onApplyPanelPatches={async (patches, options) => {
                  const updated = await applyPanelPatches(patches, {
                    globalStylePrompt: options?.globalStylePrompt,
                  });
                  if (updated && options?.regenerateItemId) {
                    selectPanel(options.regenerateItemId);
                    setCenterView("single");
                    await runAction("run_item", { itemId: options.regenerateItemId });
                  }
                }}
                onApplyNewPanels={async (panels, options) => {
                  const res = await applyNewPanels(panels, options);
                  if (res.addedItemIds[0]) {
                    selectPanel(res.addedItemIds[0]);
                  }
                }}
                onJumpToPanel={(itemId) => {
                  selectPanel(itemId);
                  setCenterView("single");
                }}
                prefillPrompt={chatPrefill}
              />
            </div>
          </div>

          <CrossRightConsole
            batch={activeBatch}
            providers={providers}
            actionBusy={actionBusy}
            publishing={publishing}
            downloadingZip={downloadingZip}
            onPatchBatch={(patch) => void patchBatch(patch)}
            onRunAction={(action) => void runAction(action)}
            onDownloadZip={() => void downloadBatchZip()}
            onPublishAllDone={() => void publishPanels(items)}
          />
        </div>
      ) : null}

      {/* Reference Picker Modal */}
      <ReferencePickerModal
        open={Boolean(pickerTarget)}
        onOpenChange={(open) => {
          if (!open) setPickerTarget(null);
        }}
        defaultCategory={pickerTarget?.defaultCategory ?? "ALL"}
        slotLabel={
          pickerTarget
            ? pickerTarget.kind === "global"
              ? `全局·${pickerTarget.roleLabel}`
              : pickerTarget.roleLabel
            : "选择参考"
        }
        onSelect={(item: PromptItemDTO) => {
          if (!item.coverMedia) return;
          applyPickedMedia(item.coverMedia, item.title, item.id);
        }}
        onUploadDirect={(asset, fileName) => {
          applyPickedMedia(asset, fileName, null);
        }}
      />

      {/* Delete Batch Confirmation */}
      <ConfirmDialog
        open={deleteDialogOpen}
        onOpenChange={setDeleteDialogOpen}
        title="删除当前分镜故事"
        description={`确定要删除「${activeBatch?.title || ""}」及其全部分镜草稿吗？已生成的历史图片记录仍保留在生成历史中。`}
        confirmLabel="确认删除"
        onConfirm={async () => {
          setDeleteDialogOpen(false);
          await deleteActiveBatch();
        }}
      />
    </div>
  );
}
