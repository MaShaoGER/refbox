"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowUp,
  Check,
  Eye,
  Film,
  ImagePlus,
  Layers,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Sparkles,
  Square,
  Trash2,
} from "lucide-react";
import { streamAiAssist } from "@/components/ai/stream-assist-client";
import { LoadingImage } from "@/components/ui/loading-image";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { PatchBatchItemInput } from "@/hooks/use-cross-batch";
import { cn } from "@/lib/utils";
import type {
  AiAssistResponse,
  AvailableAiProviderOption,
  BatchAssistSuggestion,
  BatchPanelPatch,
  GenerationBatchDTO,
  GenerationBatchItemDTO,
} from "@/types/api";

export interface BatchChatTurn {
  id: string;
  message: string;
  scope: "panel" | "batch";
  scopeLabel: string;
  inspectedCode?: string;
  progress?: string;
  insight?: string;
  candidates?: string[];
  result?: AiAssistResponse;
  error?: string;
  adopted?: boolean;
}

function makeTurnId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function hasBilingualSuggestion(suggestion: BatchAssistSuggestion): boolean {
  if (suggestion.globalStylePrompt && suggestion.globalStylePromptEn) return true;
  if (
    suggestion.panelPatches?.some((p) => Boolean(p.promptZh && p.promptEn))
  ) {
    return true;
  }
  if (
    suggestion.newPanels?.some((p) => Boolean(p.promptZh && p.promptEn))
  ) {
    return true;
  }
  return false;
}

