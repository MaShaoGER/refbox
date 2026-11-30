"use client";

import * as React from "react";
import { useAuth } from "@/components/auth-provider";
import { PROMPT_DELETED_EVENT, PROMPT_SAVED_EVENT } from "@/components/gallery/events";
import { getCategoryMeta } from "@/components/labels";
import { api } from "@/hooks/api";
import { PROMPT_CATEGORIES, type PromptCategoryDTO } from "@/types/api";

const initial = PROMPT_CATEGORIES.map((key, position) => ({
  key, position, label: getCategoryMeta(key).zh, color: null,
}));
const CategoryCatalog = React.createContext<PromptCategoryDTO[]>(initial);
export const CATEGORY_CATALOG_CHANGED = "refbox:category-catalog-changed";

export function CategoryCatalogProvider({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const [items, setItems] = React.useState<PromptCategoryDTO[]>(initial);
  React.useEffect(() => {
    setItems(initial);
    if (loading) return;
    let current: AbortController | undefined;
    const load = () => {
      current?.abort();
      const request = new AbortController();
      current = request;
      api<{ items: PromptCategoryDTO[] }>("/api/categories", { signal: request.signal })
        .then(({ items }) => {
          if (!request.signal.aborted) setItems(items);
        })
        .catch(() => {});
    };
    load();
    const events = [CATEGORY_CATALOG_CHANGED, PROMPT_SAVED_EVENT, PROMPT_DELETED_EVENT];
    for (const event of events) window.addEventListener(event, load);
    return () => {
      current?.abort();
      for (const event of events) window.removeEventListener(event, load);
    };
  }, [loading, user?.id]);
  return <CategoryCatalog.Provider value={items}>{children}</CategoryCatalog.Provider>;
}

export function useCategoryCatalog() {
  const categories = React.useContext(CategoryCatalog);
  const meta = React.useMemo(() => {
    const byKey = new Map(categories.map((item) => [item.key, item]));
    return (key: string) => {
      const fallback = getCategoryMeta(key);
      const item = byKey.get(key);
      const zh = item?.label ?? fallback.zh;
      return {
        zh,
        en: zh === fallback.zh ? fallback.en : undefined,
        dot: fallback.dot,
        color: item?.color ?? undefined,
      };
    };
  }, [categories]);
  return { categories, meta };
}
