import path from "node:path";
import { and, desc, eq, inArray, ne, or, sql, type SQL } from "drizzle-orm";
import { getDb, getSqlite } from "@/db";
import {
  batchImportItems,
  mediaAssets,
  prompts,
  promptTags,
  tags,
} from "@/db/schema";
import { captionBufferForBatch } from "@/lib/ai/service";
import { listCategories, resolveCategory } from "@/lib/categories";
import { generateId } from "@/lib/crypto";
import {
  canPublishWithVisibility,
  syncMediaVisibility,
} from "@/lib/permissions";
import { setPromptTags, toMediaAssetDTO } from "@/lib/prompts-service";
import { getQuickTagsConfig } from "@/lib/quick-tags";
import { parseTagMeta, resolveCanonicalTagNames } from "@/lib/tags-service";
import { deleteMediaAssetIfUnreferenced } from "@/lib/storage/cleanup";
import { deriveTitleFromFilename } from "@/lib/storage/path-utils";
import { readOriginalMediaBytes } from "@/lib/storage/service";
import { syncPromptSidecar } from "@/lib/storage/sidecar";
import {
  uploadImageBuffer,
  validateAndNormalizeImageBuffer,
} from "@/lib/storage/upload";
import type {
  BatchImportItemDTO,
  BatchImportListResponse,
  BatchImportStatus,
  MediaAssetDTO,
  SafeUser,
  TargetExtractMode,
  Visibility,
} from "@/types/api";

export class BatchServiceError extends Error {
  status: number;
  code: string;
  details?: unknown;
  constructor(message: string, status = 400, code = "BATCH_ERROR", details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export type BatchImportRow = typeof batchImportItems.$inferSelect;

function parseTagsJson(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed
        .filter((x): x is string => typeof x === "string")
        .map((x) => x.trim())
        .filter(Boolean)
        .slice(0, 20);
    }
  } catch {
    /* ignore */
  }
  return [];
}

function normalizeTags(raw: string[]): string[] {
  return resolveCanonicalTagNames(raw);
}

export function hydrateBatchItems(
  rows: BatchImportRow[]
): BatchImportItemDTO[] {
  if (rows.length === 0) return [];
  const db = getDb();
  const mediaIds = Array.from(new Set(rows.map((r) => r.mediaId).filter(Boolean)));
  const mediaMap = new Map<string, MediaAssetDTO>();
  if (mediaIds.length > 0) {
    const assets = db
      .select()
      .from(mediaAssets)
      .where(inArray(mediaAssets.id, mediaIds))
      .all();
    for (const a of assets) {
      mediaMap.set(a.id, toMediaAssetDTO(a));
    }
  }

  return rows.map((row) => ({
    id: row.id,
    batchId: row.batchId,
    batchName: row.batchName,
    userId: row.userId,
    mediaId: row.mediaId,
    media: mediaMap.get(row.mediaId) ?? null,
    sha256: row.sha256 ?? null,
    originalFilename: row.originalFilename,
    relativePath: row.relativePath ?? null,
    status: row.status,
    title: row.title,
    category: row.category,
    visibility: row.visibility,
    promptZh: row.promptZh,
    promptEn: row.promptEn,
    negativePrompt: row.negativePrompt,
    notes: row.notes,
    tags: parseTagsJson(row.tagsJson),
    isNsfw: Boolean(row.isNsfw),
    extractMode: row.extractMode,
    aiModelId: row.aiModelId ?? null,
    errorMessage: row.errorMessage ?? null,
    publishedPromptId: row.publishedPromptId ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }));
}

export function getBatchItemById(
  user: SafeUser,
  id: string
): BatchImportItemDTO | null {
  const db = getDb();
  const row = db
    .select()
    .from(batchImportItems)
    .where(eq(batchImportItems.id, id))
    .get();
  if (!row) return null;
  if (user.role !== "ADMIN" && row.userId !== user.id) {
    throw new BatchServiceError("无权访问该暂存条目", 403, "FORBIDDEN");
  }
  return hydrateBatchItems([row])[0] ?? null;
}

