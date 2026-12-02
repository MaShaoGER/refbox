import { eq } from "drizzle-orm";
import { z } from "zod";
import { QUICK_TAGS_BY_CATEGORY } from "@/components/gallery/quick-tags";
import { getDb, getSqlite } from "@/db";
import { prompts, promptTags, siteSettings, tags } from "@/db/schema";
import { listCategories } from "@/lib/categories";
import { buildPromptVisibilityWhere } from "@/lib/permissions";
import { resolveCanonicalTagRow } from "@/lib/tags-service";
import type { QuickTagConfigMap, QuickTagsConfigResponse, SafeUser } from "@/types/api";

const SETTINGS_KEY = "quick_tags_config";

const scopesSchema = z.record(
  z.string().min(1).max(40).refine((key) =>
    key === key.trim() && key !== "__CUSTOM__" && !Object.hasOwn(Object.prototype, key),
    "快速标签分类标识无效"
  ),
  z.array(z.string().trim().min(1))
);

export const updateQuickTagsConfigSchema = z.object({ scopes: scopesSchema });

export class QuickTagsConfigError extends Error {}

function readSavedConfig(): QuickTagsConfigResponse {
  const row = getDb().select().from(siteSettings)
    .where(eq(siteSettings.key, SETTINGS_KEY)).get();
  return row
    ? { scopes: scopesSchema.parse(JSON.parse(row.value)), updatedAt: row.updatedAt }
    : { scopes: {}, updatedAt: null };
}

export function getQuickTagsConfig(user: SafeUser | null): QuickTagsConfigResponse {
  const config = readSavedConfig();
  const scopes = { ...QUICK_TAGS_BY_CATEGORY, ...config.scopes };
  if (user?.role === "ADMIN" || config.updatedAt === null) return { ...config, scopes };

  const visibleTags = getDb().selectDistinct({ category: prompts.category, name: tags.name })
    .from(prompts)
    .innerJoin(promptTags, eq(promptTags.promptId, prompts.id))
    .innerJoin(tags, eq(tags.id, promptTags.tagId))
    .where(buildPromptVisibilityWhere(user))
    .all();

  const allNames = new Set<string>();
  const namesByCategory = new Map<string, Set<string>>([["ALL", allNames]]);
  for (const { category, name } of visibleTags) {
    const normalized = name.toLowerCase();
    allNames.add(normalized);
    const categoryNames = namesByCategory.get(category) ?? new Set<string>();
    categoryNames.add(normalized);
    namesByCategory.set(category, categoryNames);
  }

  const visibleScopes = Object.fromEntries(Object.entries(scopes).flatMap(([key, names]) => {
    const visibleNames = namesByCategory.get(key);
    if (!visibleNames && !Object.hasOwn(QUICK_TAGS_BY_CATEGORY, key)) return [];
    return [[key, names.filter((name) => visibleNames?.has(name.toLowerCase()))]];
  }));
  return { ...config, scopes: visibleScopes };
}

export function saveQuickTagsConfig(scopes: QuickTagConfigMap): QuickTagsConfigResponse {
  const db = getDb();
  return getSqlite().transaction(() => {
    const previous = readSavedConfig().scopes;
    const validScopes = new Set([
      ...Object.keys(QUICK_TAGS_BY_CATEGORY),
      ...Object.keys(previous),
      ...listCategories(true).map(({ key }) => key),
    ]);
    const tagNames = new Set(db.select({ name: tags.name }).from(tags).all()
      .map(({ name }) => name.toLowerCase()));

    const savedScopes = Object.fromEntries(Object.entries(scopes).map(([key, names]) => {
      if (!validScopes.has(key)) throw new QuickTagsConfigError(`快速标签分类不存在：${key}`);
      const retainedNames = new Set([
        ...(QUICK_TAGS_BY_CATEGORY[key] ?? []),
        ...(previous[key] ?? []),
      ].map((name) => name.toLowerCase()));
      const seen = new Set<string>();
      const ordered = names.flatMap((name) => {
        const canonical = resolveCanonicalTagRow(name);
        const resolvedName = canonical ? canonical.name : name;
        const normalized = resolvedName.toLowerCase();
        if (!tagNames.has(normalized) && !retainedNames.has(normalized)) {
          throw new QuickTagsConfigError(`标签不存在：${name}`);
        }
        if (seen.has(normalized)) return [];
        seen.add(normalized);
        return [resolvedName];
      });
      return [key, ordered];
    }));

    const updatedAt = Date.now();
    const value = JSON.stringify(savedScopes);
    db.insert(siteSettings).values({ key: SETTINGS_KEY, value, updatedAt })
      .onConflictDoUpdate({ target: siteSettings.key, set: { value, updatedAt } })
      .run();

    return { scopes: { ...QUICK_TAGS_BY_CATEGORY, ...savedScopes }, updatedAt };
  }).immediate();
}
