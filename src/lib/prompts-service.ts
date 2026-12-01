import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db";
import {
  mediaAssets,
  prompts,
  promptTags,
  tags,
  users,
} from "@/db/schema";
import { generateId } from "@/lib/crypto";
import { clevelandCreditSchema } from "@/lib/external-artworks/cleveland";
import { canEditPrompt, canViewMedia, VISIBILITY_RANK } from "@/lib/permissions";
import { getPublicSiteSettings } from "@/lib/settings";
import type {
  MediaAssetDTO,
  PromptItemDTO,
  SafeUser,
  TagDTO,
  Visibility,
} from "@/types/api";

export function toMediaAssetDTO(
  row: typeof mediaAssets.$inferSelect
): MediaAssetDTO {
  return {
    id: row.id,
    url: `/api/media/${row.id}?variant=original`,
    thumbUrl: `/api/media/${row.id}?variant=thumb`,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    width: row.width ?? null,
    height: row.height ?? null,
    visibility: row.visibility,
    ownerId: row.ownerId ?? null,
    createdAt: row.createdAt,
  };
}

export function slugifyTag(name: string): string {
  const trimmed = name.trim().toLowerCase();
  const slug = trimmed
    .replace(/[\s_]+/g, "-")
    .replace(/[^\p{L}\p{N}-]+/gu, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return slug || `tag-${Date.now().toString(36)}`;
}

const TAG_PALETTE = [
  "#8b5cf6",
  "#ec4899",
  "#06b6d4",
  "#f59e0b",
  "#10b981",
  "#6366f1",
  "#f43f5e",
  "#14b8a6",
];

function pickTagColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return TAG_PALETTE[Math.abs(hash) % TAG_PALETTE.length];
}

export function setPromptTags(promptId: string, rawTagNames: string[]): void {
  const db = getDb();
  const normalizedNames = Array.from(
    new Set(
      rawTagNames
        .map((t) => t.trim())
        .filter((t) => t.length > 0 && t.length <= 40)
    )
  ).slice(0, 20);

  db.delete(promptTags).where(eq(promptTags.promptId, promptId)).run();
  if (normalizedNames.length === 0) return;

  const now = Date.now();
  for (const name of normalizedNames) {
    const slug = slugifyTag(name);
    let tagRow = db
      .select()
      .from(tags)
      .where(eq(tags.name, name))
      .get();

    if (!tagRow) {
      tagRow = db.select().from(tags).where(eq(tags.slug, slug)).get();
    }

    if (!tagRow) {
      const id = generateId();
      try {
        db.insert(tags)
          .values({
            id,
            name,
            slug,
            color: pickTagColor(name),
            createdAt: now,
          })
          .run();
        tagRow = db.select().from(tags).where(eq(tags.id, id)).get();
      } catch {
        tagRow =
          db.select().from(tags).where(eq(tags.name, name)).get() ??
          db.select().from(tags).where(eq(tags.slug, slug)).get();
      }
    }

    if (tagRow) {
      db.insert(promptTags)
        .values({ promptId, tagId: tagRow.id })
        .onConflictDoNothing()
        .run();
    }
  }
}

export function parseExtraMediaIds(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((x): x is string => typeof x === "string" && x.length > 0);
    }
  } catch {
    // ignore malformed json
  }
  return [];
}