export function listBatchItems(
  user: SafeUser,
  params: {
    status?: BatchImportStatus | "ALL";
    batchId?: string;
    q?: string;
    page?: number;
    pageSize?: number;
  }
): BatchImportListResponse {
  const db = getDb();
  const baseConds: SQL[] = [];
  if (user.role !== "ADMIN") {
    baseConds.push(eq(batchImportItems.userId, user.id));
  }
  if (params.batchId?.trim()) {
    baseConds.push(eq(batchImportItems.batchId, params.batchId.trim()));
  }
  if (params.q?.trim()) {
    const pattern = `%${params.q.trim().toLowerCase()}%`;
    baseConds.push(
      or(
        sql`lower(${batchImportItems.title}) LIKE ${pattern}`,
        sql`lower(${batchImportItems.originalFilename}) LIKE ${pattern}`,
        sql`lower(${batchImportItems.promptZh}) LIKE ${pattern}`,
        sql`lower(${batchImportItems.promptEn}) LIKE ${pattern}`
      )!
    );
  }

  const baseWhere = baseConds.length > 0 ? and(...baseConds) : undefined;
  const countRows = db
    .select({
      status: batchImportItems.status,
      count: sql<number>`count(*)`,
    })
    .from(batchImportItems)
    .where(baseWhere)
    .groupBy(batchImportItems.status)
    .all();

  const counts: Record<BatchImportStatus | "ALL", number> = {
    ALL: 0,
    PENDING: 0,
    GENERATING: 0,
    READY: 0,
    FAILED: 0,
    PUBLISHED: 0,
  };
  for (const r of countRows) {
    const c = Number(r.count ?? 0);
    counts[r.status] = c;
    counts.ALL += c;
  }

  const listConds = [...baseConds];
  if (params.status && params.status !== "ALL") {
    listConds.push(eq(batchImportItems.status, params.status));
  }
  const listWhere = listConds.length > 0 ? and(...listConds) : undefined;

  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(200, Math.max(1, params.pageSize ?? 60));

  const totalRow = db
    .select({ count: sql<number>`count(*)` })
    .from(batchImportItems)
    .where(listWhere)
    .get();
  const total = Number(totalRow?.count ?? 0);

  const rows = db
    .select()
    .from(batchImportItems)
    .where(listWhere)
    .orderBy(desc(batchImportItems.createdAt))
    .limit(pageSize)
    .offset((page - 1) * pageSize)
    .all();

  return {
    items: hydrateBatchItems(rows),
    total,
    counts,
  };
}

export function findDuplicateBySha256(
  userId: string,
  sha256: string
): { kind: "STAGING" | "LIBRARY"; id: string; title: string } | null {
  if (!sha256) return null;
  const db = getDb();

  const stagingMatch = db
    .select({
      id: batchImportItems.id,
      title: batchImportItems.title,
      filename: batchImportItems.originalFilename,
    })
    .from(batchImportItems)
    .where(
      and(
        eq(batchImportItems.sha256, sha256),
        eq(batchImportItems.userId, userId),
        ne(batchImportItems.status, "PUBLISHED")
      )
    )
    .limit(1)
    .get();
  if (stagingMatch) {
    return {
      kind: "STAGING",
      id: stagingMatch.id,
      title: stagingMatch.title || stagingMatch.filename,
    };
  }

  const libraryMatch = db
    .select({
      promptId: prompts.id,
      title: prompts.title,
    })
    .from(mediaAssets)
    .innerJoin(prompts, eq(prompts.coverMediaId, mediaAssets.id))
    .where(eq(mediaAssets.sha256, sha256))
    .limit(1)
    .get();
  if (libraryMatch) {
    return {
      kind: "LIBRARY",
      id: libraryMatch.promptId,
      title: libraryMatch.title,
    };
  }

  return null;
}

