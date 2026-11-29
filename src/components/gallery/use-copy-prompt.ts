"use client";

import * as React from "react";
import { toast } from "sonner";
import type { PromptItemDTO } from "@/types/api";
import { api } from "@/hooks/api";
import { copyText } from "@/components/labels";

export type CopyLang = "zh" | "en" | "negative";

export function promptTextFor(item: PromptItemDTO, lang: CopyLang) {
  if (lang === "negative") return item.negativePrompt;
  if (lang === "zh") return item.promptZh || item.promptEn;
  return item.promptEn || item.promptZh;
}

/**
 * Copies a prompt to clipboard and records the copy on the server.
 * `onCopied` receives the new server copyCount.
 */
export function useCopyPrompt(onCopied?: (id: string, copyCount: number) => void) {
  const cb = React.useRef(onCopied);
  cb.current = onCopied;

  return React.useCallback(async (item: PromptItemDTO, lang: CopyLang) => {
    const text = promptTextFor(item, lang);
    if (!text?.trim()) {
      toast.message(lang === "negative" ? "暂无负面提示词" : "该参考暂无提示词内容");
      return false;
    }
    const ok = await copyText(text);
    if (!ok) {
      toast.error("复制失败，请手动选择文本复制");
      return false;
    }
    toast.success(
      lang === "zh" ? "已复制中文提示词" : lang === "en" ? "English prompt copied" : "已复制负面提示词",
      { duration: 1600 }
    );
    if (lang !== "negative") {
      try {
        const res = await api<{ copyCount: number }>(`/api/prompts/${item.id}/copy`, {
          method: "POST",
        });
        cb.current?.(item.id, res.copyCount);
      } catch {
        /* non-blocking */
      }
    }
    return true;
  }, []);
}
