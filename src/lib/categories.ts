import { eq } from "drizzle-orm";
import { getDb, getSqlite } from "@/db";
import { promptCategories, prompts } from "@/db/schema";
import { getCategoryMeta } from "@/components/labels";
import { PROMPT_CATEGORIES, type PromptCategoryDTO } from "@/types/api";

type CategoryRow = typeof promptCategories.$inferSelect;

export type CategoryChange =
  | { action: "create"; key: string; label: string; color: string | null }
  | { action: "edit"; source: string; key: string; label: string; color: string | null }
  | { action: "merge"; sources: string[]; target: string }
  | { action: "move"; key: string; direction: -1 | 1 };

export class CategoryConflict extends Error {}

export function listCategories(includeDiscovered = false, visibleKeys: string[] = []): PromptCategoryDTO[] {
  const db = getDb();
  const rows = db.select().from(promptCategories).all();
  const catalog = new Map(rows.map((row) => [row.key, row]));
  const visible = new Set(visibleKeys);
  const discovered = includeDiscovered
    ? db.selectDistinct({ key: prompts.category }).from(prompts).orderBy(prompts.category).all().map(({ key }) => key)
    : visibleKeys;
  const reserved = new Set(["", "ALL", "NONE", "__CUSTOM__"]);
  const fallbackKeys = [...new Set([...PROMPT_CATEGORIES, ...discovered.filter((key) => !reserved.has(key))])];
  const fallbackOrder = new Map(fallbackKeys.map((key, position) => [key, position]));

  return [
    ...rows.filter((row) => !row.mergedInto && (includeDiscovered || row.listed || visible.has(row.key))).map(({ key, label, color, position }) => ({
      key, label, color, position,
    })),
    ...fallbackKeys.flatMap((key, position) => catalog.has(key) ? [] : [{
      key,
      label: getCategoryMeta(key).zh,
      color: null,
      position,
    }]),
  ].sort((a, b) => a.position - b.position || (fallbackOrder.get(a.key) ?? -1) - (fallbackOrder.get(b.key) ?? -1)
    || a.key.localeCompare(b.key));
}

export function resolveCategory(key: string): string {
  // Category changes flatten redirects in the same transaction.
  const row = getDb().select({ mergedInto: promptCategories.mergedInto })
    .from(promptCategories).where(eq(promptCategories.key, key)).get();
  return row?.mergedInto ?? key;
}

export function changeCategory(change: CategoryChange): PromptCategoryDTO[] {
  const db = getDb();
  const upsert = (row: CategoryRow) => db.insert(promptCategories).values(row)
    .onConflictDoUpdate({ target: promptCategories.key, set: row }).run();

  return getSqlite().transaction(() => {
    const categories = listCategories(true);
    const byKey = new Map(categories.map((category) => [category.key, category]));
    const getActive = (key: string) => {
      const entry = byKey.get(key);
      if (!entry) throw new CategoryConflict("分类已变化，请刷新后重试");
      return entry;
    };
    const checkNewKey = (key: string) => {
      if (byKey.has(key) || resolveCategory(key) !== key) {
        throw new CategoryConflict("此分类标识已使用。合并已有分类请使用合并操作");
      }
    };
    const redirect = (source: PromptCategoryDTO, target: string) => {
      db.update(prompts).set({ category: target, updatedAt: Date.now() })
        .where(eq(prompts.category, source.key)).run();
      db.update(promptCategories).set({ mergedInto: target })
        .where(eq(promptCategories.mergedInto, source.key)).run();
      upsert({ ...source, listed: false, mergedInto: target });
    };

    switch (change.action) {
      case "create": {
        checkNewKey(change.key);
        const position = (categories.at(-1)?.position ?? -1) + 1;
        upsert({ key: change.key, label: change.label, color: change.color, position, listed: true, mergedInto: null });
        break;
      }
      case "edit": {
        const source = getActive(change.source);
        if (change.key !== source.key) {
          checkNewKey(change.key);
          redirect(source, change.key);
        }
        upsert({
          key: change.key, label: change.label, color: change.color,
          position: source.position, listed: true, mergedInto: null,
        });
        break;
      }
      case "merge": {
        const target = getActive(change.target);
        const sources = [...new Set(change.sources)].map(getActive);
        if (sources.some((source) => source.key === target.key)) {
          throw new CategoryConflict("合并目标不能同时是来源分类");
        }
        for (const source of sources) redirect(source, target.key);
        break;
      }
      case "move": {
        getActive(change.key);
        const from = categories.findIndex(({ key }) => key === change.key);
        const to = from + change.direction;
        if (to < 0 || to >= categories.length) break;
        [categories[from], categories[to]] = [categories[to], categories[from]];
        const listed = new Set(listCategories().map(({ key }) => key));
        categories.forEach((category, position) => upsert({
          ...category, position, listed: listed.has(category.key), mergedInto: null,
        }));
        break;
      }
    }

    return listCategories(true);
  }).immediate();
}
