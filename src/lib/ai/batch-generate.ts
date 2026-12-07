import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { getDb, getSqlite } from "@/db";
import {
  generationBatches,
  generationBatchItems,
  generationJobs,
} from "@/db/schema";
import { logAudit } from "@/lib/auth";
import { generateId } from "@/lib/crypto";
import {
  completeBackgroundTask,
  createBackgroundTask,
  failBackgroundTask,
  updateBackgroundTaskProgress,
} from "@/lib/runtime-logs";
import type {
  GenerateImageRequest,
  GenerateImageResponse,
  GenerationBatchAction,
  GenerationBatchCostOptions,
  GenerationBatchDTO,
  GenerationBatchItemCounts,
  GenerationBatchItemDTO,
  GenerationBatchItemStatus,
  GenerationBatchListResponse,
  GenerationBatchRefSlot,
  GenerationBatchResponse,
  GenerationBatchSource,
  GenerationBatchStatus,
  GenerationJobDTO,
  GenerationReferenceInput,
  SafeUser,
} from "@/types/api";
import {
  AiServiceError,
  getUserQuotaSummary,
  hydrateGenerationJobs,
  resolveProviderForUser,
  runGenerationJob,
} from "./service";

export type GenerationBatchRow = typeof generationBatches.$inferSelect;
export type GenerationBatchItemRow = typeof generationBatchItems.$inferSelect;

export interface CreateBatchItemInput {
  code?: string;
  title?: string;
  shotSize?: string;
  cameraAngle?: string;
  prompt?: string;
  negativePrompt?: string;
  dialogue?: string;
  bubbleStyle?: string;
  chainPrev?: boolean;
  mutedGlobalRefIds?: string[];
  panelRefs?: Array<{
    id?: string;
    mediaId: string;
    roleKey: string;
    roleLabel: string;
    label?: string;
    promptId?: string | null;
  }>;
  insertAfterItemId?: string;
}

export interface UpdateBatchItemInput {
  code?: string;
  title?: string;
  shotSize?: string;
  cameraAngle?: string;
  prompt?: string;
  negativePrompt?: string;
  dialogue?: string;
  bubbleStyle?: string;
  chainPrev?: boolean;
  mutedGlobalRefIds?: string[];
  panelRefs?: Array<{
    id?: string;
    mediaId: string;
    roleKey: string;
    roleLabel: string;
    label?: string;
    promptId?: string | null;
  }>;
}

export interface CreateGenerationBatchInput {
  title?: string;
  source?: GenerationBatchSource;
  globalStylePrompt?: string;
  globalBubbleStyle?: string;
  globalRefs?: Array<{
    id?: string;
    mediaId: string;
    roleKey: string;
    roleLabel: string;
    label?: string;
    promptId?: string | null;
  }>;
  providerId?: string | null;
  modelId?: string | null;
  aspectRatio?: string | null;
  resolution?: string | null;
  concurrency?: number;
  costOptions?: Partial<GenerationBatchCostOptions>;
  idempotencyKey?: string;
  webhookUrl?: string | null;
  items?: CreateBatchItemInput[];
}

export interface UpdateGenerationBatchInput {
  title?: string;
  globalStylePrompt?: string;
  globalBubbleStyle?: string;
  globalRefs?: Array<{
    id?: string;
    mediaId: string;
    roleKey: string;
    roleLabel: string;
    label?: string;
    promptId?: string | null;
  }>;
  providerId?: string | null;
  modelId?: string | null;
  aspectRatio?: string | null;
  resolution?: string | null;
  concurrency?: number;
  costOptions?: Partial<GenerationBatchCostOptions>;
  webhookUrl?: string | null;
}

export type BatchItemJobRunner = (params: {
  user: SafeUser;
  batch: GenerationBatchDTO;
  item: GenerationBatchItemDTO;
  input: GenerateImageRequest;
  ipAddress?: string | null;
}) => Promise<GenerateImageResponse>;

interface ActiveBatchRun {
  batchId: string;
  userId: string;
  taskId: string;
  stopSignal: "pause" | "cancel" | null;
  pausedReason: string | null;
  promise: Promise<void>;
}

declare global {
  var __refboxBatchRuns: Map<string, ActiveBatchRun> | undefined;
  var __refboxBatchOrphansRecovered: boolean | undefined;
}

function getActiveBatchRuns(): Map<string, ActiveBatchRun> {
  if (!globalThis.__refboxBatchRuns) {
    globalThis.__refboxBatchRuns = new Map<string, ActiveBatchRun>();
  }
  return globalThis.__refboxBatchRuns;
}

const DEFAULT_COST_OPTIONS: GenerationBatchCostOptions = {
  onlyDirty: true,
  pilotFirst: false,
  reuseSeed: false,
  seed: null,
  n: 1,
};

function clampConcurrency(value: number | null | undefined): number {
  const num = Number(value ?? 2);
  if (!Number.isFinite(num)) return 2;
  return Math.max(1, Math.min(4, Math.trunc(num)));
}

function formatPanelCode(index: number): string {
  return `P${String(index + 1).padStart(2, "0")}`;
}

function parseJsonSafe<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function normalizeRefSlots(
  refs: CreateBatchItemInput["panelRefs"] | CreateGenerationBatchInput["globalRefs"] | undefined
): GenerationBatchRefSlot[] {
  if (!Array.isArray(refs)) return [];
  return refs
    .slice(0, 8)
    .filter((r) => Boolean(r?.mediaId?.trim()))
    .map((r) => ({
      id: r.id?.trim() || generateId(),
      mediaId: r.mediaId.trim(),
      roleKey: (r.roleKey || "custom").trim(),
      roleLabel: (r.roleLabel || "参考").trim(),
      ...(r.label?.trim() ? { label: r.label.trim() } : {}),
      ...(r.promptId !== undefined ? { promptId: r.promptId } : {}),
    }));
}

function normalizeCostOptions(
  input?: Partial<GenerationBatchCostOptions> | null
): GenerationBatchCostOptions {
  return {
    onlyDirty: input?.onlyDirty ?? DEFAULT_COST_OPTIONS.onlyDirty,
    pilotFirst: input?.pilotFirst ?? DEFAULT_COST_OPTIONS.pilotFirst,
    reuseSeed: input?.reuseSeed ?? DEFAULT_COST_OPTIONS.reuseSeed,
    seed: input?.seed ?? null,
    n: input?.n ? Math.max(1, Math.min(4, Math.trunc(input.n))) : 1,
  };
}

function emptyCounts(): GenerationBatchItemCounts {
  return {
    draft: 0,
    dirty: 0,
    pending: 0,
    running: 0,
    done: 0,
    failed: 0,
  };
}