export async function createBatchItemFromUpload(params: {
  user: SafeUser;
  buffer: Buffer;
  declaredMime?: string | null;
  filename: string;
  relativePath?: string | null;
  batchId?: string;
  batchName?: string;
  category?: string;
  visibility?: Visibility;
  title?: string;
  promptZh?: string;
  promptEn?: string;
  negativePrompt?: string;
  notes?: string;
  tags?: string[];
  isNsfw?: boolean;
  extractMode?: TargetExtractMode;
  skipDuplicate?: boolean;
  sourceMeta?: Record<string, unknown>;
}): Promise<{
  item: BatchImportItemDTO | null;
  duplicate: { kind: "STAGING" | "LIBRARY"; id: string; title: string } | null;
}> {
  const info = await validateAndNormalizeImageBuffer({
    buffer: params.buffer,
    declaredMime: params.declaredMime,
  });

  if (params.skipDuplicate !== false) {
    const dup = findDuplicateBySha256(params.user.id, info.sha256);
    if (dup) {
      return { item: null, duplicate: dup };
    }
  }

  const upload = await uploadImageBuffer({
    user: params.user,
    buffer: params.buffer,
    declaredMime: params.declaredMime,
    visibility: "PRIVATE", // Always keep staging media PRIVATE until published
    deduplicateForUser: false,
  });

  const item = insertBatchItemRecord({
    user: params.user,
    mediaId: upload.asset.id,
    sha256: upload.sha256,
    filename: params.filename,
    relativePath: params.relativePath,
    batchId: params.batchId,
    batchName: params.batchName,
    category: params.category,
    visibility: params.visibility,
    title: params.title,
    promptZh: params.promptZh,
    promptEn: params.promptEn,
    negativePrompt: params.negativePrompt,
    notes: params.notes,
    tags: params.tags,
    isNsfw: params.isNsfw,
    extractMode: params.extractMode,
    sourceMeta: params.sourceMeta,
  });

  return { item, duplicate: null };
}

export function createBatchItemFromMediaId(params: {
  user: SafeUser;
  mediaId: string;
  filename?: string;
  relativePath?: string | null;
  batchId?: string;
  batchName?: string;
  category?: string;
  visibility?: Visibility;
  title?: string;
  promptZh?: string;
  promptEn?: string;
  negativePrompt?: string;
  notes?: string;
  tags?: string[];
  isNsfw?: boolean;
  extractMode?: TargetExtractMode;
  skipDuplicate?: boolean;
  sourceMeta?: Record<string, unknown>;
}): {
  item: BatchImportItemDTO | null;
  duplicate: { kind: "STAGING" | "LIBRARY"; id: string; title: string } | null;
} {
  const db = getDb();
  const asset = db
    .select()
    .from(mediaAssets)
    .where(eq(mediaAssets.id, params.mediaId))
    .get();
  if (!asset) {
    throw new BatchServiceError("引用的媒体资源不存在", 404, "MEDIA_NOT_FOUND");
  }
  if (params.user.role !== "ADMIN" && asset.ownerId !== params.user.id) {
    throw new BatchServiceError("无权引用该媒体资源", 403, "FORBIDDEN");
  }

  if (params.skipDuplicate !== false && asset.sha256) {
    const dup = findDuplicateBySha256(params.user.id, asset.sha256);
    if (dup) {
      return { item: null, duplicate: dup };
    }
  }

  const item = insertBatchItemRecord({
    user: params.user,
    mediaId: asset.id,
    sha256: asset.sha256,
    filename: params.filename || path.posix.basename(asset.remotePath),
    relativePath: params.relativePath,
    batchId: params.batchId,
    batchName: params.batchName,
    category: params.category,
    visibility: params.visibility,
    title: params.title,
    promptZh: params.promptZh,
    promptEn: params.promptEn,
    negativePrompt: params.negativePrompt,
    notes: params.notes,
    tags: params.tags,
    isNsfw: params.isNsfw,
    extractMode: params.extractMode,
    sourceMeta: params.sourceMeta,
  });

  return { item, duplicate: null };
}