function SuggestionCard({
  turn,
  batch,
  disabled,
  applying,
  onAdoptPatches,
  onAdoptNewPanels,
  onJumpToPanel,
}: {
  turn: BatchChatTurn;
  batch: GenerationBatchDTO;
  disabled: boolean;
  applying: boolean;
  onAdoptPatches: (
    turnId: string,
    patches: Array<{ itemId: string; patch: PatchBatchItemInput }>,
    options?: { globalStylePrompt?: string; regenerateItemId?: string }
  ) => Promise<void>;
  onAdoptNewPanels: (
    turnId: string,
    panels: Array<Partial<PatchBatchItemInput>>,
    options: { mode: "append" | "replace_drafts"; globalStylePrompt?: string }
  ) => Promise<void>;
  onJumpToPanel: (itemId: string) => void;
}) {
  const suggestion = turn.result?.batchSuggestion;
  const items = React.useMemo(() => batch.items ?? [], [batch.items]);
  const itemById = React.useMemo(
    () => new Map(items.map((it) => [it.id, it])),
    [items]
  );

  const bilingual = React.useMemo(
    () => (suggestion ? hasBilingualSuggestion(suggestion) : false),
    [suggestion]
  );
  const [lang, setLang] = React.useState<"zh" | "en">(() =>
    suggestion?.panelPatches?.some((p) => p.promptEn && !p.promptZh) ||
    Boolean(suggestion?.globalStylePromptEn && !suggestion?.globalStylePrompt)
      ? "en"
      : "zh"
  );

  const [applyGlobalStyle, setApplyGlobalStyle] = React.useState(true);
  const [selectedPatchIds, setSelectedPatchIds] = React.useState<Set<string>>(() => {
    const patches = suggestion?.panelPatches ?? [];
    if (patches.length <= 1 || turn.scope === "panel") {
      return new Set(patches.map((p) => p.itemId));
    }
    return new Set(
      patches
        .filter((p) => {
          const cur = items.find((it) => it.id === p.itemId);
          return cur?.status !== "DONE";
        })
        .map((p) => p.itemId)
    );
  });

  if (!suggestion) return null;

  const hasGlobalPatch = Boolean(
    suggestion.globalStylePrompt || suggestion.globalStylePromptEn
  );
  const resolvedGlobalStyle =
    lang === "en"
      ? suggestion.globalStylePromptEn || suggestion.globalStylePrompt
      : suggestion.globalStylePrompt || suggestion.globalStylePromptEn;

  const patches = suggestion.panelPatches ?? [];
  const newPanels = suggestion.newPanels ?? [];
  const draftCount = items.filter((it) => it.status === "DRAFT" && !it.outputMediaId).length;

  const togglePatchSelection = (itemId: string) => {
    setSelectedPatchIds((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) {
        next.delete(itemId);
      } else {
        next.add(itemId);
      }
      return next;
    });
  };

  const toItemPatch = (p: BatchPanelPatch): PatchBatchItemInput => {
    const chosenPrompt =
      lang === "en"
        ? p.promptEn || p.promptZh
        : p.promptZh || p.promptEn;
    return {
      ...(p.title !== undefined ? { title: p.title } : {}),
      ...(p.shotSize !== undefined ? { shotSize: p.shotSize } : {}),
      ...(p.cameraAngle !== undefined ? { cameraAngle: p.cameraAngle } : {}),
      ...(chosenPrompt !== undefined ? { prompt: chosenPrompt } : {}),
      ...(p.negativePrompt !== undefined ? { negativePrompt: p.negativePrompt } : {}),
      ...(p.dialogue !== undefined ? { dialogue: p.dialogue } : {}),
      ...(p.chainPrev !== undefined ? { chainPrev: p.chainPrev } : {}),
    };
  };

  const selectedPatchList = patches
    .filter((p) => selectedPatchIds.has(p.itemId))
    .map((p) => ({ itemId: p.itemId, patch: toItemPatch(p) }));

  const selectedCount =
    selectedPatchList.length + (hasGlobalPatch && applyGlobalStyle ? 1 : 0);

  const singlePatch = patches.length === 1 ? patches[0] : null;
  const singleTarget = singlePatch ? itemById.get(singlePatch.itemId) : undefined;

  return (
    <div className="mt-2.5 flex flex-col gap-2.5 border border-[#3B3E42] bg-[#0B0C0D] p-3">
      {/* Card Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1D1F21] pb-2">
        <div className="flex items-center gap-2">
          <span className="size-1.5 bg-[#FFC400]" />
          <span className="font-mono text-[10px] font-bold uppercase tracking-[0.06em] text-fg">
            AI 修改建议卡
          </span>
          {turn.adopted && (
            <span className="inline-flex items-center gap-1 border border-[#00B8A9]/60 bg-[#00B8A9]/10 px-1.5 py-0.5 font-mono text-[10px] text-[#00B8A9]">
              <Check className="size-2.5" />
              已应用
            </span>
          )}
        </div>

        {bilingual && (
          <div className="inline-flex border border-line bg-g0">
            {(["zh", "en"] as const).map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => setLang(code)}
                className={cn(
                  "px-2 py-0.5 font-mono text-[10px] transition-colors",
                  lang === code
                    ? "bg-g4 font-bold text-fg"
                    : "text-muted hover:text-fg"
                )}
              >
                {code === "zh" ? "中文" : "英文"}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Global Style Patch */}
      {hasGlobalPatch && resolvedGlobalStyle && (
        <div className="border border-line bg-g1 p-2.5">
          <button
            type="button"
            onClick={() => setApplyGlobalStyle((v) => !v)}
            className="flex w-full items-center justify-between gap-2 text-left"
          >
            <div className="flex items-center gap-2">
              <span
                className={cn(
                  "grid size-3.5 shrink-0 place-items-center border font-mono text-[10px]",
                  applyGlobalStyle
                    ? "border-fg bg-g4 font-bold text-fg"
                    : "border-subtle text-transparent"
                )}
              >
                ✓
              </span>
              <span className="text-xs font-bold text-fg">全话共享画风前缀</span>
              <span className="border border-line bg-[#090A0B] px-1.5 py-0.5 font-mono text-[9px] text-muted">
                GLOBAL STYLE
              </span>
            </div>
          </button>
          {batch.globalStylePrompt && (
            <div className="mt-1.5 truncate font-mono text-[10px] text-subtle line-through">
              原：{batch.globalStylePrompt}
            </div>
          )}
          <div className="mt-1 text-xs leading-relaxed text-fg">
            {resolvedGlobalStyle}
          </div>
        </div>
      )}

      {/* Existing Panel Patches */}
      {patches.length > 0 && (
        <div className="flex flex-col gap-2">
          {patches.map((patch) => {
            const target = itemById.get(patch.itemId);
            const code = target?.code || patch.code || "PANEL";
            const checked = selectedPatchIds.has(patch.itemId);
            const isDone = target?.status === "DONE";
            const nextPrompt =
              lang === "en"
                ? patch.promptEn || patch.promptZh
                : patch.promptZh || patch.promptEn;

            return (
              <div
                key={patch.itemId}
                className={cn(
                  "border bg-g1 p-2.5 transition-colors",
                  checked ? "border-[#3B3E42]" : "border-[#1D1F21] opacity-65"
                )}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => togglePatchSelection(patch.itemId)}
                    className="flex min-w-0 items-center gap-2 text-left"
                  >
                    {patches.length > 1 && (
                      <span
                        className={cn(
                          "grid size-3.5 shrink-0 place-items-center border font-mono text-[10px]",
                          checked
                            ? "border-fg bg-g4 font-bold text-fg"
                            : "border-subtle text-transparent"
                        )}
                      >
                        ✓
                      </span>
                    )}
                    <span className="border border-[#3B3E42] bg-[#090A0B] px-1.5 py-0.5 font-mono text-[10px] font-bold text-fg">
                      {code}
                    </span>
                    <span className="truncate text-xs font-semibold text-fg">
                      {patch.title !== undefined ? patch.title || "未命名" : target?.title || "分镜修改"}
                    </span>
                    {isDone && (
                      <span className="border border-[#FFC400]/50 bg-[#FFC400]/10 px-1.5 py-0.5 font-mono text-[9px] text-[#FFC400]">
                        已定稿
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => onJumpToPanel(patch.itemId)}
                    className="font-mono text-[10px] text-muted underline-offset-2 hover:text-fg hover:underline"
                  >
                    定位 {code}
                  </button>
                </div>

                {/* Metadata chips diff */}
                {(patch.shotSize !== undefined ||
                  patch.cameraAngle !== undefined ||
                  patch.chainPrev !== undefined) && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5 font-mono text-[10px]">
                    {patch.shotSize !== undefined && (
                      <span className="border border-line bg-[#090A0B] px-1.5 py-0.5 text-fg">
                        景别：{target?.shotSize ? `${target.shotSize} → ` : ""}
                        {patch.shotSize || "清除"}
                      </span>
                    )}
                    {patch.cameraAngle !== undefined && (
                      <span className="border border-line bg-[#090A0B] px-1.5 py-0.5 text-fg">
                        机位：{target?.cameraAngle ? `${target.cameraAngle} → ` : ""}
                        {patch.cameraAngle || "清除"}
                      </span>
                    )}
                    {patch.chainPrev !== undefined && (
                      <span className="border border-line bg-[#090A0B] px-1.5 py-0.5 text-fg">
                        承接上格：{patch.chainPrev ? "ON" : "OFF"}
                      </span>
                    )}
                  </div>
                )}

                {nextPrompt !== undefined && (
                  <div className="mt-2 space-y-1 border-l-2 border-[#FFC400] pl-2.5">
                    {target?.prompt && target.prompt !== nextPrompt && (
                      <p className="line-clamp-2 text-[11px] text-subtle line-through">
                        {target.prompt}
                      </p>
                    )}
                    <p className="whitespace-pre-wrap text-xs leading-relaxed text-fg">
                      {nextPrompt}
                    </p>
                  </div>
                )}

                {patch.negativePrompt !== undefined && (
                  <div className="mt-1.5 text-[11px] text-muted">
                    <span className="font-mono text-[10px] text-subtle">NEGATIVE · </span>
                    {patch.negativePrompt || "（清空）"}
                  </div>
                )}

                {patch.dialogue !== undefined && (
                  <div className="mt-1.5 border-l-2 border-muted pl-2 text-xs text-fg">
                    <span className="font-mono text-[10px] text-muted">对白 · </span>
                    {patch.dialogue ? `“${patch.dialogue}”` : "（清空）"}
                  </div>
                )}
              </div>
            );
          })}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            {singlePatch && singleTarget ? (
              <>
                <button
                  type="button"
                  disabled={disabled || applying || selectedCount === 0}
                  onClick={() =>
                    void onAdoptPatches(turn.id, selectedPatchList, {
                      ...(hasGlobalPatch && applyGlobalStyle && resolvedGlobalStyle
                        ? { globalStylePrompt: resolvedGlobalStyle }
                        : {}),
                    })
                  }
                  className="inline-flex h-7 items-center gap-1.5 border border-[#3B3E42] bg-g2 px-2.5 text-xs font-semibold text-fg hover:border-fg hover:bg-g3 disabled:opacity-45"
                >
                  <Check className="size-3.5" />
                  采纳到 {singleTarget.code}
                </button>
                <button
                  type="button"
                  disabled={disabled || applying || selectedCount === 0}
                  onClick={() =>
                    void onAdoptPatches(turn.id, selectedPatchList, {
                      ...(hasGlobalPatch && applyGlobalStyle && resolvedGlobalStyle
                        ? { globalStylePrompt: resolvedGlobalStyle }
                        : {}),
                      regenerateItemId: singleTarget.id,
                    })
                  }
                  className="inline-flex h-7 items-center gap-1.5 bg-fg px-2.5 text-xs font-bold text-black hover:bg-white disabled:opacity-45"
                >
                  <Play className="size-3" />
                  采纳并重绘 {singleTarget.code}
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={disabled || applying || selectedCount === 0}
                onClick={() =>
                  void onAdoptPatches(turn.id, selectedPatchList, {
                    ...(hasGlobalPatch && applyGlobalStyle && resolvedGlobalStyle
                      ? { globalStylePrompt: resolvedGlobalStyle }
                      : {}),
                  })
                }
                className="inline-flex h-7 items-center gap-1.5 bg-fg px-3 text-xs font-bold text-black hover:bg-white disabled:opacity-45"
              >
                <Check className="size-3.5" />
                批量采纳选中 ({selectedCount} 项)
              </button>
            )}
          </div>
        </div>
      )}

      {/* Global style only (no panelPatches) */}
      {patches.length === 0 && hasGlobalPatch && newPanels.length === 0 && (
        <div className="flex justify-end">
          <button
            type="button"
            disabled={disabled || applying || !applyGlobalStyle}
            onClick={() =>
              void onAdoptPatches(turn.id, [], {
                globalStylePrompt: resolvedGlobalStyle,
              })
            }
            className="inline-flex h-7 items-center gap-1.5 bg-fg px-3 text-xs font-bold text-black hover:bg-white disabled:opacity-45"
          >
            <Check className="size-3.5" />
            更新全话画风前缀
          </button>
        </div>
      )}

      {/* New Panels (Story Split) */}
      {newPanels.length > 0 && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between text-[11px] text-muted">
            <span className="font-mono uppercase">
              拆解分镜草案 · {newPanels.length} 格
            </span>
          </div>

          <div className="flex max-h-[320px] flex-col gap-1.5 overflow-y-auto pr-0.5">
            {newPanels.map((panel, idx) => {
              const promptText =
                lang === "en"
                  ? panel.promptEn || panel.promptZh
                  : panel.promptZh || panel.promptEn;
              return (
                <div
                  key={`${idx}-${panel.title || ""}`}
                  className="border border-line bg-g1 p-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="border border-[#3B3E42] bg-[#090A0B] px-1.5 py-0.5 font-mono text-[10px] font-bold text-fg">
                        #{String(idx + 1).padStart(2, "0")}
                      </span>
                      {panel.title && (
                        <span className="truncate text-xs font-bold text-fg">
                          {panel.title}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1 font-mono text-[10px] text-muted">
                      {panel.shotSize && (
                        <span className="border border-line bg-[#090A0B] px-1.5 py-0.5">
                          {panel.shotSize}
                        </span>
                      )}
                      {panel.cameraAngle && (
                        <span className="border border-line bg-[#090A0B] px-1.5 py-0.5">
                          {panel.cameraAngle}
                        </span>
                      )}
                      {panel.chainPrev && (
                        <span className="border border-line bg-[#090A0B] px-1.5 py-0.5 text-fg">
                          承接上格
                        </span>
                      )}
                    </div>
                  </div>
                  <p className="mt-1.5 whitespace-pre-wrap text-xs leading-relaxed text-fg">
                    {promptText}
                  </p>
                  {panel.dialogue && (
                    <p className="mt-1 border-l-2 border-muted pl-2 text-xs text-muted">
                      “{panel.dialogue}”
                    </p>
                  )}
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={disabled || applying}
              onClick={() =>
                void onAdoptNewPanels(
                  turn.id,
                  newPanels.map((p) => ({
                    title: p.title ?? "",
                    shotSize: p.shotSize ?? "",
                    cameraAngle: p.cameraAngle ?? "",
                    prompt:
                      lang === "en"
                        ? p.promptEn || p.promptZh
                        : p.promptZh || p.promptEn,
                    negativePrompt: p.negativePrompt ?? "",
                    dialogue: p.dialogue ?? "",
                    chainPrev: p.chainPrev ?? idxDefaultChain(newPanels, p),
                  })),
                  {
                    mode: "append",
                    ...(hasGlobalPatch && applyGlobalStyle && resolvedGlobalStyle
                      ? { globalStylePrompt: resolvedGlobalStyle }
                      : {}),
                  }
                )
              }
              className="inline-flex h-7 items-center gap-1.5 border border-[#3B3E42] bg-g2 px-2.5 text-xs font-semibold text-fg hover:border-fg hover:bg-g3 disabled:opacity-45"
            >
              <Plus className="size-3.5" />
              追加到末尾 ({newPanels.length} 格)
            </button>
            <button
              type="button"
              disabled={disabled || applying || draftCount === 0}
              title={
                draftCount === 0
                  ? "当前没有未生成的空白草稿格可替换"
                  : `替换当前的 ${draftCount} 个未生成草稿格`
              }
              onClick={() =>
                void onAdoptNewPanels(
                  turn.id,
                  newPanels.map((p) => ({
                    title: p.title ?? "",
                    shotSize: p.shotSize ?? "",
                    cameraAngle: p.cameraAngle ?? "",
                    prompt:
                      lang === "en"
                        ? p.promptEn || p.promptZh
                        : p.promptZh || p.promptEn,
                    negativePrompt: p.negativePrompt ?? "",
                    dialogue: p.dialogue ?? "",
                    chainPrev: p.chainPrev ?? idxDefaultChain(newPanels, p),
                  })),
                  {
                    mode: "replace_drafts",
                    ...(hasGlobalPatch && applyGlobalStyle && resolvedGlobalStyle
                      ? { globalStylePrompt: resolvedGlobalStyle }
                      : {}),
                  }
                )
              }
              className="inline-flex h-7 items-center gap-1.5 bg-fg px-3 text-xs font-bold text-black hover:bg-white disabled:opacity-45"
            >
              <Layers className="size-3.5" />
              替换未生草稿 ({draftCount})
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function idxDefaultChain<T>(arr: T[], item: T): boolean {
  return arr.indexOf(item) > 0;
}

export function CrossBatchChat({
  visible,
  batch,
  activeItem,
  chatProviders,
  chatProvidersLoaded = true,
  isAdmin,
  disabled,
  turns,
  onTurnsChange,
  onApplyPanelPatches,
  onApplyNewPanels,
  onJumpToPanel,
  prefillPrompt,
}: {
  visible: boolean;
  batch: GenerationBatchDTO;
  activeItem: GenerationBatchItemDTO | null;
  chatProviders: AvailableAiProviderOption[];
  chatProvidersLoaded?: boolean;
  isAdmin: boolean;
  disabled: boolean;
  turns: BatchChatTurn[];
  onTurnsChange: (turns: BatchChatTurn[]) => void;
  onApplyPanelPatches: (
    patches: Array<{ itemId: string; patch: PatchBatchItemInput }>,
    options?: { globalStylePrompt?: string; regenerateItemId?: string }
  ) => Promise<void>;
  onApplyNewPanels: (
    panels: Array<Partial<PatchBatchItemInput>>,
    options: { mode: "append" | "replace_drafts"; globalStylePrompt?: string }
  ) => Promise<void>;
  onJumpToPanel: (itemId: string) => void;
  prefillPrompt?: { id: number; text: string; scope?: "panel" | "batch" } | null;
}) {
  const [scope, setScope] = React.useState<"panel" | "batch">(
    activeItem ? "panel" : "batch"
  );
  const [attachOutputImage, setAttachOutputImage] = React.useState(false);
  const [draft, setDraft] = React.useState("");
  const [busyTurnId, setBusyTurnId] = React.useState<string | null>(null);
  const [applyingTurnId, setApplyingTurnId] = React.useState<string | null>(null);

  const defaultProvider = React.useMemo(
    () =>
      chatProviders.find(
        (p) => p.scope === "USER" && p.capability === "CHAT" && p.isDefault
      ) ??
      chatProviders.find((p) => p.scope === "USER" && p.capability === "CHAT") ??
      chatProviders.find((p) => p.scope === "USER" && p.isDefault) ??
      chatProviders.find((p) => p.scope === "USER") ??
      chatProviders.find((p) => p.capability === "CHAT" && p.isDefault) ??
      chatProviders.find((p) => p.capability === "CHAT") ??
      chatProviders.find((p) => p.isDefault) ??
      chatProviders[0] ??
      null,
    [chatProviders]
  );
  const [selectedProviderId, setSelectedProviderId] = React.useState<string>(
    defaultProvider?.id ?? ""
  );
  const selectedProvider = React.useMemo(
    () =>
      chatProviders.find((p) => p.id === selectedProviderId) ??
      defaultProvider,
    [chatProviders, defaultProvider, selectedProviderId]
  );
  const [selectedModelId, setSelectedModelId] = React.useState<string>(
    defaultProvider?.defaultModel || defaultProvider?.models[0] || ""
  );

  // If async fetch later brings in a dedicated CHAT provider while we only had a fallback BOTH provider,
  // auto-switch once unless user has already explicitly picked a provider.
  const userPickedProviderRef = React.useRef(false);
  React.useEffect(() => {
    if (!userPickedProviderRef.current && defaultProvider) {
      setSelectedProviderId(defaultProvider.id);
      setSelectedModelId(defaultProvider.defaultModel || defaultProvider.models[0] || "");
      return;
    }
    if (!selectedProvider) {
      setSelectedProviderId("");
      setSelectedModelId("");
      return;
    }
    if (selectedProvider.id !== selectedProviderId) {
      setSelectedProviderId(selectedProvider.id);
    }
    const models = selectedProvider.models ?? [];
    if (!selectedModelId || (models.length > 0 && !models.includes(selectedModelId))) {
      setSelectedModelId(selectedProvider.defaultModel || models[0] || "");
    }
  }, [defaultProvider, selectedModelId, selectedProvider, selectedProviderId]);

  React.useEffect(() => {
    if (!activeItem && scope === "panel") {
      setScope("batch");
    }
  }, [activeItem, scope]);

  const inputRef = React.useRef<HTMLTextAreaElement>(null);
  const bottomRef = React.useRef<HTMLDivElement>(null);
  const abortRef = React.useRef<AbortController | null>(null);
  const turnsRef = React.useRef(turns);
  turnsRef.current = turns;

  React.useEffect(() => {
    if (!prefillPrompt) return;
    if (prefillPrompt.scope) {
      setScope(prefillPrompt.scope === "panel" && !activeItem ? "batch" : prefillPrompt.scope);
    }
    if (prefillPrompt.text) {
      setDraft(prefillPrompt.text);
    }
    window.setTimeout(() => {
      inputRef.current?.focus();
    }, 30);
  }, [activeItem, prefillPrompt]);

  React.useEffect(() => {
    if (visible) {
      bottomRef.current?.scrollIntoView({ block: "end" });
    }
  }, [turns.length, visible]);

  React.useEffect(() => () => abortRef.current?.abort(), []);

  const items = batch.items ?? [];
  const canInspectActiveImage =
    scope === "panel" && Boolean(activeItem?.outputMedia?.url);

  const commitTurns = React.useCallback(
    (updater: (prev: BatchChatTurn[]) => BatchChatTurn[]) => {
      const next = updater(turnsRef.current);
      turnsRef.current = next;
      onTurnsChange(next);
    },
    [onTurnsChange]
  );

  const sendMessage = async (rawText: string, overrideScope?: "panel" | "batch") => {
    const text = rawText.trim();
    if (!text || busyTurnId || disabled) return;
    if (chatProviders.length === 0) return;

    const effectiveScope: "panel" | "batch" =
      (overrideScope ?? scope) === "panel" && activeItem ? "panel" : "batch";
    const inspectTarget =
      effectiveScope === "panel" && attachOutputImage && activeItem?.outputMedia?.url
        ? activeItem
        : null;

    const recentMessages = turnsRef.current
      .slice(-4)
      .flatMap((t) => {
        const out: Array<{ role: "user" | "assistant"; text: string }> = [
          { role: "user", text: t.message.slice(0, 4000) },
        ];
        const summary = t.insight || t.result?.insight;
        if (summary) {
          out.push({ role: "assistant", text: summary.slice(0, 4000) });
        }
        return out;
      })
      .slice(-8);

    const turnId = makeTurnId();
    const newTurn: BatchChatTurn = {
      id: turnId,
      message: text,
      scope: effectiveScope,
      scopeLabel:
        effectiveScope === "panel" && activeItem
          ? activeItem.code
          : `整话 (${items.length} 格)`,
      ...(inspectTarget ? { inspectedCode: inspectTarget.code } : {}),
      progress: "正在连接 AI 助手…",
    };

    commitTurns((prev) => [...prev, newTurn]);
    setDraft("");
    setBusyTurnId(turnId);

    const controller = new AbortController();
    abortRef.current = controller;

    const patchTurn = (patch: Partial<BatchChatTurn>) => {
      commitTurns((prev) =>
        prev.map((t) => (t.id === turnId ? { ...t, ...patch } : t))
      );
    };

    try {
      await streamAiAssist(
        {
          action: "enhance",
          ...(selectedProvider?.id ? { providerId: selectedProvider.id } : {}),
          ...(selectedModelId ? { modelId: selectedModelId } : {}),
          prompt: text,
          batchWorkbench: {
            batchId: batch.id,
            scope: effectiveScope,
            ...(activeItem?.id ? { activeItemId: activeItem.id } : {}),
            ...(inspectTarget ? { inspectItemId: inspectTarget.id } : {}),
            messages: recentMessages,
          },
        },
        {
          signal: controller.signal,
          onEvent: (event) => {
            if (event.type === "step") {
              patchTurn({ progress: event.step });
            } else if (event.type === "insight") {
              patchTurn({ insight: event.insight });
            } else if (event.type === "clarify") {
              patchTurn({
                progress: undefined,
                insight: event.insight || event.question,
                candidates: event.candidates,
              });
            } else if (event.type === "result") {
              patchTurn({
                progress: undefined,
                insight: event.data.insight,
                result: event.data,
              });
            } else if (event.type === "error") {
              patchTurn({
                progress: undefined,
                error: event.message,
              });
            }
          },
        }
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        patchTurn({ progress: undefined, error: "已停止生成" });
      } else {
        patchTurn({
          progress: undefined,
          error: err instanceof Error ? err.message : "AI 辅助请求失败",
        });
      }
    } finally {
      abortRef.current = null;
      setBusyTurnId((cur) => (cur === turnId ? null : cur));
    }
  };

  const handleAdoptPatches = async (
    turnId: string,
    patches: Array<{ itemId: string; patch: PatchBatchItemInput }>,
    options?: { globalStylePrompt?: string; regenerateItemId?: string }
  ) => {
    setApplyingTurnId(turnId);
    try {
      await onApplyPanelPatches(patches, options);
      commitTurns((prev) =>
        prev.map((t) => (t.id === turnId ? { ...t, adopted: true } : t))
      );
    } finally {
      setApplyingTurnId(null);
    }
  };

  const handleAdoptNewPanels = async (
    turnId: string,
    panels: Array<Partial<PatchBatchItemInput>>,
    options: { mode: "append" | "replace_drafts"; globalStylePrompt?: string }
  ) => {
    setApplyingTurnId(turnId);
    try {
      await onApplyNewPanels(panels, options);
      commitTurns((prev) =>
        prev.map((t) => (t.id === turnId ? { ...t, adopted: true } : t))
      );
    } finally {
      setApplyingTurnId(null);
    }
  };

  return (
    <section
      aria-label="分镜 AI 对话润色"
      className="flex min-h-0 flex-1 flex-col bg-g1"
    >
      {/* L1 Header */}
      <div className="flex h-[34px] shrink-0 items-center justify-between gap-2 border-b border-[#3B3E42] bg-g2 px-3.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="grid size-[18px] shrink-0 place-items-center border border-[#3B3E42] bg-[#090A0B] font-mono text-[10px] font-bold text-[#FFC400]">
            ✦
          </span>
          <span className="truncate text-xs font-bold text-fg">AI 分镜助手</span>
          <span className="font-mono text-[10px] uppercase text-subtle">CHAT</span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {chatProviders.length > 0 && (
            <>
              <Select
                value={selectedProvider?.id || ""}
                disabled={Boolean(busyTurnId)}
                onValueChange={(val) => {
                  userPickedProviderRef.current = true;
                  setSelectedProviderId(val);
                  const next = chatProviders.find((p) => p.id === val);
                  setSelectedModelId(next?.defaultModel || next?.models[0] || "");
                }}
              >
                <SelectTrigger className="h-6 w-[116px] border-line bg-[#090A0B] px-2 font-mono text-[10px]">
                  <SelectValue placeholder="文本渠道" />
                </SelectTrigger>
                <SelectContent>
                  {chatProviders.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {selectedProvider && selectedProvider.models.length > 0 && (
                <Select
                  value={selectedModelId}
                  disabled={Boolean(busyTurnId)}
                  onValueChange={setSelectedModelId}
                >
                  <SelectTrigger className="h-6 w-[132px] border-line bg-[#090A0B] px-2 font-mono text-[10px]">
                    <SelectValue placeholder="模型" />
                  </SelectTrigger>
                  <SelectContent>
                    {selectedProvider.models.map((m) => (
                      <SelectItem key={m} value={m}>
                        {m}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </>
          )}

          {turns.length > 0 && (
            <button
              type="button"
              disabled={Boolean(busyTurnId)}
              onClick={() => onTurnsChange([])}
              className="inline-flex h-6 items-center gap-1 border border-line bg-g1 px-2 font-mono text-[10px] text-muted hover:border-muted hover:text-fg disabled:opacity-45"
            >
              <Trash2 className="size-3" />
              清空
            </button>
          )}
        </div>
      </div>

      {/* Scope & Visual Context Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-g0 px-3.5 py-2">
        <div className="flex items-center gap-1.5">
          <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-subtle">
            作用域
          </span>
          <div className="inline-flex border border-line bg-g1">
            <button
              type="button"
              disabled={!activeItem}
              onClick={() => setScope("panel")}
              className={cn(
                "h-6 border-r border-[#1D1F21] px-2.5 text-[11px] transition-colors disabled:opacity-40",
                scope === "panel"
                  ? "bg-g4 font-semibold text-fg"
                  : "text-muted hover:text-fg"
              )}
            >
              当前格 {activeItem ? `(${activeItem.code})` : ""}
            </button>
            <button
              type="button"
              onClick={() => setScope("batch")}
              className={cn(
                "h-6 px-2.5 text-[11px] transition-colors",
                scope === "batch"
                  ? "bg-g4 font-semibold text-fg"
                  : "text-muted hover:text-fg"
              )}
            >
              整话 ({items.length} 格)
            </button>
          </div>
        </div>

        <button
          type="button"
          disabled={!canInspectActiveImage}
          onClick={() => setAttachOutputImage((v) => !v)}
          title={
            !activeItem
              ? "请先选择分镜格"
              : !activeItem.outputMedia?.url
                ? `${activeItem.code} 尚未生成成图`
                : `让 AI 视觉查看 ${activeItem.code} 的当前成图`
          }
          className={cn(
            "inline-flex h-6 items-center gap-1.5 border px-2 text-[11px] transition-colors disabled:cursor-not-allowed disabled:opacity-40",
            attachOutputImage && canInspectActiveImage
              ? "border-[#FFC400] bg-g2 font-semibold text-fg"
              : "border-line bg-g1 text-muted hover:text-fg"
          )}
        >
          {attachOutputImage && canInspectActiveImage && activeItem?.outputMedia ? (
            <span className="relative block size-3.5 overflow-hidden border border-line">
              <LoadingImage
                src={activeItem.outputMedia.thumbUrl || activeItem.outputMedia.url}
                alt={activeItem.code}
                compact
                imageClassName="object-cover"
              />
            </span>
          ) : (
            <Eye className="size-3" />
          )}
          <span>附带 {activeItem?.code ?? "当前格"} 成图</span>
        </button>
      </div>

      {/* Missing Chat Provider Notice */}
      {chatProvidersLoaded && chatProviders.length === 0 && (
        <div className="flex items-center justify-between gap-3 border-b border-line bg-[#111214] px-3.5 py-2.5 text-xs text-muted">
          <div className="flex items-center gap-2">
            <AlertCircle className="size-4 shrink-0 text-[#FFC400]" />
            <span>暂无可用文本对话渠道（CHAT / BOTH），请先配置文本模型渠道后再使用 AI 润色对话。</span>
          </div>
          <Link
            href={isAdmin ? "/admin?tab=ai" : "/profile"}
            className="shrink-0 border border-line bg-g2 px-2.5 py-1 font-semibold text-fg hover:border-fg"
          >
            去配置
          </Link>
        </div>
      )}

      {/* Message List */}
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        {turns.length === 0 ? (
          <div className="mx-auto flex max-w-[640px] flex-col gap-4 py-4">
            <div className="border border-line bg-g0 p-4">
              <div className="flex items-center gap-2">
                <Sparkles className="size-4 text-[#FFC400]" />
                <span className="text-sm font-bold text-fg">
                  直接在分镜工作台里润色、拆解与批量调优
                </span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-muted">
                支持结合当前故事《{batch.title}》的共享画风、前后格画面与对白上下文：
                你可以单格精修、全话中译英、批量改光影氛围，或把一段剧情直接拆解成多格分镜。
              </p>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                disabled={chatProviders.length === 0 || disabled}
                onClick={() => {
                  setScope("batch");
                  setDraft("把下面这段剧情拆成 5 格漫画分镜（含景别、机位、画面提示词和对白）：\n");
                  inputRef.current?.focus();
                }}
                className="flex flex-col items-start gap-1 border border-line bg-g0 p-3 text-left transition-colors hover:border-[#3B3E42] hover:bg-g2 disabled:opacity-45"
              >
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-fg">
                  <Film className="size-3.5 text-[#FFC400]" />
                  拆解故事成 5 格分镜
                </span>
                <span className="text-[11px] text-muted">
                  输入剧情梗概，一次产出全套分镜与镜头参数
                </span>
              </button>

              <button
                type="button"
                disabled={chatProviders.length === 0 || disabled || !activeItem}
                onClick={() =>
                  void sendMessage(
                    "润色当前格的画面提示词，补全景别与机位建议，并保持与前后格角色和光影连贯。",
                    "panel"
                  )
                }
                className="flex flex-col items-start gap-1 border border-line bg-g0 p-3 text-left transition-colors hover:border-[#3B3E42] hover:bg-g2 disabled:opacity-45"
              >
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-fg">
                  <Sparkles className="size-3.5 text-[#FFC400]" />
                  润色当前格 {activeItem?.code ?? ""} 并补镜头
                </span>
                <span className="text-[11px] text-muted">
                  自动读取邻居格上下文，不重复堆砌共享画风与对白
                </span>
              </button>

              <button
                type="button"
                disabled={chatProviders.length === 0 || disabled || items.length === 0}
                onClick={() =>
                  void sendMessage(
                    "请将全话分镜的画面提示词和共享画风前缀统一翻译并润色为专业英文生图提示词（保持各槽位职责分离）。",
                    "batch"
                  )
                }
                className="flex flex-col items-start gap-1 border border-line bg-g0 p-3 text-left transition-colors hover:border-[#3B3E42] hover:bg-g2 disabled:opacity-45"
              >
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-fg">
                  <RefreshCw className="size-3.5 text-fg" />
                  全话中译英并统一画风
                </span>
                <span className="text-[11px] text-muted">
                  生成英文精修稿，支持按格勾选 Diff 批量应用
                </span>
              </button>

              <button
                type="button"
                disabled={chatProviders.length === 0 || disabled || items.length === 0}
                onClick={() =>
                  void sendMessage(
                    "请检查当前全话分镜的角色特征、服装、光影和镜头节奏连贯性，指出潜在断层并给出修改建议。",
                    "batch"
                  )
                }
                className="flex flex-col items-start gap-1 border border-line bg-g0 p-3 text-left transition-colors hover:border-[#3B3E42] hover:bg-g2 disabled:opacity-45"
              >
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-fg">
                  <ImagePlus className="size-3.5 text-fg" />
                  检查全话连贯性与镜头节奏
                </span>
                <span className="text-[11px] text-muted">
                  只评估不强改，必要时给出逐格优化方案
                </span>
              </button>
            </div>
          </div>
        ) : (
          <div className="mx-auto flex max-w-[760px] flex-col gap-4">
            {turns.map((turn) => (
              <div key={turn.id} className="flex flex-col gap-2">
                {/* User message */}
                <div className="flex flex-col items-end gap-1">
                  <div className="flex items-center gap-1.5 font-mono text-[10px] text-subtle">
                    <span className="border border-line bg-g0 px-1.5 py-0.5 text-muted">
                      {turn.scopeLabel}
                    </span>
                    {turn.inspectedCode && (
                      <span className="border border-[#FFC400]/50 bg-g0 px-1.5 py-0.5 text-[#FFC400]">
                        含 {turn.inspectedCode} 成图
                      </span>
                    )}
                  </div>
                  <div className="max-w-[85%] border border-[#3B3E42] bg-g2 px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap text-fg">
                    {turn.message}
                  </div>
                </div>

                {/* Assistant response */}
                <div className="border border-line bg-g0 p-3.5">
                  {turn.progress && (
                    <div className="flex items-center justify-between gap-2 text-xs text-muted">
                      <div className="flex items-center gap-2">
                        <Loader2 className="size-3.5 animate-spin text-[#FFC400]" />
                        <span>{turn.progress}</span>
                      </div>
                      {busyTurnId === turn.id && (
                        <button
                          type="button"
                          onClick={() => abortRef.current?.abort()}
                          className="inline-flex items-center gap-1 border border-line bg-g1 px-2 py-0.5 font-mono text-[10px] text-danger hover:border-danger"
                        >
                          <Square className="size-2.5 fill-current" />
                          停止
                        </button>
                      )}
                    </div>
                  )}

                  {turn.error && (
                    <div className="flex items-center justify-between gap-2 text-xs text-danger">
                      <span>{turn.error}</span>
                      <button
                        type="button"
                        disabled={Boolean(busyTurnId)}
                        onClick={() => void sendMessage(turn.message, turn.scope)}
                        className="border border-line bg-g1 px-2 py-0.5 font-mono text-[10px] text-fg hover:border-fg disabled:opacity-45"
                      >
                        重试
                      </button>
                    </div>
                  )}

                  {turn.insight && (
                    <div className="text-xs leading-relaxed whitespace-pre-wrap text-fg">
                      {turn.insight}
                    </div>
                  )}

                  {turn.candidates && turn.candidates.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {turn.candidates.map((cand) => (
                        <button
                          key={cand}
                          type="button"
                          disabled={Boolean(busyTurnId)}
                          onClick={() => void sendMessage(cand, turn.scope)}
                          className="border border-[#FFC400]/60 bg-g1 px-2.5 py-1 font-mono text-[11px] text-[#FFC400] transition-colors hover:bg-[#FFC400] hover:text-black disabled:opacity-45"
                        >
                          {cand}
                        </button>
                      ))}
                    </div>
                  )}

                  {turn.result?.batchSuggestion && (
                    <SuggestionCard
                      turn={turn}
                      batch={batch}
                      disabled={disabled || Boolean(busyTurnId)}
                      applying={applyingTurnId === turn.id}
                      onAdoptPatches={handleAdoptPatches}
                      onAdoptNewPanels={handleAdoptNewPanels}
                      onJumpToPanel={onJumpToPanel}
                    />
                  )}
                </div>
              </div>
            ))}
            <div ref={bottomRef} />
          </div>
        )}
      </div>

      {/* Composer Footer */}
      <div className="shrink-0 border-t border-[#3B3E42] bg-g0 p-3">
        <div className="mx-auto flex max-w-[760px] items-end gap-2">
          <Textarea
            ref={inputRef}
            value={draft}
            disabled={disabled || chatProviders.length === 0}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void sendMessage(draft);
              }
            }}
            placeholder={
              scope === "panel" && activeItem
                ? `针对 ${activeItem.code} 提出修改、润色或翻译要求…（Enter 发送，Shift+Enter 换行）`
                : "输入故事梗概拆解分镜，或对全话提示词提出批量修改要求…（Enter 发送）"
            }
            rows={2}
            className="min-h-[56px] max-h-[140px] flex-1 resize-y border-line bg-g1 px-3 py-2 text-xs leading-relaxed text-fg focus:border-[#3B3E42]"
          />

          {busyTurnId ? (
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="flex h-[56px] w-[72px] shrink-0 flex-col items-center justify-center gap-1 border border-danger bg-g1 text-[11px] font-semibold text-danger hover:bg-danger/10"
            >
              <Square className="size-3.5 fill-current" />
              停止
            </button>
          ) : (
            <button
              type="button"
              disabled={!draft.trim() || disabled || chatProviders.length === 0}
              onClick={() => void sendMessage(draft)}
              className="flex h-[56px] w-[72px] shrink-0 flex-col items-center justify-center gap-1 border border-fg bg-fg text-[11px] font-bold text-black transition-colors hover:bg-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ArrowUp className="size-4" />
              发送
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