function computeCountsFromRows(rows: Array<{ status: GenerationBatchItemStatus }>): GenerationBatchItemCounts {
  const counts = emptyCounts();
  for (const row of rows) {
    switch (row.status) {
      case "DRAFT":
        counts.draft += 1;
        break;
      case "DIRTY":
        counts.dirty += 1;
        break;
      case "PENDING":
        counts.pending += 1;
        break;
      case "RUNNING":
        counts.running += 1;
        break;
      case "DONE":
        counts.done += 1;
        break;
      case "FAILED":
        counts.failed += 1;
        break;
    }
  }
  return counts;
}

function recomputeBatchStats(batchId: string): GenerationBatchItemCounts {
  const db = getDb();
  const rows = db
    .select({ status: generationBatchItems.status })
    .from(generationBatchItems)
    .where(eq(generationBatchItems.batchId, batchId))
    .all();
  const counts = computeCountsFromRows(rows);
  db.update(generationBatches)
    .set({
      totalItems: rows.length,
      doneItems: counts.done,
      failedItems: counts.failed,
      updatedAt: Date.now(),
    })
    .where(eq(generationBatches.id, batchId))
    .run();
  return counts;
}

function reindexBatchItemsInTx(batchId: string, now: number): void {
  const db = getDb();
  const rows = db
    .select({ id: generationBatchItems.id, code: generationBatchItems.code })
    .from(generationBatchItems)
    .where(eq(generationBatchItems.batchId, batchId))
    .orderBy(asc(generationBatchItems.sortOrder), asc(generationBatchItems.createdAt))
    .all();

  for (let i = 0; i < rows.length; i += 1) {
    const autoCodePattern = /^P\d{2,}$/;
    const nextCode = autoCodePattern.test(rows[i].code) ? formatPanelCode(i) : rows[i].code;
    db.update(generationBatchItems)
      .set({
        sortOrder: i,
        code: nextCode,
        updatedAt: now,
      })
      .where(eq(generationBatchItems.id, rows[i].id))
      .run();
  }
}