function insertBatchItemRecord(params: {
  user: SafeUser;
  mediaId: string;
  sha256: string | null;
  filename: string;
  relativePath?: string | null;
  batchId?: string;
  batchName?: string;
  category?: string;
  visibility?: Visibility;
  title?: string;
  promptZh?: string;
  promptEn?: string;
  negativePrompt?: string;
  notes?: string;
  tags?: string[];
  isNsfw?: boolean;
  extractMode?: TargetExtractMode;
  sourceMeta?: Record<string, unknown>;
}): BatchImportItemDTO {
  const db = getDb();
  const id = generateId();
  const now = Date.now();
  const cleanTitle =
    params.title?.trim() || deriveTitleFromFilename(params.filename || "image.png");
  const promptZh = params.promptZh ?? "";
  const promptEn = params.promptEn ?? "";
  const hasPrompts = Boolean(promptZh.trim() || promptEn.trim());
  const status: BatchImportStatus = hasPrompts ? "READY" : "PENDING";

  const row = {
    id,
    batchId: params.batchId?.trim() || `batch-${new Date(now).toISOString().slice(0, 10)}`,
    batchName: params.batchName?.trim() || "",
    userId: params.user.id,
    mediaId: params.mediaId,
    sha256: params.sha256,
    originalFilename: params.filename || "image.png",
    relativePath: params.relativePath ?? null,
    status,
    title: cleanTitle.slice(0, 120),
    category: resolveCategory(params.category?.trim() || "FULL"),
    visibility: params.visibility ?? "PRIVATE",
    promptZh,
    promptEn,
    negativePrompt: params.negativePrompt ?? "",
    notes: params.notes ?? "",
    tagsJson: JSON.stringify(normalizeTags(params.tags ?? [])),
    isNsfw: Boolean(params.isNsfw),
    extractMode: params.extractMode ?? "FULL",
    aiModelId: null,
    errorMessage: null,
    sourceMeta: params.sourceMeta ? JSON.stringify(params.sourceMeta) : null,
    publishedPromptId: null,
    createdAt: now,
    updatedAt: now,
  };

  db.insert(batchImportItems).values(row).run();
  return hydrateBatchItems([row])[0]!;
}

export function updateBatchItem(
  user: SafeUser,
  id: string,
  patch: {
    title?: string;
    category?: string;
    visibility?: Visibility;
    promptZh?: string;
    promptEn?: string;
    negativePrompt?: string;
    notes?: string;
    tags?: string[];
    isNsfw?: boolean;
    extractMode?: TargetExtractMode;
  }
): BatchImportItemDTO {
  const db = getDb();
  const existing = db
    .select()
    .from(batchImportItems)
    .where(eq(batchImportItems.id, id))
    .get();
  if (!existing) {
    throw new BatchServiceError("暂存条目不存在", 404, "NOT_FOUND");
  }
  if (user.role !== "ADMIN" && existing.userId !== user.id) {
    throw new BatchServiceError("无权编辑该暂存条目", 403, "FORBIDDEN");
  }
  if (existing.status === "PUBLISHED") {
    throw new BatchServiceError("已发布的条目不可修改草稿", 400, "ALREADY_PUBLISHED");
  }

  const nextZh = patch.promptZh !== undefined ? patch.promptZh : existing.promptZh;
  const nextEn = patch.promptEn !== undefined ? patch.promptEn : existing.promptEn;
  const nextStatus: BatchImportStatus =
    nextZh.trim() || nextEn.trim()
      ? "READY"
      : existing.status === "FAILED"
        ? "FAILED"
        : "PENDING";

  const updates: Partial<typeof batchImportItems.$inferInsert> = {
    updatedAt: Date.now(),
    status: nextStatus,
  };
  if (patch.title !== undefined) updates.title = patch.title.trim().slice(0, 120);
  if (patch.category !== undefined) updates.category = resolveCategory(patch.category);
  if (patch.visibility !== undefined) updates.visibility = patch.visibility;
  if (patch.promptZh !== undefined) updates.promptZh = patch.promptZh;
  if (patch.promptEn !== undefined) updates.promptEn = patch.promptEn;
  if (patch.negativePrompt !== undefined) updates.negativePrompt = patch.negativePrompt;
  if (patch.notes !== undefined) updates.notes = patch.notes;
  if (patch.tags !== undefined) updates.tagsJson = JSON.stringify(normalizeTags(patch.tags));
  if (patch.isNsfw !== undefined) updates.isNsfw = patch.isNsfw;
  if (patch.extractMode !== undefined) updates.extractMode = patch.extractMode;

  db.update(batchImportItems).set(updates).where(eq(batchImportItems.id, id)).run();
  return getBatchItemById(user, id)!;
}