export function hydratePrompts(
  rows: Array<typeof prompts.$inferSelect>,
  viewer: SafeUser | null
): PromptItemDTO[] {
  if (rows.length === 0) return [];
  const db = getDb();

  const promptIds = rows.map((r) => r.id);
  const authorIds = Array.from(new Set(rows.map((r) => r.authorId)));

  const mediaIdSet = new Set<string>();
  const extraIdsByPrompt = new Map<string, string[]>();
  for (const r of rows) {
    if (r.coverMediaId) mediaIdSet.add(r.coverMediaId);
    const extras = parseExtraMediaIds(r.extraMediaIds);
    extraIdsByPrompt.set(r.id, extras);
    for (const id of extras) mediaIdSet.add(id);
  }

  const authorRows = db
    .select({
      id: users.id,
      username: users.username,
      displayName: users.displayName,
      avatarUrl: users.avatarUrl,
    })
    .from(users)
    .where(inArray(users.id, authorIds))
    .all();
  const authorMap = new Map(authorRows.map((a) => [a.id, a]));

  const mediaIds = Array.from(mediaIdSet);
  const mediaMap = new Map<string, MediaAssetDTO>();
  if (mediaIds.length > 0) {
    const site = getPublicSiteSettings();
    const assetRows = db
      .select()
      .from(mediaAssets)
      .where(inArray(mediaAssets.id, mediaIds))
      .all();
    for (const a of assetRows) {
      if (canViewMedia(viewer, a, site)) {
        mediaMap.set(a.id, toMediaAssetDTO(a));
      }
    }
  }

  const tagJoins = db
    .select({
      promptId: promptTags.promptId,
      id: tags.id,
      name: tags.name,
      slug: tags.slug,
      color: tags.color,
    })
    .from(promptTags)
    .innerJoin(tags, eq(promptTags.tagId, tags.id))
    .where(inArray(promptTags.promptId, promptIds))
    .all();

  const tagsByPrompt = new Map<string, TagDTO[]>();
  for (const tj of tagJoins) {
    const list = tagsByPrompt.get(tj.promptId) ?? [];
    list.push({
      id: tj.id,
      name: tj.name,
      slug: tj.slug,
      color: tj.color ?? null,
    });
    tagsByPrompt.set(tj.promptId, list);
  }

  return rows.map((row) => {
    const author = authorMap.get(row.authorId) ?? {
      id: row.authorId,
      username: "unknown",
      displayName: "未知用户",
      avatarUrl: null,
    };
    const extraIds = (extraIdsByPrompt.get(row.id) ?? []).filter((id) => mediaMap.has(id));
    const extraMedia = extraIds
      .map((id) => mediaMap.get(id))
      .filter((m): m is MediaAssetDTO => Boolean(m));
    let externalCredit: PromptItemDTO["externalCredit"];
    if (row.sourceType === "EXTERNAL_IMPORT" && row.sourceMeta) {
      try {
        externalCredit = clevelandCreditSchema.safeParse(JSON.parse(row.sourceMeta)).data;
      } catch {
        // A damaged metadata record should not hide the card.
      }
    }

    return {
      id: row.id,
      title: row.title,
      category: row.category,
      visibility: row.visibility,
      promptZh: row.promptZh,
      promptEn: row.promptEn,
      negativePrompt: row.negativePrompt,
      notes: row.notes,
      modelHint: row.modelHint ?? null,
      aspectRatio: row.aspectRatio ?? null,
      coverMediaId: row.coverMediaId && mediaMap.has(row.coverMediaId) ? row.coverMediaId : null,
      coverMedia: row.coverMediaId ? (mediaMap.get(row.coverMediaId) ?? null) : null,
      extraMediaIds: extraIds,
      extraMedia,
      sourceType: row.sourceType,
      ...(externalCredit ? { externalCredit } : {}),
      authorId: row.authorId,
      author: {
        id: author.id,
        username: author.username,
        displayName: author.displayName,
        avatarUrl: author.avatarUrl ?? null,
      },
      tags: tagsByPrompt.get(row.id) ?? [],
      isFeatured: row.isFeatured,
      isNsfw: Boolean(row.isNsfw),
      copyCount: row.copyCount,
      canEdit: canEditPrompt(viewer, row),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  });
}

export function getPromptByIdHydrated(
  id: string,
  viewer: SafeUser | null
): PromptItemDTO | null {
  const db = getDb();
  const row = db.select().from(prompts).where(eq(prompts.id, id)).get();
  if (!row) return null;
  return hydratePrompts([row], viewer)[0] ?? null;
}

export function verifyMediaForPrompt(
  mediaIds: string[],
  user: SafeUser,
  visibility: Visibility
): { valid: boolean; missingIds: string[] } {
  const uniqueIds = Array.from(new Set(mediaIds.filter(Boolean)));
  if (uniqueIds.length === 0) return { valid: true, missingIds: [] };

  const db = getDb();
  const rows = db
    .select()
    .from(mediaAssets)
    .where(inArray(mediaAssets.id, uniqueIds))
    .all();

  const foundMap = new Map(rows.map((r) => [r.id, r]));
  const missingIds: string[] = [];

  for (const id of uniqueIds) {
    const asset = foundMap.get(id);
    if (!asset) {
      missingIds.push(id);
      continue;
    }
    if (
      user.role !== "ADMIN" &&
      asset.ownerId !== user.id &&
      (asset.visibility === "PRIVATE" ||
        VISIBILITY_RANK[asset.visibility] < VISIBILITY_RANK[visibility])
    ) {
      missingIds.push(id);
    }
  }

  return { valid: missingIds.length === 0, missingIds };
}

export function incrementPromptCopyCount(promptId: string): number {
  const db = getDb();
  db.update(prompts)
    .set({ copyCount: sql`${prompts.copyCount} + 1` })
    .where(and(eq(prompts.id, promptId)))
    .run();
  const row = db
    .select({ copyCount: prompts.copyCount })
    .from(prompts)
    .where(eq(prompts.id, promptId))
    .get();
  return row?.copyCount ?? 0;
}
