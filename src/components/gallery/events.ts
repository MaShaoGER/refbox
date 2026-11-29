"use client";

import type { PromptCategory, PromptItemDTO, Visibility } from "@/types/api";

export const OPEN_EDITOR_EVENT = "refbox:open-editor";
export const PROMPT_SAVED_EVENT = "refbox:prompt-saved";
export const PROMPT_DELETED_EVENT = "refbox:prompt-deleted";

export interface ReferenceEditorDraft {
  title?: string;
  category?: PromptCategory;
  visibility?: Visibility;
  promptZh?: string;
  promptEn?: string;
  negativePrompt?: string;
  modelHint?: string | null;
  aspectRatio?: string | null;
  coverMediaId?: string | null;
  previewUrl?: string | null;
  tags?: string[];
  notes?: string;
  sourceType?: "MANUAL" | "GENERATED";
  generationJobId?: string | null;
}

export interface OpenEditorDetail {
  item?: PromptItemDTO | null;
  draft?: ReferenceEditorDraft | null;
}

export interface PromptSavedDetail {
  item: PromptItemDTO;
  mode: "create" | "edit";
}

/** Open the global Create Reference modal (or Edit when an item is given). */
export function openCreateReference(
  item?: PromptItemDTO | null,
  draft?: ReferenceEditorDraft | null
) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<OpenEditorDetail>(OPEN_EDITOR_EVENT, {
      detail: { item: item ?? null, draft: draft ?? null },
    })
  );
}

export function openCreateReferenceWithDraft(draft: ReferenceEditorDraft) {
  openCreateReference(null, draft);
}

export function emitPromptSaved(detail: PromptSavedDetail) {
  window.dispatchEvent(new CustomEvent<PromptSavedDetail>(PROMPT_SAVED_EVENT, { detail }));
}

export function emitPromptDeleted(id: string) {
  window.dispatchEvent(new CustomEvent<{ id: string }>(PROMPT_DELETED_EVENT, { detail: { id } }));
}