export function bulkUpdateBatchItems(
  user: SafeUser,
  params: {
    ids: string[];
    category?: string;
    visibility?: Visibility;
    isNsfw?: boolean;
    addTags?: string[];
    removeTags?: string[];
  }
): BatchImportItemDTO[] {
  const uniqueIds = Array.from(new Set(params.ids.filter(Boolean)));
  if (uniqueIds.length === 0) return [];

  const db = getDb();
  const rows = db
    .select()
    .from(batchImportItems)
    .where(inArray(batchImportItems.id, uniqueIds))
    .all()
    .filter(
      (r) =>
        (user.role === "ADMIN" || r.userId === user.id) &&
        r.status !== "PUBLISHED"
    );

  const addList = normalizeTags(params.addTags ?? []);
  const removeSet = new Set(
    (params.removeTags ?? []).map((t) => t.trim().toLowerCase())
  );
  const now = Date.now();

  for (const row of rows) {
    const updates: Partial<typeof batchImportItems.$inferInsert> = {
      updatedAt: now,
    };
    if (params.category !== undefined) {
      updates.category = resolveCategory(params.category);
    }
    if (params.visibility !== undefined) {
      updates.visibility = params.visibility;
    }
    if (params.isNsfw !== undefined) {
      updates.isNsfw = params.isNsfw;
    }
    if (addList.length > 0 || removeSet.size > 0) {
      const current = parseTagsJson(row.tagsJson).filter(
        (t) => !removeSet.has(t.toLowerCase())
      );
      updates.tagsJson = JSON.stringify(normalizeTags([...current, ...addList]));
    }
    db.update(batchImportItems).set(updates).where(eq(batchImportItems.id, row.id)).run();
  }

  if (rows.length === 0) return [];
  const refreshed = db
    .select()
    .from(batchImportItems)
    .where(
      inArray(
        batchImportItems.id,
        rows.map((r) => r.id)
      )
    )
    .all();
  return hydrateBatchItems(refreshed);
}

export async function deleteBatchItems(
  user: SafeUser,
  ids: string[]
): Promise<{ deletedIds: string[]; cleanedMediaCount: number }> {
  const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
  if (uniqueIds.length === 0) return { deletedIds: [], cleanedMediaCount: 0 };

  const db = getDb();
  const rows = db
    .select()
    .from(batchImportItems)
    .where(inArray(batchImportItems.id, uniqueIds))
    .all()
    .filter((r) => user.role === "ADMIN" || r.userId === user.id);

  if (rows.length === 0) {
    return { deletedIds: [], cleanedMediaCount: 0 };
  }

  const deletedIds = rows.map((r) => r.id);
  const candidateMediaIds = Array.from(
    new Set(rows.filter((r) => r.status !== "PUBLISHED").map((r) => r.mediaId))
  );

  db.delete(batchImportItems).where(inArray(batchImportItems.id, deletedIds)).run();

  let cleanedMediaCount = 0;
  for (const mediaId of candidateMediaIds) {
    if (await deleteMediaAssetIfUnreferenced(mediaId)) {
      cleanedMediaCount += 1;
    }
  }

  return { deletedIds, cleanedMediaCount };
}

function getPreferredSiteTags(user: SafeUser): string[] {
  const db = getDb();
  const quickCfg = getQuickTagsConfig(user).scopes;
  const quickAll = Object.values(quickCfg).flat();
  const allRows = db
    .select({
      name: tags.name,
      metaJson: tags.metaJson,
      cnt: sql<number>`count(${promptTags.promptId})`,
    })
    .from(tags)
    .leftJoin(promptTags, eq(promptTags.tagId, tags.id))
    .groupBy(tags.id)
    .all();

  const controlled = allRows
    .map((r) => ({ ...r, meta: parseTagMeta(r.metaJson) }))
    .filter((r) => Boolean(r.meta.controlled))
    .sort((a, b) => (b.meta.weight ?? 0) - (a.meta.weight ?? 0) || Number(b.cnt) - Number(a.cnt))
    .map((r) => r.name);

  const popular = [...allRows]
    .sort((a, b) => Number(b.cnt) - Number(a.cnt))
    .slice(0, 30)
    .map((r) => r.name);

  return Array.from(new Set([...controlled, ...quickAll, ...popular])).slice(
    0,
    45
  );
}

