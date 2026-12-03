import { asc, desc, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { collectionItems, collections, mediaAssets, prompts } from "@/db/schema";
import { generateId } from "@/lib/crypto";
import { canViewMedia, canViewPrompt } from "@/lib/permissions";
import { hydratePrompts, toMediaAssetDTO } from "@/lib/prompts-service";
import { getPublicSiteSettings } from "@/lib/settings";
import type {
  CollectionDetailDTO,
  CollectionDTO,
  MediaAssetDTO,
  PublicSiteSettings,
  SafeUser,
  Visibility,
} from "@/types/api";

export function hydrateCollections(
  rows: Array<typeof collections.$inferSelect>,
  viewer: SafeUser | null,
  promptIdForCheck?: string
): CollectionDTO[] {
  if (rows.length === 0) return [];
  const db = getDb();
  const site = getPublicSiteSettings();
  const items = db
    .select({
      collectionId: collectionItems.collectionId,
      promptId: prompts.id,
      promptVisibility: prompts.visibility,
      authorId: prompts.authorId,
      cover: mediaAssets,
    })
    .from(collectionItems)
    .innerJoin(prompts, eq(collectionItems.promptId, prompts.id))
    .leftJoin(mediaAssets, eq(prompts.coverMediaId, mediaAssets.id))
    .where(inArray(collectionItems.collectionId, rows.map((row) => row.id)))
    .orderBy(asc(collectionItems.addedAt), asc(collectionItems.promptId))
    .all();
  const countMap = new Map<string, number>();
  const containsSet = new Set<string>();
  const coverMap = new Map<string, MediaAssetDTO>();
  for (const item of items) {
    if (!canViewPrompt(viewer, { visibility: item.promptVisibility, authorId: item.authorId }, site)) {
      continue;
    }
    const { collectionId, promptId, cover } = item;
    countMap.set(collectionId, (countMap.get(collectionId) ?? 0) + 1);
    if (promptId === promptIdForCheck) containsSet.add(collectionId);
    if (cover && !coverMap.has(collectionId) && canViewMedia(viewer, cover, site)) {
      coverMap.set(collectionId, toMediaAssetDTO(cover));
    }
  }

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    description: row.description,
    visibility: row.visibility,
    ownerId: row.ownerId,
    coverMedia: coverMap.get(row.id) ?? null,
    itemCount: countMap.get(row.id) ?? 0,
    ...(promptIdForCheck ? { containsPrompt: containsSet.has(row.id) } : {}),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }));
}

export function listUserCollections(
  user: SafeUser,
  promptIdForCheck?: string
): CollectionDTO[] {
  const db = getDb();
  const rows = db
    .select()
    .from(collections)
    .where(eq(collections.ownerId, user.id))
    .orderBy(desc(collections.updatedAt), desc(collections.createdAt))
    .all();
  return hydrateCollections(rows, user, promptIdForCheck);
}

export function createCollectionForUser(
  user: SafeUser,
  input: { name: string; description?: string; visibility?: Visibility }
): CollectionDTO {
  const db = getDb();
  const now = Date.now();
  const id = generateId();
  db.insert(collections)
    .values({
      id,
      name: input.name.trim(),
      description: (input.description ?? "").trim(),
      visibility: input.visibility ?? "PRIVATE",
      ownerId: user.id,
      createdAt: now,
      updatedAt: now,
    })
    .run();

  const row = db.select().from(collections).where(eq(collections.id, id)).get()!;
  return hydrateCollections([row], user)[0]!;
}

export function canAccessCollection(
  collection: typeof collections.$inferSelect,
  viewer: SafeUser | null,
  site?: PublicSiteSettings
): boolean {
  return canViewPrompt(viewer, { visibility: collection.visibility, authorId: collection.ownerId }, site);
}

export function getCollectionDetail(
  collectionId: string,
  viewer: SafeUser | null
): CollectionDetailDTO | null {
  const db = getDb();
  const row = db
    .select()
    .from(collections)
    .where(eq(collections.id, collectionId))
    .get();
  const site = getPublicSiteSettings();
  if (!row || !canAccessCollection(row, viewer, site)) return null;
  const joined = db
    .select({ prompt: prompts })
    .from(collectionItems)
    .innerJoin(prompts, eq(collectionItems.promptId, prompts.id))
    .where(eq(collectionItems.collectionId, collectionId))
    .orderBy(desc(collectionItems.addedAt))
    .all();

  const visiblePrompts = joined
    .map((j) => j.prompt)
    .filter((p) => canViewPrompt(viewer, p, site));

  return {
    collection: hydrateCollections([row], viewer)[0]!,
    items: hydratePrompts(visiblePrompts, viewer),
  };
}
