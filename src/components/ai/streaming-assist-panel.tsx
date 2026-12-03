"use client";

import * as React from "react";
import {
  AlertCircle,
  Check,
  Loader2,
  RefreshCw,
  Sparkles,
  Square,
  X,
} from "lucide-react";
import type { AiAssistAction } from "@/types/api";
import { Button } from "@/components/ui/button";
import { Input, fieldBase } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

export interface StreamingAssistDraft {
  title?: string;
  category?: string;
  promptZh: string;
  promptEn: string;
  negativePrompt?: string;
  tagsText?: string;
  modelId?: string;
  providerName?: string;
}

export interface StreamingAssistState {
  status: "idle" | "running" | "clarify" | "ready" | "error";
  action?: AiAssistAction;
  step?: string;
  detail?: string;
  insight?: string;
  streamText: string;
  error?: string;
  clarification?: { question: string; candidates: string[] };
  draft?: StreamingAssistDraft;
}

export const INITIAL_STREAMING_ASSIST_STATE: StreamingAssistState = {
  status: "idle",
  streamText: "",
};

export function StreamingAssistPanel({
  state,
  mode,
  categories,
  primaryLang = "en",
  onChangePrimaryLang,
  onChangeDraft,
  onCancel,
  onRegenerate,
  onDiscard,
  onAdopt,
  onPickClarification,
  className,
}: {
  state: StreamingAssistState;
  mode: "single" | "full";
  categories?: Array<{ key: string; label: string }>;
  primaryLang?: "en" | "zh";
  onChangePrimaryLang?: (lang: "en" | "zh") => void;
  onChangeDraft: (patch: Partial<StreamingAssistDraft>) => void;
  onCancel: () => void;
  onRegenerate: () => void;
  onDiscard: () => void;
  onAdopt: () => void;
  onPickClarification?: (candidate: string) => void;
  className?: string;
}) {
  if (state.status === "idle") return null;

  const activeSinglePrompt =
    state.draft &&
    (primaryLang === "zh"
      ? state.draft.promptZh || state.draft.promptEn
      : state.draft.promptEn || state.draft.promptZh);

  return (
    <div
      className={cn(
        "animate-fade-in flex flex-col gap-2.5 border border-accent/70 bg-g1 p-3",
        className
      )}
    >
      {/* Header status bar */}
      <div className="flex items-center justify-between gap-2 border-b border-line pb-2">
        <div className="flex min-w-0 items-center gap-2">
          {state.status === "running" ? (
            <Loader2 className="size-3.5 shrink-0 animate-spin text-accent" />
          ) : state.status === "error" ? (
            <AlertCircle className="size-3.5 shrink-0 text-danger" />
          ) : (
            <Sparkles className="size-3.5 shrink-0 text-accent" />
          )}
          <span className="truncate font-mono text-[11px] font-medium text-fg">
            {state.status === "running"
              ? state.step || "正在处理…"
              : state.status === "clarify"
                ? "请确认识别目标"
                : state.status === "error"
                  ? "AI 辅助执行失败"
                  : `建议稿已就绪${state.draft?.modelId ? ` · ${state.draft.modelId}` : ""}`}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {state.status === "running" ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-6 px-2 font-mono text-[11px] text-danger hover:bg-g2"
              onClick={onCancel}
            >
              <Square className="size-3 fill-current" />
              取消
            </Button>
          ) : (
            <button
              type="button"
              onClick={onDiscard}
              aria-label="关闭建议面板"
              className="inline-flex size-6 items-center justify-center text-muted hover:bg-g2 hover:text-fg"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Live visual/polish insight */}
      {state.insight && (
        <div className="border-l-2 border-accent bg-g0 px-2.5 py-1.5 text-xs leading-relaxed text-fg">
          <span className="font-mono text-[10px] uppercase text-accent">
            分析结论 ·{" "}
          </span>
          {state.insight}
        </div>
      )}

      {/* Streaming raw preview while running */}
      {state.status === "running" && state.streamText && (
        <div className="max-h-24 overflow-y-auto border border-line bg-g0 p-2 font-sans text-[11px] leading-relaxed text-muted">
          {state.streamText.slice(-420)}
        </div>
      )}

      {/* Clarification state */}
      {state.status === "clarify" && state.clarification && (
        <div className="flex flex-col gap-2 border border-accent bg-g0 p-2.5">
          <p className="text-xs leading-relaxed text-fg">
            {state.clarification.question}
          </p>
          {state.clarification.candidates.length > 0 && onPickClarification && (
            <div className="flex flex-wrap gap-1.5">
              {state.clarification.candidates.map((cand) => (
                <button
                  key={cand}
                  type="button"
                  onClick={() => onPickClarification(cand)}
                  className="border border-accent bg-g1 px-2.5 py-1 font-mono text-[11px] text-accent transition-colors hover:bg-accent hover:text-black"
                >
                  {cand}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Error state */}
      {state.status === "error" && (
        <div className="flex items-center justify-between gap-2 border border-danger/60 bg-g0 p-2.5 text-xs text-danger">
          <span className="min-w-0 flex-1">{state.error}</span>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="h-7 shrink-0 px-2.5 text-[11px]"
            onClick={onRegenerate}
          >
            <RefreshCw className="size-3" />
            重试
          </Button>
        </div>
      )}

      {/* Editable draft */}
      {state.status === "ready" && state.draft && (
        <div className="flex flex-col gap-2.5">
          {mode === "single" ? (
            <>
              {(state.draft.promptEn || state.draft.promptZh) && (
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="swiss-mono text-[10px]">
                      建议画面提示词（可编辑，点击采用后写回）
                    </span>
                    {state.draft.promptZh &&
                      state.draft.promptEn &&
                      onChangePrimaryLang && (
                        <div className="flex border border-line bg-g0">
                          <button
                            type="button"
                            onClick={() => onChangePrimaryLang("en")}
                            className={cn(
                              "border-r border-line px-1.5 py-0.5 font-mono text-[10px]",
                              primaryLang === "en"
                                ? "bg-accent font-bold text-black"
                                : "text-muted hover:text-fg"
                            )}
                          >
                            EN
                          </button>
                          <button
                            type="button"
                            onClick={() => onChangePrimaryLang("zh")}
                            className={cn(
                              "px-1.5 py-0.5 font-mono text-[10px]",
                              primaryLang === "zh"
                                ? "bg-accent font-bold text-black"
                                : "text-muted hover:text-fg"
                            )}
                          >
                            中文
                          </button>
                        </div>
                      )}
                  </div>
                  <Textarea
                    rows={4}
                    value={activeSinglePrompt ?? ""}
                    onChange={(e) =>
                      onChangeDraft(
                        primaryLang === "zh"
                          ? { promptZh: e.target.value }
                          : { promptEn: e.target.value }
                      )
                    }
                    className="min-h-20 bg-g0 font-sans text-[12px]"
                  />
                </div>
              )}

              {state.draft.negativePrompt !== undefined && (
                <div className="flex flex-col gap-1">
                  <span className="swiss-mono text-[10px]">
                    建议负向提示词
                  </span>
                  <Input
                    value={state.draft.negativePrompt}
                    onChange={(e) =>
                      onChangeDraft({ negativePrompt: e.target.value })
                    }
                    className="h-8 bg-g0 font-sans text-[11px]"
                  />
                </div>
              )}
            </>
          ) : (
            <div className="flex flex-col gap-2">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {state.draft.title !== undefined && (
                  <div className="flex flex-col gap-1">
                    <span className="swiss-mono text-[10px]">建议标题</span>
                    <Input
                      value={state.draft.title}
                      onChange={(e) => onChangeDraft({ title: e.target.value })}
                      className="h-8 bg-g0 text-xs"
                    />
                  </div>
                )}
                {state.draft.category !== undefined && categories && (
                  <div className="flex flex-col gap-1">
                    <span className="swiss-mono text-[10px]">建议分类</span>
                    <select
                      value={state.draft.category}
                      onChange={(e) =>
                        onChangeDraft({ category: e.target.value })
                      }
                      className={cn(fieldBase, "h-8 bg-g0 px-2.5 text-xs")}
                    >
                      {categories.map((c) => (
                        <option key={c.key} value={c.key}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-1">
                <span className="swiss-mono text-[10px]">建议中文提示词</span>
                <Textarea
                  rows={3}
                  value={state.draft.promptZh}
                  onChange={(e) => onChangeDraft({ promptZh: e.target.value })}
                  className="min-h-16 bg-g0 text-xs"
                />
              </div>

              <div className="flex flex-col gap-1">
                <span className="swiss-mono text-[10px]">建议英文提示词</span>
                <Textarea
                  rows={3}
                  value={state.draft.promptEn}
                  onChange={(e) => onChangeDraft({ promptEn: e.target.value })}
                  className="min-h-16 bg-g0 font-sans text-[11.5px]"
                />
              </div>

              {state.draft.negativePrompt !== undefined && (
                <div className="flex flex-col gap-1">
                  <span className="swiss-mono text-[10px]">建议负向提示词</span>
                  <Input
                    value={state.draft.negativePrompt}
                    onChange={(e) =>
                      onChangeDraft({ negativePrompt: e.target.value })
                    }
                    className="h-8 bg-g0 font-sans text-[11px]"
                  />
                </div>
              )}

              {state.draft.tagsText !== undefined && (
                <div className="flex flex-col gap-1">
                  <span className="swiss-mono text-[10px]">建议标签</span>
                  <Input
                    value={state.draft.tagsText}
                    onChange={(e) =>
                      onChangeDraft({ tagsText: e.target.value })
                    }
                    placeholder="用逗号或顿号分隔"
                    className="h-8 bg-g0 font-mono text-[11px]"
                  />
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-1.5 pt-1">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 px-2.5 text-xs text-muted"
              onClick={onDiscard}
            >
              放弃
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="h-7 px-2.5 text-xs"
              onClick={onRegenerate}
            >
              <RefreshCw className="size-3" />
              重新生成
            </Button>
            <Button
              type="button"
              size="sm"
              variant="primary"
              className="h-7 px-3 text-xs"
              onClick={onAdopt}
            >
              <Check className="size-3" />
              采用
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