export async function generateBatchItemWithAi(
  user: SafeUser,
  id: string,
  options?: {
    providerId?: string;
    modelId?: string;
    extractMode?: TargetExtractMode;
    extraInstruction?: string;
  }
): Promise<BatchImportItemDTO> {
  const db = getDb();
  const existing = db
    .select()
    .from(batchImportItems)
    .where(eq(batchImportItems.id, id))
    .get();
  if (!existing) {
    throw new BatchServiceError("暂存条目不存在", 404, "NOT_FOUND");
  }
  if (user.role !== "ADMIN" && existing.userId !== user.id) {
    throw new BatchServiceError("无权生成该暂存条目", 403, "FORBIDDEN");
  }
  if (existing.status === "PUBLISHED") {
    throw new BatchServiceError("已发布的条目无需重复生成", 400, "ALREADY_PUBLISHED");
  }

  const asset = db
    .select()
    .from(mediaAssets)
    .where(eq(mediaAssets.id, existing.mediaId))
    .get();
  if (!asset) {
    throw new BatchServiceError("关联媒体文件不存在", 404, "MEDIA_NOT_FOUND");
  }

  const extractMode = options?.extractMode ?? existing.extractMode ?? "FULL";
  db.update(batchImportItems)
    .set({
      status: "GENERATING",
      extractMode,
      errorMessage: null,
      updatedAt: Date.now(),
    })
    .where(eq(batchImportItems.id, id))
    .run();

  try {
    const { bytes, contentType } = await readOriginalMediaBytes(asset);
    const availableCategories = listCategories().map((c) => ({
      key: c.key,
      label: c.label,
    }));
    const preferredTags = getPreferredSiteTags(user);

    const aiRes = await captionBufferForBatch({
      actorUserId: user.id,
      imageBuffer: bytes,
      mimeType: contentType,
      providerId: options?.providerId,
      modelId: options?.modelId,
      extractMode,
      availableCategories,
      preferredTags,
      extraInstruction: options?.extraInstruction,
    });

    const existingTags = parseTagsJson(existing.tagsJson);
    const mergedTags = normalizeTags([
      ...existingTags,
      ...(aiRes.tags ?? []),
    ]);

    db.update(batchImportItems)
      .set({
        status: "READY",
        title: (aiRes.title?.trim() || existing.title).slice(0, 120),
        category: resolveCategory(aiRes.category || existing.category || "FULL"),
        promptZh: aiRes.promptZh || existing.promptZh,
        promptEn: aiRes.promptEn || existing.promptEn,
        negativePrompt: aiRes.negativePrompt ?? existing.negativePrompt,
        tagsJson: JSON.stringify(mergedTags),
        aiModelId: aiRes.modelId,
        errorMessage: null,
        updatedAt: Date.now(),
      })
      .where(eq(batchImportItems.id, id))
      .run();

    return getBatchItemById(user, id)!;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    db.update(batchImportItems)
      .set({
        status: "FAILED",
        errorMessage: msg.slice(0, 500),
        updatedAt: Date.now(),
      })
      .where(eq(batchImportItems.id, id))
      .run();
    throw err;
  }
}

