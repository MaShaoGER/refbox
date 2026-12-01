"use client";

import * as React from "react";
import type { PromptItemDTO, TagDTO, TagsListResponse } from "@/types/api";
import { api } from "@/hooks/api";
import { useAuth } from "@/components/auth-provider";
import { useNsfw } from "@/components/nsfw-provider";
import { ReferenceEditorModal } from "./reference-editor-modal";
import {
  emitPromptSaved,
  OPEN_EDITOR_EVENT,
  type OpenEditorDetail,
  type ReferenceEditorDraft,
} from "./events";

/**
 * Global editor host mounted in RootLayout so "+ 新建参考" in Navbar
 * and "收录至参考库" in /workbench work on every route without duplication.
 */
export function GlobalReferenceEditor() {
  const { user } = useAuth();
  const { showNsfw } = useNsfw();
  const [open, setOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<PromptItemDTO | null>(null);
  const [draft, setDraft] = React.useState<ReferenceEditorDraft | null>(null);
  const [suggestedTags, setSuggestedTags] = React.useState<TagDTO[]>([]);

  React.useEffect(() => {
    const onOpen = (e: Event) => {
      const detail = (e as CustomEvent<OpenEditorDetail>).detail;
      setEditing(detail?.item ?? null);
      setDraft(detail?.draft ?? null);
      setOpen(true);
    };
    window.addEventListener(OPEN_EDITOR_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EDITOR_EVENT, onOpen);
  }, []);

  React.useEffect(() => {
    if (!open || !user) return;
    let active = true;
    api<TagsListResponse>(`/api/tags${showNsfw ? "?includeNsfw=1" : ""}`)
      .then((res) => {
        if (active) setSuggestedTags(res.items);
      })
      .catch(() => {
        /* non-blocking */
      });
    return () => {
      active = false;
    };
  }, [open, user, showNsfw]);

  if (!user) return null;

  return (
    <ReferenceEditorModal
      open={open}
      onOpenChange={setOpen}
      editing={editing}
      initialDraft={draft}
      suggestedTags={suggestedTags}
      onSaved={(item, mode) => emitPromptSaved({ item, mode })}
    />
  );
}