function hydrateBatchItems(rows: GenerationBatchItemRow[]): GenerationBatchItemDTO[] {
  const db = getDb();
  const jobIds = Array.from(
    new Set(rows.map((r) => r.jobId).filter((id): id is string => Boolean(id)))
  );
  const jobMap = new Map<string, GenerationJobDTO>();
  if (jobIds.length > 0) {
    const jobRows = db
      .select()
      .from(generationJobs)
      .where(inArray(generationJobs.id, jobIds))
      .all();
    for (const dto of hydrateGenerationJobs(jobRows)) {
      jobMap.set(dto.id, dto);
    }
  }

  return rows.map((row) => {
    const job = row.jobId ? (jobMap.get(row.jobId) ?? null) : null;
    return {
      id: row.id,
      batchId: row.batchId,
      sortOrder: row.sortOrder,
      code: row.code,
      title: row.title,
      shotSize: row.shotSize,
      cameraAngle: row.cameraAngle,
      prompt: row.prompt,
      negativePrompt: row.negativePrompt,
      dialogue: row.dialogue,
      bubbleStyle: row.bubbleStyle,
      chainPrev: row.chainPrev,
      mutedGlobalRefIds: parseJsonSafe<string[]>(row.mutedGlobalRefIdsJson, []),
      panelRefs: parseJsonSafe<GenerationBatchRefSlot[]>(row.panelRefsJson, []),
      status: row.status,
      jobId: row.jobId ?? null,
      job,
      outputMediaId: job?.outputMediaId ?? null,
      outputMedia: job?.outputMedia ?? null,
      retryCount: row.retryCount,
      errorMessage: row.errorMessage ?? null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  });
}

function toBatchDTO(
  row: GenerationBatchRow,
  counts: GenerationBatchItemCounts,
  items?: GenerationBatchItemDTO[]
): GenerationBatchDTO {
  return {
    id: row.id,
    userId: row.userId,
    title: row.title,
    source: row.source,
    status: row.status,
    globalStylePrompt: row.globalStylePrompt,
    globalBubbleStyle: row.globalBubbleStyle,
    globalRefs: parseJsonSafe<GenerationBatchRefSlot[]>(row.globalRefsJson, []),
    providerId: row.providerId ?? null,
    modelId: row.modelId ?? null,
    aspectRatio: row.aspectRatio ?? null,
    resolution: row.resolution ?? null,
    concurrency: row.concurrency,
    costOptions: normalizeCostOptions(
      parseJsonSafe<Partial<GenerationBatchCostOptions>>(row.costOptionsJson, {})
    ),
    totalItems: row.totalItems,
    doneItems: row.doneItems,
    failedItems: row.failedItems,
    counts,
    backgroundTaskId: row.backgroundTaskId ?? null,
    idempotencyKey: row.idempotencyKey ?? null,
    webhookUrl: row.webhookUrl ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    completedAt: row.completedAt ?? null,
    ...(items !== undefined ? { items } : {}),
  };
}

function getOwnedBatchRow(userId: string, batchId: string): GenerationBatchRow {
  const row = getDb()
    .select()
    .from(generationBatches)
    .where(and(eq(generationBatches.id, batchId), eq(generationBatches.userId, userId)))
    .get();
  if (!row) {
    throw new AiServiceError("批量分镜任务不存在", 404, "BATCH_NOT_FOUND");
  }
  return row;
}

/**
 * Reset batches/items left in RUNNING state from a previous server process.
 */
export function recoverOrphanedGenerationBatches(): {
  recoveredBatches: number;
  recoveredItems: number;
} {
  const db = getDb();
  const activeBatchIds = new Set(getActiveBatchRuns().keys());
  const now = Date.now();

  return getSqlite().transaction(() => {
    const runningBatches = db
      .select({ id: generationBatches.id, backgroundTaskId: generationBatches.backgroundTaskId })
      .from(generationBatches)
      .where(eq(generationBatches.status, "RUNNING"))
      .all()
      .filter((b) => !activeBatchIds.has(b.id));

    const runningItems = db
      .select({ id: generationBatchItems.id, batchId: generationBatchItems.batchId })
      .from(generationBatchItems)
      .where(eq(generationBatchItems.status, "RUNNING"))
      .all()
      .filter((item) => !activeBatchIds.has(item.batchId));

    for (const item of runningItems) {
      db.update(generationBatchItems)
        .set({
          status: "PENDING",
          errorMessage: "服务重启中断，已自动回退为待执行",
          updatedAt: now,
        })
        .where(eq(generationBatchItems.id, item.id))
        .run();
    }

    for (const batch of runningBatches) {
      const rows = db
        .select({ status: generationBatchItems.status })
        .from(generationBatchItems)
        .where(eq(generationBatchItems.batchId, batch.id))
        .all();
      const counts = computeCountsFromRows(rows);
      db.update(generationBatches)
        .set({
          status: "PAUSED",
          totalItems: rows.length,
          doneItems: counts.done,
          failedItems: counts.failed,
          updatedAt: now,
        })
        .where(eq(generationBatches.id, batch.id))
        .run();

      if (batch.backgroundTaskId) {
        updateBackgroundTaskProgress(batch.backgroundTaskId, {
          status: "CANCELLED",
          stage: "INTERRUPTED",
          currentItem: null,
          log: {
            stage: "INTERRUPTED",
            level: "warn",
            message: "服务重启中断，批次已暂停，可断点续跑",
          },
        });
      }
    }

    return {
      recoveredBatches: runningBatches.length,
      recoveredItems: runningItems.length,
    };
  }).immediate();
}

function ensureOrphansRecoveredOnce(): void {
  if (globalThis.__refboxBatchOrphansRecovered) return;
  globalThis.__refboxBatchOrphansRecovered = true;
  try {
    recoverOrphanedGenerationBatches();
  } catch (err) {
    console.error("[RefBox Batch] Orphan recovery failed:", err);
  }
}

export function resetBatchSchedulerStateForTests(): void {
  globalThis.__refboxBatchOrphansRecovered = false;
  globalThis.__refboxBatchRuns?.clear();
}

export function getGenerationBatchDetail(params: {
  userId: string;
  batchId: string;
}): GenerationBatchDTO {
  ensureOrphansRecoveredOnce();
  const db = getDb();
  const batchRow = getOwnedBatchRow(params.userId, params.batchId);
  const itemRows = db
    .select()
    .from(generationBatchItems)
    .where(eq(generationBatchItems.batchId, batchRow.id))
    .orderBy(asc(generationBatchItems.sortOrder), asc(generationBatchItems.createdAt))
    .all();
  const items = hydrateBatchItems(itemRows);
  const counts = computeCountsFromRows(itemRows);
  return toBatchDTO(batchRow, counts, items);
}

export function listGenerationBatches(params: {
  userId: string;
  page?: number;
  pageSize?: number;
  status?: GenerationBatchStatus;
}): GenerationBatchListResponse {
  ensureOrphansRecoveredOnce();
  const db = getDb();
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(50, Math.max(1, params.pageSize ?? 20));
  const offset = (page - 1) * pageSize;

  const whereClause = params.status
    ? and(
        eq(generationBatches.userId, params.userId),
        eq(generationBatches.status, params.status)
      )
    : eq(generationBatches.userId, params.userId);

  const total =
    db
      .select({ count: sql<number>`count(*)` })
      .from(generationBatches)
      .where(whereClause)
      .get()?.count ?? 0;

  const rows = db
    .select()
    .from(generationBatches)
    .where(whereClause)
    .orderBy(desc(generationBatches.updatedAt), desc(generationBatches.createdAt))
    .limit(pageSize)
    .offset(offset)
    .all();

  const batchIds = rows.map((r) => r.id);
  const countsByBatch = new Map<string, GenerationBatchItemCounts>();
  if (batchIds.length > 0) {
    const itemRows = db
      .select({
        batchId: generationBatchItems.batchId,
        status: generationBatchItems.status,
      })
      .from(generationBatchItems)
      .where(inArray(generationBatchItems.batchId, batchIds))
      .all();
    const grouped = new Map<string, Array<{ status: GenerationBatchItemStatus }>>();
    for (const r of itemRows) {
      const list = grouped.get(r.batchId) ?? [];
      list.push({ status: r.status });
      grouped.set(r.batchId, list);
    }
    for (const id of batchIds) {
      countsByBatch.set(id, computeCountsFromRows(grouped.get(id) ?? []));
    }
  }

  return {
    items: rows.map((r) => toBatchDTO(r, countsByBatch.get(r.id) ?? emptyCounts())),
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export function createGenerationBatch(params: {
  user: SafeUser;
  input: CreateGenerationBatchInput;
}): GenerationBatchDTO {
  ensureOrphansRecoveredOnce();
  const db = getDb();
  const { user, input } = params;
  const idempotencyKey = input.idempotencyKey?.trim() || null;

  if (idempotencyKey) {
    const existing = db
      .select()
      .from(generationBatches)
      .where(
        and(
          eq(generationBatches.userId, user.id),
          eq(generationBatches.idempotencyKey, idempotencyKey)
        )
      )
      .get();
    if (existing) {
      return getGenerationBatchDetail({ userId: user.id, batchId: existing.id });
    }
  }

  const batchId = generateId();
  const now = Date.now();
  const itemsInput = input.items ?? [];

  getSqlite().transaction(() => {
    db.insert(generationBatches)
      .values({
        id: batchId,
        userId: user.id,
        title: input.title?.trim() || "未命名分镜故事",
        source: input.source ?? "UI_CROSS",
        status: "DRAFT",
        globalStylePrompt: (input.globalStylePrompt ?? "").trim(),
        globalBubbleStyle: (input.globalBubbleStyle ?? "").trim(),
        globalRefsJson: JSON.stringify(normalizeRefSlots(input.globalRefs)),
        providerId: input.providerId?.trim() || null,
        modelId: input.modelId?.trim() || null,
        aspectRatio: input.aspectRatio?.trim() || null,
        resolution: input.resolution?.trim() || null,
        concurrency: clampConcurrency(input.concurrency),
        costOptionsJson: JSON.stringify(normalizeCostOptions(input.costOptions)),
        totalItems: itemsInput.length,
        doneItems: 0,
        failedItems: 0,
        backgroundTaskId: null,
        idempotencyKey,
        webhookUrl: input.webhookUrl?.trim() || null,
        createdAt: now,
        updatedAt: now,
        completedAt: null,
      })
      .run();

    for (let i = 0; i < itemsInput.length; i += 1) {
      const item = itemsInput[i];
      db.insert(generationBatchItems)
        .values({
          id: generateId(),
          batchId,
          sortOrder: i,
          code: item.code?.trim() || formatPanelCode(i),
          title: item.title?.trim() || "",
          shotSize: item.shotSize?.trim() || "",
          cameraAngle: item.cameraAngle?.trim() || "",
          prompt: (item.prompt ?? "").trim(),
          negativePrompt: (item.negativePrompt ?? "").trim(),
          dialogue: (item.dialogue ?? "").trim(),
          bubbleStyle: (item.bubbleStyle ?? "").trim(),
          chainPrev: Boolean(item.chainPrev),
          mutedGlobalRefIdsJson: JSON.stringify(item.mutedGlobalRefIds ?? []),
          panelRefsJson: JSON.stringify(normalizeRefSlots(item.panelRefs)),
          status: "DRAFT",
          jobId: null,
          retryCount: 0,
          errorMessage: null,
          createdAt: now,
          updatedAt: now,
        })
        .run();
    }
  }).immediate();

  return getGenerationBatchDetail({ userId: user.id, batchId });
}

export function updateGenerationBatch(params: {
  userId: string;
  batchId: string;
  patch: UpdateGenerationBatchInput;
}): GenerationBatchDTO {
  ensureOrphansRecoveredOnce();
  const db = getDb();
  const existing = getOwnedBatchRow(params.userId, params.batchId);
  if (existing.status === "RUNNING" || getActiveBatchRuns().has(existing.id)) {
    throw new AiServiceError("批次正在运行中，请先暂停后再修改全局设置", 409, "BATCH_RUNNING");
  }

  const { patch } = params;
  const currentCost = normalizeCostOptions(
    parseJsonSafe<Partial<GenerationBatchCostOptions>>(existing.costOptionsJson, {})
  );
  const nextCost = patch.costOptions
    ? normalizeCostOptions({ ...currentCost, ...patch.costOptions })
    : currentCost;

  db.update(generationBatches)
    .set({
      ...(patch.title !== undefined ? { title: patch.title.trim() || "未命名分镜故事" } : {}),
      ...(patch.globalStylePrompt !== undefined
        ? { globalStylePrompt: patch.globalStylePrompt.trim() }
        : {}),
      ...(patch.globalBubbleStyle !== undefined
        ? { globalBubbleStyle: patch.globalBubbleStyle.trim() }
        : {}),
      ...(patch.globalRefs !== undefined
        ? { globalRefsJson: JSON.stringify(normalizeRefSlots(patch.globalRefs)) }
        : {}),
      ...(patch.providerId !== undefined ? { providerId: patch.providerId?.trim() || null } : {}),
      ...(patch.modelId !== undefined ? { modelId: patch.modelId?.trim() || null } : {}),
      ...(patch.aspectRatio !== undefined
        ? { aspectRatio: patch.aspectRatio?.trim() || null }
        : {}),
      ...(patch.resolution !== undefined ? { resolution: patch.resolution?.trim() || null } : {}),
      ...(patch.concurrency !== undefined ? { concurrency: clampConcurrency(patch.concurrency) } : {}),
      ...(patch.costOptions !== undefined ? { costOptionsJson: JSON.stringify(nextCost) } : {}),
      ...(patch.webhookUrl !== undefined ? { webhookUrl: patch.webhookUrl?.trim() || null } : {}),
      updatedAt: Date.now(),
    })
    .where(eq(generationBatches.id, existing.id))
    .run();

  return getGenerationBatchDetail({ userId: params.userId, batchId: existing.id });
}

export function deleteGenerationBatch(params: {
  userId: string;
  batchId: string;
}): { deleted: true; id: string } {
  ensureOrphansRecoveredOnce();
  const db = getDb();
  const existing = getOwnedBatchRow(params.userId, params.batchId);
  if (existing.status === "RUNNING" || getActiveBatchRuns().has(existing.id)) {
    throw new AiServiceError("批次正在运行中，请先暂停或取消后再删除", 409, "BATCH_RUNNING");
  }
  db.delete(generationBatches).where(eq(generationBatches.id, existing.id)).run();
  return { deleted: true, id: existing.id };
}

export function addGenerationBatchItem(params: {
  userId: string;
  batchId: string;
  input: CreateBatchItemInput;
}): GenerationBatchDTO {
  ensureOrphansRecoveredOnce();
  const db = getDb();
  const batch = getOwnedBatchRow(params.userId, params.batchId);
  if (batch.status === "RUNNING" || getActiveBatchRuns().has(batch.id)) {
    throw new AiServiceError("批次正在运行中，请先暂停后再新增分镜", 409, "BATCH_RUNNING");
  }

  const now = Date.now();
  const itemId = generateId();

  getSqlite().transaction(() => {
    const existingRows = db
      .select({ id: generationBatchItems.id, sortOrder: generationBatchItems.sortOrder })
      .from(generationBatchItems)
      .where(eq(generationBatchItems.batchId, batch.id))
      .orderBy(asc(generationBatchItems.sortOrder), asc(generationBatchItems.createdAt))
      .all();

    let insertIdx = existingRows.length;
    if (params.input.insertAfterItemId) {
      const found = existingRows.findIndex((r) => r.id === params.input.insertAfterItemId);
      if (found >= 0) insertIdx = found + 1;
    }

    for (let i = insertIdx; i < existingRows.length; i += 1) {
      db.update(generationBatchItems)
        .set({ sortOrder: i + 1, updatedAt: now })
        .where(eq(generationBatchItems.id, existingRows[i].id))
        .run();
    }

    db.insert(generationBatchItems)
      .values({
        id: itemId,
        batchId: batch.id,
        sortOrder: insertIdx,
        code: params.input.code?.trim() || formatPanelCode(insertIdx),
        title: params.input.title?.trim() || "",
        shotSize: params.input.shotSize?.trim() || "",
        cameraAngle: params.input.cameraAngle?.trim() || "",
        prompt: (params.input.prompt ?? "").trim(),
        negativePrompt: (params.input.negativePrompt ?? "").trim(),
        dialogue: (params.input.dialogue ?? "").trim(),
        bubbleStyle: (params.input.bubbleStyle ?? "").trim(),
        chainPrev: Boolean(params.input.chainPrev),
        mutedGlobalRefIdsJson: JSON.stringify(params.input.mutedGlobalRefIds ?? []),
        panelRefsJson: JSON.stringify(normalizeRefSlots(params.input.panelRefs)),
        status: "DRAFT",
        jobId: null,
        retryCount: 0,
        errorMessage: null,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    reindexBatchItemsInTx(batch.id, now);
    recomputeBatchStats(batch.id);
  }).immediate();

  return getGenerationBatchDetail({ userId: params.userId, batchId: batch.id });
}

export function updateGenerationBatchItem(params: {
  userId: string;
  batchId: string;
  itemId: string;
  patch: UpdateBatchItemInput;
}): GenerationBatchDTO {
  ensureOrphansRecoveredOnce();
  const db = getDb();
  const batch = getOwnedBatchRow(params.userId, params.batchId);
  const existing = db
    .select()
    .from(generationBatchItems)
    .where(and(eq(generationBatchItems.id, params.itemId), eq(generationBatchItems.batchId, batch.id)))
    .get();
  if (!existing) {
    throw new AiServiceError("分镜条目不存在", 404, "BATCH_ITEM_NOT_FOUND");
  }
  if (existing.status === "RUNNING") {
    throw new AiServiceError("该分镜正在生成中，暂不支持修改", 409, "BATCH_ITEM_RUNNING");
  }

  const { patch } = params;
  const nextPrompt = patch.prompt !== undefined ? patch.prompt.trim() : existing.prompt;
  const nextNegativePrompt =
    patch.negativePrompt !== undefined ? patch.negativePrompt.trim() : existing.negativePrompt;
  const nextDialogue =
    patch.dialogue !== undefined ? patch.dialogue.trim() : existing.dialogue;
  const nextBubbleStyle =
    patch.bubbleStyle !== undefined ? patch.bubbleStyle.trim() : existing.bubbleStyle;
  const nextShotSize = patch.shotSize !== undefined ? patch.shotSize.trim() : existing.shotSize;
  const nextCameraAngle =
    patch.cameraAngle !== undefined ? patch.cameraAngle.trim() : existing.cameraAngle;
  const nextChainPrev = patch.chainPrev !== undefined ? patch.chainPrev : existing.chainPrev;
  const nextMutedJson =
    patch.mutedGlobalRefIds !== undefined
      ? JSON.stringify(patch.mutedGlobalRefIds)
      : existing.mutedGlobalRefIdsJson;
  const nextPanelRefsJson =
    patch.panelRefs !== undefined
      ? JSON.stringify(normalizeRefSlots(patch.panelRefs))
      : existing.panelRefsJson;

  const generationInputChanged =
    nextPrompt !== existing.prompt ||
    nextNegativePrompt !== existing.negativePrompt ||
    nextDialogue !== existing.dialogue ||
    nextBubbleStyle !== existing.bubbleStyle ||
    nextShotSize !== existing.shotSize ||
    nextCameraAngle !== existing.cameraAngle ||
    nextChainPrev !== existing.chainPrev ||
    nextMutedJson !== existing.mutedGlobalRefIdsJson ||
    nextPanelRefsJson !== existing.panelRefsJson;

  const nextStatus: GenerationBatchItemStatus =
    existing.status === "DONE" && generationInputChanged ? "DIRTY" : existing.status;

  const now = Date.now();
  getSqlite().transaction(() => {
    db.update(generationBatchItems)
      .set({
        ...(patch.code !== undefined ? { code: patch.code.trim() || existing.code } : {}),
        ...(patch.title !== undefined ? { title: patch.title.trim() } : {}),
        shotSize: nextShotSize,
        cameraAngle: nextCameraAngle,
        prompt: nextPrompt,
        negativePrompt: nextNegativePrompt,
        dialogue: nextDialogue,
        bubbleStyle: nextBubbleStyle,
        chainPrev: nextChainPrev,
        mutedGlobalRefIdsJson: nextMutedJson,
        panelRefsJson: nextPanelRefsJson,
        status: nextStatus,
        updatedAt: now,
      })
      .where(eq(generationBatchItems.id, existing.id))
      .run();

    recomputeBatchStats(batch.id);
  }).immediate();

  return getGenerationBatchDetail({ userId: params.userId, batchId: batch.id });
}

export function deleteGenerationBatchItem(params: {
  userId: string;
  batchId: string;
  itemId: string;
}): GenerationBatchDTO {
  ensureOrphansRecoveredOnce();
  const db = getDb();
  const batch = getOwnedBatchRow(params.userId, params.batchId);
  if (batch.status === "RUNNING" || getActiveBatchRuns().has(batch.id)) {
    throw new AiServiceError("批次正在运行中，请先暂停后再删除分镜", 409, "BATCH_RUNNING");
  }

  const existing = db
    .select()
    .from(generationBatchItems)
    .where(and(eq(generationBatchItems.id, params.itemId), eq(generationBatchItems.batchId, batch.id)))
    .get();
  if (!existing) {
    throw new AiServiceError("分镜条目不存在", 404, "BATCH_ITEM_NOT_FOUND");
  }

  const now = Date.now();
  getSqlite().transaction(() => {
    db.delete(generationBatchItems).where(eq(generationBatchItems.id, existing.id)).run();
    reindexBatchItemsInTx(batch.id, now);
    recomputeBatchStats(batch.id);
  }).immediate();

  return getGenerationBatchDetail({ userId: params.userId, batchId: batch.id });
}

export function reorderGenerationBatchItems(params: {
  userId: string;
  batchId: string;
  itemIds: string[];
}): GenerationBatchDTO {
  ensureOrphansRecoveredOnce();
  const db = getDb();
  const batch = getOwnedBatchRow(params.userId, params.batchId);
  if (batch.status === "RUNNING" || getActiveBatchRuns().has(batch.id)) {
    throw new AiServiceError("批次正在运行中，请先暂停后再调整顺序", 409, "BATCH_RUNNING");
  }

  const existingRows = db
    .select({ id: generationBatchItems.id, code: generationBatchItems.code })
    .from(generationBatchItems)
    .where(eq(generationBatchItems.batchId, batch.id))
    .all();

  const existingSet = new Set(existingRows.map((r) => r.id));
  if (
    params.itemIds.length !== existingRows.length ||
    new Set(params.itemIds).size !== existingRows.length ||
    params.itemIds.some((id) => !existingSet.has(id))
  ) {
    throw new AiServiceError("分镜排序列表与当前批次条目不匹配", 400, "INVALID_ITEM_ORDER");
  }

  const codeById = new Map(existingRows.map((r) => [r.id, r.code]));
  const now = Date.now();
  getSqlite().transaction(() => {
    for (let i = 0; i < params.itemIds.length; i += 1) {
      const id = params.itemIds[i];
      const oldCode = codeById.get(id) ?? "";
      const nextCode = /^P\d{2,}$/.test(oldCode) ? formatPanelCode(i) : oldCode;
      db.update(generationBatchItems)
        .set({ sortOrder: i, code: nextCode, updatedAt: now })
        .where(eq(generationBatchItems.id, id))
        .run();
    }
    db.update(generationBatches)
      .set({ updatedAt: now })
      .where(eq(generationBatches.id, batch.id))
      .run();
  }).immediate();

  return getGenerationBatchDetail({ userId: params.userId, batchId: batch.id });
}

function stripNoBubbleClauses(text: string): string {
  return text
    .replace(/,?\s*\bno\s+(?:text|speech\s+bubbles?)\b/gi, "")
    .replace(/\s*,\s*,+/g, ", ")
    .replace(/^[\s,，]+|[\s,，]+$/g, "")
    .trim();
}

function stripBubbleNegativeTokens(negativePrompt: string): string {
  return negativePrompt
    .split(/[,，]/)
    .map((token) => token.trim())
    .filter(
      (token) =>
        token.length > 0 &&
        !/^(?:no\s+)?(?:speech\s+bubbles?|dialogue\s+bubbles?|text)$/i.test(token)
    )
    .join(", ");
}

/**
 * Assemble a single-image GenerateImageRequest from a batch + panel + optional previous panel output.
 */
export function buildBatchItemGenerateRequest(
  batch: GenerationBatchDTO,
  item: GenerationBatchItemDTO,
  prevContext?: { outputMediaId: string; jobId: string | null } | null
): GenerateImageRequest {
  const hasDialogue = item.dialogue.trim().length > 0;
  const promptParts: string[] = [];
  if (batch.globalStylePrompt.trim()) {
    const styleLine = hasDialogue
      ? stripNoBubbleClauses(batch.globalStylePrompt.trim())
      : batch.globalStylePrompt.trim();
    if (styleLine) {
      promptParts.push(styleLine);
    }
  }
  const cameraTokens = [item.shotSize.trim(), item.cameraAngle.trim()].filter(Boolean);
  if (cameraTokens.length > 0) {
    promptParts.push(cameraTokens.join(" · "));
  }
  if (item.prompt.trim()) {
    promptParts.push(item.prompt.trim());
  }
  if (hasDialogue) {
    const bubbleStyleParts = [
      batch.globalBubbleStyle.trim(),
      item.bubbleStyle.trim(),
    ].filter(Boolean);
    const bubbleDirective = [
      "【漫画对话泡直出】",
      bubbleStyleParts.length > 0 ? `气泡样式与位置：${bubbleStyleParts.join("；")}。` : "",
      `在画面中直接绘制漫画对话气泡，避开人物面部，清晰准确地渲染台词原文：“${item.dialogue.trim()}”（仅渲染指定台词，不要额外乱码文字）。`,
    ]
      .filter(Boolean)
      .join("");
    promptParts.push(bubbleDirective);
  }
  const finalPrompt = promptParts.join("\n").trim() || item.title.trim() || item.code;
  const effectiveNegativePrompt = hasDialogue
    ? stripBubbleNegativeTokens(item.negativePrompt)
    : item.negativePrompt;

  const mutedSet = new Set(item.mutedGlobalRefIds);
  const refs: GenerationReferenceInput[] = [];

  if (item.chainPrev && prevContext?.outputMediaId) {
    refs.push({
      mediaId: prevContext.outputMediaId,
      roleKey: "continuity",
      roleLabel: "上一格画面",
      label: "承接上一格",
    });
  }

  for (const gRef of batch.globalRefs) {
    if (mutedSet.has(gRef.id)) continue;
    refs.push({
      mediaId: gRef.mediaId,
      roleKey: gRef.roleKey,
      roleLabel: gRef.roleLabel,
      ...(gRef.label ? { label: gRef.label } : {}),
      ...(gRef.promptId !== undefined ? { promptId: gRef.promptId } : {}),
    });
  }

  for (const pRef of item.panelRefs) {
    refs.push({
      mediaId: pRef.mediaId,
      roleKey: pRef.roleKey,
      roleLabel: pRef.roleLabel,
      ...(pRef.label ? { label: pRef.label } : {}),
      ...(pRef.promptId !== undefined ? { promptId: pRef.promptId } : {}),
    });
  }

  const dedupedRefs = refs.slice(0, 8);
  const n = Math.max(1, Math.min(4, batch.costOptions.n ?? 1));
  const extraParams =
    batch.costOptions.reuseSeed && typeof batch.costOptions.seed === "number"
      ? { seed: batch.costOptions.seed }
      : undefined;

  return {
    ...(batch.providerId ? { providerId: batch.providerId } : {}),
    ...(batch.modelId ? { modelId: batch.modelId } : {}),
    prompt: finalPrompt,
    negativePrompt: effectiveNegativePrompt,
    aspectRatio: batch.aspectRatio ?? null,
    references: dedupedRefs,
    ...(item.chainPrev && prevContext?.outputMediaId
      ? {
          parentJobId: prevContext.jobId,
          parentMediaId: prevContext.outputMediaId,
          startNewSeries: false,
        }
      : { startNewSeries: true }),
    imageSettings: {
      ...(batch.resolution ? { resolution: batch.resolution } : {}),
      n,
    },
    n,
    ...(extraParams ? { extraParams } : {}),
  };
}

function selectTargetItemIds(
  items: GenerationBatchItemDTO[],
  action: "run" | "resume" | "retry_failed" | "run_item",
  options: { itemId?: string; onlyDirty: boolean; pilotFirst: boolean }
): string[] {
  if (action === "run_item") {
    if (!options.itemId) {
      throw new AiServiceError("请指定要生成的分镜条目 ID", 400, "ITEM_ID_REQUIRED");
    }
    const target = items.find((i) => i.id === options.itemId);
    if (!target) {
      throw new AiServiceError("分镜条目不存在", 404, "BATCH_ITEM_NOT_FOUND");
    }
    return [target.id];
  }

  if (action === "retry_failed") {
    return items.filter((i) => i.status === "FAILED").map((i) => i.id);
  }

  if (action === "resume") {
    const candidates = items
      .filter((i) =>
        i.status === "PENDING" ||
        i.status === "DRAFT" ||
        i.status === "DIRTY" ||
        i.status === "FAILED"
      )
      .map((i) => i.id);
    return options.pilotFirst ? candidates.slice(0, 1) : candidates;
  }

  // action === "run"
  const candidates = (
    options.onlyDirty
      ? items.filter(
          (i) =>
            i.status === "DRAFT" ||
            i.status === "DIRTY" ||
            i.status === "PENDING" ||
            i.status === "FAILED"
        )
      : items
  ).map((i) => i.id);

  return options.pilotFirst ? candidates.slice(0, 1) : candidates;
}

export async function waitForBatchRun(batchId: string): Promise<void> {
  const active = getActiveBatchRuns().get(batchId);
  if (active) {
    await active.promise;
  }
}

export async function executeBatchAction(params: {
  user: SafeUser;
  batchId: string;
  action: GenerationBatchAction;
  itemId?: string;
  overrides?: { pilotFirst?: boolean; onlyDirty?: boolean };
  ipAddress?: string | null;
  runner?: BatchItemJobRunner;
}): Promise<GenerationBatchResponse> {
  ensureOrphansRecoveredOnce();
  const db = getDb();
  const { user, batchId, action } = params;
  const activeRuns = getActiveBatchRuns();

  const initialBatch = getGenerationBatchDetail({ userId: user.id, batchId });

  if (action === "pause") {
    const active = activeRuns.get(batchId);
    if (!active) {
      if (initialBatch.status === "PAUSED") {
        return {
          batch: initialBatch,
          quota: getUserQuotaSummary(user),
          started: false,
        };
      }
      throw new AiServiceError("当前批次未在执行中，无法暂停", 409, "BATCH_NOT_RUNNING");
    }
    active.stopSignal = "pause";
    active.pausedReason = "USER_PAUSED";
    return {
      batch: getGenerationBatchDetail({ userId: user.id, batchId }),
      quota: getUserQuotaSummary(user),
      started: false,
    };
  }

  if (action === "cancel") {
    const active = activeRuns.get(batchId);
    if (active) {
      active.stopSignal = "cancel";
      return {
        batch: getGenerationBatchDetail({ userId: user.id, batchId }),
        quota: getUserQuotaSummary(user),
        started: false,
      };
    }

    if (initialBatch.status === "CANCELLED") {
      return {
        batch: initialBatch,
        quota: getUserQuotaSummary(user),
        started: false,
      };
    }

    const now = Date.now();
    getSqlite().transaction(() => {
      const rows = db
        .select()
        .from(generationBatchItems)
        .where(eq(generationBatchItems.batchId, batchId))
        .all();
      for (const row of rows) {
        if (row.status === "PENDING" || row.status === "RUNNING") {
          db.update(generationBatchItems)
            .set({
              status: row.jobId ? "DIRTY" : "DRAFT",
              updatedAt: now,
            })
            .where(eq(generationBatchItems.id, row.id))
            .run();
        }
      }
      db.update(generationBatches)
        .set({
          status: "CANCELLED",
          completedAt: now,
          updatedAt: now,
        })
        .where(eq(generationBatches.id, batchId))
        .run();
      recomputeBatchStats(batchId);
    }).immediate();

    return {
      batch: getGenerationBatchDetail({ userId: user.id, batchId }),
      quota: getUserQuotaSummary(user),
      started: false,
    };
  }

  // Starting an execution run: run | resume | retry_failed | run_item
  if (activeRuns.has(batchId) || initialBatch.status === "RUNNING") {
    throw new AiServiceError("当前批次已在运行中", 409, "BATCH_ALREADY_RUNNING");
  }

  const allItems = initialBatch.items ?? [];
  const onlyDirty = params.overrides?.onlyDirty ?? initialBatch.costOptions.onlyDirty;
  const pilotFirst = params.overrides?.pilotFirst ?? initialBatch.costOptions.pilotFirst;
  const targetIds = selectTargetItemIds(allItems, action, {
    itemId: params.itemId,
    onlyDirty,
    pilotFirst,
  });

  if (targetIds.length === 0) {
    return {
      batch: initialBatch,
      quota: getUserQuotaSummary(user),
      started: false,
    };
  }

  // Quota pre-check before starting when using default runner & GLOBAL provider
  const quotaBefore = getUserQuotaSummary(user);
  if (!params.runner) {
    let usesGlobalProvider = true;
    try {
      const resolved = resolveProviderForUser(
        user.id,
        "IMAGE",
        initialBatch.providerId ?? undefined
      );
      usesGlobalProvider = resolved.scope === "GLOBAL";
    } catch {
      // Let actual item execution surface provider availability errors cleanly
      usesGlobalProvider = false;
    }
    if (usesGlobalProvider && !quotaBefore.unlimited && quotaBefore.remainingToday <= 0) {
      db.update(generationBatches)
        .set({
          status: "PAUSED",
          updatedAt: Date.now(),
        })
        .where(eq(generationBatches.id, batchId))
        .run();
      return {
        batch: getGenerationBatchDetail({ userId: user.id, batchId }),
        quota: quotaBefore,
        started: false,
        pausedReason: "QUOTA_EXCEEDED",
      };
    }
  }

  const targetIdSet = new Set(targetIds);
  const now = Date.now();
  const bgTask = createBackgroundTask({
    kind: "AI_BATCH_GENERATE",
    stage: "QUEUED",
    actorId: user.id,
    targetType: "generation_batch",
    targetId: batchId,
    totalItems: targetIds.length,
    initialLog: `启动批量分镜生图：${initialBatch.title}（共 ${targetIds.length} 格，并发 ${initialBatch.concurrency}）`,
  });

  getSqlite().transaction(() => {
    db.update(generationBatchItems)
      .set({
        status: "PENDING",
        errorMessage: null,
        updatedAt: now,
      })
      .where(
        and(
          eq(generationBatchItems.batchId, batchId),
          inArray(generationBatchItems.id, targetIds)
        )
      )
      .run();

    db.update(generationBatches)
      .set({
        status: "RUNNING",
        backgroundTaskId: bgTask.id,
        completedAt: null,
        updatedAt: now,
      })
      .where(eq(generationBatches.id, batchId))
      .run();

    recomputeBatchStats(batchId);
  }).immediate();

  const runner: BatchItemJobRunner =
    params.runner ??
    (async ({ user: u, input, ipAddress }) =>
      runGenerationJob({ user: u, input, ipAddress }));

  const activeRun: ActiveBatchRun = {
    batchId,
    userId: user.id,
    taskId: bgTask.id,
    stopSignal: null,
    pausedReason: null,
    promise: Promise.resolve(),
  };

  const runLoop = async () => {
    const concurrency = clampConcurrency(initialBatch.concurrency);
    const inFlight = new Set<Promise<void>>();
    let processedCount = 0;
    let succeededCount = 0;
    let failedCount = 0;

    const findNextRunnable = (): {
      item: GenerationBatchItemDTO;
      prevContext: { outputMediaId: string; jobId: string | null } | null;
    } | null => {
      const latest = getGenerationBatchDetail({ userId: user.id, batchId });
      const ordered = latest.items ?? [];

      for (let i = 0; i < ordered.length; i += 1) {
        const item = ordered[i];
        if (!targetIdSet.has(item.id) || item.status !== "PENDING") continue;

        if (!item.chainPrev || i === 0) {
          return { item, prevContext: null };
        }

        const prev = ordered[i - 1];
        if (prev.status === "DONE") {
          if (!prev.outputMediaId) {
            db.update(generationBatchItems)
              .set({
                status: "FAILED",
                errorMessage: `前置分镜 ${prev.code} 缺少成图输出，无法承接`,
                updatedAt: Date.now(),
              })
              .where(eq(generationBatchItems.id, item.id))
              .run();
            processedCount += 1;
            failedCount += 1;
            recomputeBatchStats(batchId);
            continue;
          }
          return {
            item,
            prevContext: { outputMediaId: prev.outputMediaId, jobId: prev.jobId },
          };
        }

        if (prev.status === "PENDING" || prev.status === "RUNNING") {
          // Wait for predecessor to finish while allowing non-dependent panels to proceed
          continue;
        }

        // Predecessor is FAILED / DRAFT / DIRTY (not scheduled or already failed)
        const reason =
          prev.status === "FAILED"
            ? `前置分镜 ${prev.code} 生成失败，已跳过承接`
            : `前置分镜 ${prev.code} 尚未生成，无法承接上一格`;
        db.update(generationBatchItems)
          .set({
            status: "FAILED",
            errorMessage: reason,
            updatedAt: Date.now(),
          })
          .where(eq(generationBatchItems.id, item.id))
          .run();
        processedCount += 1;
        failedCount += 1;
        recomputeBatchStats(batchId);
        updateBackgroundTaskProgress(bgTask.id, {
          stage: "RUNNING",
          processedItems: processedCount,
          succeededItems: succeededCount,
          failedItems: failedCount,
          log: { stage: "RUNNING", level: "warn", message: `${item.code}: ${reason}` },
        });
      }

      return null;
    };

    const launchItem = (
      batchSnapshot: GenerationBatchDTO,
      item: GenerationBatchItemDTO,
      prevContext: { outputMediaId: string; jobId: string | null } | null
    ): Promise<void> => {
      db.update(generationBatchItems)
        .set({
          status: "RUNNING",
          errorMessage: null,
          updatedAt: Date.now(),
        })
        .where(eq(generationBatchItems.id, item.id))
        .run();

      updateBackgroundTaskProgress(bgTask.id, {
        stage: "RUNNING",
        currentItem: `${item.code}${item.title ? ` · ${item.title}` : ""}`,
      });

      const jobInput = buildBatchItemGenerateRequest(batchSnapshot, item, prevContext);

      return (async () => {
        try {
          const result = await runner({
            user,
            batch: batchSnapshot,
            item,
            input: jobInput,
            ipAddress: params.ipAddress,
          });
          db.update(generationBatchItems)
            .set({
              status: "DONE",
              jobId: result.job.id,
              errorMessage: null,
              updatedAt: Date.now(),
            })
            .where(eq(generationBatchItems.id, item.id))
            .run();
          processedCount += 1;
          succeededCount += 1;
          recomputeBatchStats(batchId);
          updateBackgroundTaskProgress(bgTask.id, {
            stage: "RUNNING",
            processedItems: processedCount,
            succeededItems: succeededCount,
            failedItems: failedCount,
            relatedJobId: result.job.id,
            log: { stage: "RUNNING", message: `${item.code} 生成完成` },
          });
        } catch (err) {
          if (
            err instanceof AiServiceError &&
            (err.code === "QUOTA_EXCEEDED" || err.code === "SITE_AI_QUOTA_EXCEEDED")
          ) {
            activeRun.stopSignal = "pause";
            activeRun.pausedReason = err.code;
            db.update(generationBatchItems)
              .set({
                status: "PENDING",
                errorMessage: err.message,
                updatedAt: Date.now(),
              })
              .where(eq(generationBatchItems.id, item.id))
              .run();
            recomputeBatchStats(batchId);
            updateBackgroundTaskProgress(bgTask.id, {
              stage: "PAUSED",
              log: {
                stage: "PAUSED",
                level: "warn",
                message: `配额耗尽（${err.message}），已自动暂停批次`,
              },
            });
            return;
          }

          const message = err instanceof Error ? err.message : String(err || "生成失败");
          db.update(generationBatchItems)
            .set({
              status: "FAILED",
              retryCount: item.retryCount + 1,
              errorMessage: message.slice(0, 1000),
              updatedAt: Date.now(),
            })
            .where(eq(generationBatchItems.id, item.id))
            .run();
          processedCount += 1;
          failedCount += 1;
          recomputeBatchStats(batchId);
          updateBackgroundTaskProgress(bgTask.id, {
            stage: "RUNNING",
            processedItems: processedCount,
            succeededItems: succeededCount,
            failedItems: failedCount,
            log: { stage: "RUNNING", level: "error", message: `${item.code} 失败: ${message}` },
          });
        }
      })();
    };

    try {
      while (true) {
        if (!activeRun.stopSignal) {
          while (inFlight.size < concurrency && !activeRun.stopSignal) {
            const next = findNextRunnable();
            if (!next) break;
            const latestBatch = getGenerationBatchDetail({ userId: user.id, batchId });
            const p = launchItem(latestBatch, next.item, next.prevContext).finally(() => {
              inFlight.delete(p);
            });
            inFlight.add(p);
          }
        }

        if (inFlight.size === 0) {
          // One more check in case dependency failures updated counts or unblocked nothing
          if (!activeRun.stopSignal && findNextRunnable()) {
            continue;
          }
          break;
        }

        await Promise.race(inFlight);
      }

      if (inFlight.size > 0) {
        await Promise.allSettled(inFlight);
      }

      const endNow = Date.now();
      const finalRows = db
        .select()
        .from(generationBatchItems)
        .where(eq(generationBatchItems.batchId, batchId))
        .all();
      const counts = computeCountsFromRows(finalRows);

      let finalBatchStatus: GenerationBatchStatus;
      let completedAt: number | null = null;

      if (activeRun.stopSignal === "pause") {
        finalBatchStatus = "PAUSED";
      } else if (activeRun.stopSignal === "cancel") {
        finalBatchStatus = "CANCELLED";
        completedAt = endNow;
        for (const row of finalRows) {
          if (row.status === "PENDING") {
            db.update(generationBatchItems)
              .set({
                status: row.jobId ? "DIRTY" : "DRAFT",
                updatedAt: endNow,
              })
              .where(eq(generationBatchItems.id, row.id))
              .run();
          }
        }
      } else if (counts.failed > 0) {
        finalBatchStatus = "PARTIAL_FAILED";
        completedAt = endNow;
      } else if (counts.done === finalRows.length) {
        finalBatchStatus = "SUCCEEDED";
        completedAt = endNow;
      } else {
        // e.g. pilotFirst completed its 1 panel while others remain DRAFT/DIRTY
        finalBatchStatus = "PAUSED";
      }

      const refreshedRows = db
        .select({ status: generationBatchItems.status })
        .from(generationBatchItems)
        .where(eq(generationBatchItems.batchId, batchId))
        .all();
      const refreshedCounts = computeCountsFromRows(refreshedRows);

      db.update(generationBatches)
        .set({
          status: finalBatchStatus,
          totalItems: refreshedRows.length,
          doneItems: refreshedCounts.done,
          failedItems: refreshedCounts.failed,
          completedAt,
          updatedAt: endNow,
        })
        .where(eq(generationBatches.id, batchId))
        .run();

      if (finalBatchStatus === "CANCELLED") {
        updateBackgroundTaskProgress(bgTask.id, {
          status: "CANCELLED",
          stage: "CANCELLED",
          processedItems: processedCount,
          succeededItems: succeededCount,
          failedItems: failedCount,
          currentItem: null,
          log: { stage: "CANCELLED", level: "warn", message: "批量任务已取消" },
        });
      } else if (finalBatchStatus === "PARTIAL_FAILED" && succeededCount === 0) {
        failBackgroundTask(bgTask.id, {
          errorStage: "RUNNING",
          errorMessage: `批量生图失败（${failedCount}/${targetIds.length} 格失败）`,
          summary: {
            batchId,
            status: finalBatchStatus,
            succeededCount,
            failedCount,
          },
        });
      } else {
        completeBackgroundTask(bgTask.id, {
          stage: "DONE",
          totalItems: targetIds.length,
          processedItems: processedCount,
          succeededItems: succeededCount,
          failedItems: failedCount,
          summary: {
            batchId,
            status: finalBatchStatus,
            succeededCount,
            failedCount,
            pausedReason: activeRun.pausedReason,
          },
          log:
            finalBatchStatus === "PAUSED"
              ? `批次已暂停（本次完成 ${succeededCount} 格）`
              : `批次执行完成（成功 ${succeededCount}，失败 ${failedCount}）`,
        });
      }

      logAudit({
        actorId: user.id,
        action: "ai.batch_generate",
        targetType: "generation_batch",
        targetId: batchId,
        detail: {
          action,
          status: finalBatchStatus,
          targetCount: targetIds.length,
          succeededCount,
          failedCount,
        },
        ipAddress: params.ipAddress,
      });
    } catch (unexpectedErr) {
      const msg =
        unexpectedErr instanceof Error ? unexpectedErr.message : String(unexpectedErr);
      db.update(generationBatches)
        .set({
          status: "PARTIAL_FAILED",
          updatedAt: Date.now(),
        })
        .where(eq(generationBatches.id, batchId))
        .run();
      failBackgroundTask(bgTask.id, {
        errorStage: "SCHEDULER",
        errorMessage: msg,
        summary: { batchId },
      });
    } finally {
      activeRuns.delete(batchId);
    }
  };

  activeRuns.set(batchId, activeRun);
  activeRun.promise = runLoop();

  return {
    batch: getGenerationBatchDetail({ userId: user.id, batchId }),
    quota: quotaBefore,
    started: true,
  };
}