export async function publishBatchItems(
  user: SafeUser,
  ids: string[]
): Promise<{
  publishedPromptIds: string[];
  items: BatchImportItemDTO[];
}> {
  const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
  if (uniqueIds.length === 0) {
    return { publishedPromptIds: [], items: [] };
  }

  const db = getDb();
  const publishedPromptIds: string[] = [];

  const txResult = getSqlite().transaction(() => {
    const rows = db
      .select()
      .from(batchImportItems)
      .where(inArray(batchImportItems.id, uniqueIds))
      .all()
      .filter((r) => user.role === "ADMIN" || r.userId === user.id);

    const unpublished = rows.filter((r) => r.status !== "PUBLISHED");
    if (unpublished.length === 0) {
      return [];
    }

    const touchedMediaIds: string[] = [];
    const now = Date.now();

    for (const row of unpublished) {
      if (!canPublishWithVisibility(user, row.visibility)) {
        throw new BatchServiceError(
          `当前账号无权以 ${row.visibility} 可见性发布「${row.title || row.originalFilename}」`,
          403,
          "PERMISSION_DENIED"
        );
      }

      const asset = db
        .select()
        .from(mediaAssets)
        .where(eq(mediaAssets.id, row.mediaId))
        .get();
      if (!asset) {
        throw new BatchServiceError(
          `条目「${row.title || row.originalFilename}」关联图片不存在`,
          400,
          "MEDIA_NOT_FOUND"
        );
      }

      const promptId = generateId();
      const aspectRatio =
        asset.width && asset.height
          ? formatAspectRatio(asset.width, asset.height)
          : null;

      let sourceType: "MANUAL" | "API" = "MANUAL";
      if (row.sourceMeta) {
        try {
          const parsedMeta = JSON.parse(row.sourceMeta) as { via?: string };
          if (parsedMeta.via === "api") sourceType = "API";
        } catch {
          /* ignore */
        }
      }

      db.insert(prompts)
        .values({
          id: promptId,
          title: (row.title || deriveTitleFromFilename(row.originalFilename)).slice(0, 120),
          category: resolveCategory(row.category || "FULL"),
          visibility: row.visibility,
          promptZh: row.promptZh,
          promptEn: row.promptEn,
          negativePrompt: row.negativePrompt,
          notes: row.notes,
          modelHint: row.aiModelId ?? null,
          aspectRatio,
          coverMediaId: row.mediaId,
          extraMediaIds: "[]",
          sourceType,
          sourceMeta: JSON.stringify({
            batchId: row.batchId,
            batchItemId: row.id,
            originalFilename: row.originalFilename,
            relativePath: row.relativePath,
          }),
          authorId: row.userId,
          isFeatured: false,
          isNsfw: Boolean(row.isNsfw),
          copyCount: 0,
          createdAt: now,
          updatedAt: now,
        })
        .run();

      setPromptTags(promptId, parseTagsJson(row.tagsJson));
      touchedMediaIds.push(row.mediaId);
      publishedPromptIds.push(promptId);

      db.update(batchImportItems)
        .set({
          status: "PUBLISHED",
          publishedPromptId: promptId,
          errorMessage: null,
          updatedAt: now,
        })
        .where(eq(batchImportItems.id, row.id))
        .run();
    }

    syncMediaVisibility(touchedMediaIds, user);
    return unpublished.map((r) => r.id);
  }).immediate();

  if (publishedPromptIds.length > 0) {
    await Promise.allSettled(
      publishedPromptIds.map((pid) => syncPromptSidecar(pid))
    );
  }

  const refreshed =
    txResult.length > 0
      ? db
          .select()
          .from(batchImportItems)
          .where(inArray(batchImportItems.id, txResult))
          .all()
      : [];

  return {
    publishedPromptIds,
    items: hydrateBatchItems(refreshed),
  };
}

function formatAspectRatio(w: number, h: number): string {
  const r = w / h;
  if (Math.abs(r - 1) < 0.06) return "1:1";
  if (Math.abs(r - 3 / 4) < 0.06) return "3:4";
  if (Math.abs(r - 4 / 3) < 0.06) return "4:3";
  if (Math.abs(r - 2 / 3) < 0.06) return "2:3";
  if (Math.abs(r - 3 / 2) < 0.06) return "3:2";
  if (Math.abs(r - 9 / 16) < 0.06) return "9:16";
  if (Math.abs(r - 16 / 9) < 0.06) return "16:9";
  return `${w}:${h}`;
}
