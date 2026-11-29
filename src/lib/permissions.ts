import { and, eq, inArray, or, sql, type SQL } from "drizzle-orm";
import { getDb } from "@/db";
import { mediaAssets, prompts } from "@/db/schema";
import { getPublicSiteSettings } from "@/lib/settings";
import type { PublicSiteSettings, SafeUser, Visibility } from "@/types/api";

export function canViewPrompt(
  user: SafeUser | null,
  prompt: { visibility: Visibility; authorId: string },
  settings?: PublicSiteSettings
): boolean {
  if (user?.role === "ADMIN") {
    return true;
  }
  if (user) {
    if (prompt.visibility === "PUBLIC" || prompt.visibility === "AUTH_ONLY") {
      return true;
    }
    return prompt.authorId === user.id;
  }
  const site = settings ?? getPublicSiteSettings();
  return site.allowGuestBrowse && prompt.visibility === "PUBLIC";
}

export function canEditPrompt(
  user: SafeUser | null,
  prompt: { authorId: string }
): boolean {
  if (!user) return false;
  return user.role === "ADMIN" || prompt.authorId === user.id;
}

export function canViewMedia(
  user: SafeUser | null,
  asset: { visibility: Visibility; ownerId: string | null },
  settings?: PublicSiteSettings
): boolean {
  if (user?.role === "ADMIN") {
    return true;
  }
  if (user && asset.ownerId && asset.ownerId === user.id) {
    return true;
  }
  if (asset.visibility === "PRIVATE") {
    return false;
  }
  if (asset.visibility === "AUTH_ONLY") {
    return Boolean(user);
  }
  // PUBLIC
  if (user) {
    return true;
  }
  const site = settings ?? getPublicSiteSettings();
  return site.allowGuestBrowse;
}

export function buildPromptVisibilityWhere(
  user: SafeUser | null,
  settings?: PublicSiteSettings
): SQL | undefined {
  if (user?.role === "ADMIN") {
    return undefined;
  }
  if (user) {
    return or(
      eq(prompts.visibility, "PUBLIC"),
      eq(prompts.visibility, "AUTH_ONLY"),
      and(eq(prompts.visibility, "PRIVATE"), eq(prompts.authorId, user.id))
    );
  }
  const site = settings ?? getPublicSiteSettings();
  if (!site.allowGuestBrowse) {
    return sql`1 = 0`;
  }
  return eq(prompts.visibility, "PUBLIC");
}

const VISIBILITY_RANK: Record<Visibility, number> = {
  PRIVATE: 0,
  AUTH_ONLY: 1,
  PUBLIC: 2,
};

/**
 * Synchronizes visibility of media assets attached to prompts so that
 * making a prompt PRIVATE/AUTH_ONLY immediately tightens access to its media.
 */
export function syncMediaVisibility(
  mediaIds: string[],
  fallbackVisibility: Visibility
): void {
  const uniqueIds = Array.from(new Set(mediaIds.filter(Boolean)));
  if (uniqueIds.length === 0) return;

  const db = getDb();
  const allPrompts = db
    .select({
      visibility: prompts.visibility,
      coverMediaId: prompts.coverMediaId,
      extraMediaIds: prompts.extraMediaIds,
    })
    .from(prompts)
    .all();

  const bestVisibility = new Map<string, Visibility>();
  const targetSet = new Set(uniqueIds);

  for (const p of allPrompts) {
    const referenced: string[] = [];
    if (p.coverMediaId && targetSet.has(p.coverMediaId)) {
      referenced.push(p.coverMediaId);
    }
    try {
      const extras = JSON.parse(p.extraMediaIds || "[]") as string[];
      for (const id of extras) {
        if (targetSet.has(id)) referenced.push(id);
      }
    } catch {
      // ignore malformed json
    }

    for (const id of referenced) {
      const current = bestVisibility.get(id);
      if (
        !current ||
        VISIBILITY_RANK[p.visibility] > VISIBILITY_RANK[current]
      ) {
        bestVisibility.set(id, p.visibility);
      }
    }
  }

  for (const id of uniqueIds) {
    const nextVis = bestVisibility.get(id) ?? fallbackVisibility;
    db.update(mediaAssets)
      .set({ visibility: nextVis })
      .where(inArray(mediaAssets.id, [id]))
      .run();
  }
}
