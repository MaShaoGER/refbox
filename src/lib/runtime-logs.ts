import { AsyncLocalStorage } from "node:async_hooks";
import { EventEmitter } from "node:events";
import { NextResponse } from "next/server";
import { and, desc, eq, gte, inArray, lt, or, like } from "drizzle-orm";
import { getDb, getSqlite } from "@/db";
import { apiCallLogs, auditLogs, backgroundTasks, users } from "@/db/schema";
import { getClientIp } from "@/lib/auth";
import { generateId } from "@/lib/crypto";
import type {
  ApiCallLogDTO,
  AuditLogDTO,
  BackgroundTaskDTO,
  BackgroundTaskKind,
  BackgroundTaskLogEntry,
  BackgroundTaskStatus,
  RuntimeLogsListResponse,
} from "@/types/api";

const MAX_TASK_LOGS = 50;

export interface RequestLogContext {
  requestId: string;
  actorId?: string | null;
  patId?: string | null;
  callerName?: string | null;
  relatedTaskId?: string | null;
  relatedJobId?: string | null;
}

const requestContextStorage = new AsyncLocalStorage<RequestLogContext>();

declare global {
  var __refboxTaskEvents: EventEmitter | undefined;
}

function getTaskEventBus(): EventEmitter {
  if (!globalThis.__refboxTaskEvents) {
    const bus = new EventEmitter();
    bus.setMaxListeners(100);
    globalThis.__refboxTaskEvents = bus;
  }
  return globalThis.__refboxTaskEvents;
}

export function getCurrentRequestContext(): RequestLogContext | undefined {
  return requestContextStorage.getStore();
}

export function updateCurrentRequestContext(patch: Partial<RequestLogContext>): void {
  const ctx = requestContextStorage.getStore();
  if (!ctx) return;
  Object.assign(ctx, patch);
}

export function redactSensitiveText(input: string | null | undefined, maxLen = 600): string {
  if (!input) return "";
  let text = String(input);
  // Mask bearer / API tokens / PATs / Google keys / URL query secrets
  text = text.replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [REDACTED]");
  text = text.replace(/\brfb_[A-Za-z0-9_-]{6,}/g, "rfb_[REDACTED]");
  text = text.replace(/\bsk-[A-Za-z0-9_-]{8,}/g, "sk-[REDACTED]");
  text = text.replace(/\bAIza[0-9A-Za-z_-]{10,}/g, "AIza[REDACTED]");
  text = text.replace(
    /([?&](?:X-Amz-Signature|X-Amz-Credential|X-Amz-Security-Token|Signature|token|access_token|api_key|apikey|key|secret|auth)=)[^&\s"'`]+/gi,
    "$1[REDACTED]"
  );
  text = text.replace(
    /(["']?(?:apiKey|api_key|authorization|token|secret|password)["']?\s*[:=]\s*["']?)([^"'\s,}]+)/gi,
    "$1[REDACTED]"
  );
  if (text.length > maxLen) {
    return `${text.slice(0, maxLen - 1)}…`;
  }
  return text;
}

function parseJsonSafe<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function toBackgroundTaskDTO(
  row: typeof backgroundTasks.$inferSelect,
  actorName: string | null
): BackgroundTaskDTO {
  return {
    id: row.id,
    kind: row.kind,
    status: row.status,
    stage: row.stage,
    actorId: row.actorId ?? null,
    actorName,
    targetType: row.targetType ?? null,
    targetId: row.targetId ?? null,
    requestId: row.requestId ?? null,
    relatedJobId: row.relatedJobId ?? null,
    totalItems: row.totalItems,
    processedItems: row.processedItems,
    succeededItems: row.succeededItems,
    failedItems: row.failedItems,
    currentItem: row.currentItem ?? null,
    summary: parseJsonSafe<Record<string, unknown> | null>(row.summaryJson, null),
    logs: parseJsonSafe<BackgroundTaskLogEntry[]>(row.logsJson, []),
    errorStage: row.errorStage ?? null,
    errorMessage: row.errorMessage ?? null,
    createdAt: row.createdAt,
    startedAt: row.startedAt ?? null,
    updatedAt: row.updatedAt,
    completedAt: row.completedAt ?? null,
  };
}

function resolveActorInfo(
  ids: Array<string | null | undefined>
): Map<string, { name: string; username: string; displayName: string }> {
  const unique = Array.from(new Set(ids.filter((x): x is string => Boolean(x))));
  if (unique.length === 0) return new Map();
  const rows = getDb()
    .select({ id: users.id, displayName: users.displayName, username: users.username })
    .from(users)
    .where(inArray(users.id, unique))
    .all();
  return new Map(
    rows.map((u) => [
      u.id,
      { name: u.displayName || u.username, username: u.username, displayName: u.displayName },
    ])
  );
}

function resolveActorNames(ids: Array<string | null | undefined>): Map<string, string> {
  const map = resolveActorInfo(ids);
  return new Map(Array.from(map.entries()).map(([id, info]) => [id, info.name]));
}

function emitTaskSnapshot(taskId: string): void {
  const dto = getBackgroundTask(taskId);
  if (!dto) return;
  getTaskEventBus().emit(`task:${taskId}`, dto);
}

export function createBackgroundTask(params: {
  id?: string;
  kind: BackgroundTaskKind;
  stage?: string;
  actorId?: string | null;
  targetType?: string | null;
  targetId?: string | null;
  requestId?: string | null;
  relatedJobId?: string | null;
  totalItems?: number;
  initialLog?: string;
  status?: BackgroundTaskStatus;
}): BackgroundTaskDTO {
  const db = getDb();
  const ctx = getCurrentRequestContext();
  const id = params.id || generateId();
  const now = Date.now();
  const status = params.status ?? "RUNNING";
  const stage = params.stage ?? "INIT";
  const logs: BackgroundTaskLogEntry[] = params.initialLog
    ? [{ at: now, stage, message: redactSensitiveText(params.initialLog, 300), level: "info" }]
    : [];

  db.insert(backgroundTasks)
    .values({
      id,
      kind: params.kind,
      status,
      stage,
      actorId: params.actorId ?? ctx?.actorId ?? null,
      targetType: params.targetType ?? null,
      targetId: params.targetId ?? null,
      requestId: params.requestId ?? ctx?.requestId ?? null,
      relatedJobId: params.relatedJobId ?? ctx?.relatedJobId ?? null,
      totalItems: params.totalItems ?? 0,
      processedItems: 0,
      succeededItems: 0,
      failedItems: 0,
      currentItem: null,
      summaryJson: null,
      logsJson: JSON.stringify(logs),
      errorStage: null,
      errorMessage: null,
      createdAt: now,
      startedAt: status === "RUNNING" ? now : null,
      updatedAt: now,
      completedAt: null,
    })
    .run();

  if (ctx) {
    ctx.relatedTaskId = id;
    if (params.relatedJobId) ctx.relatedJobId = params.relatedJobId;
  }

  const created = getBackgroundTask(id)!;
  getTaskEventBus().emit(`task:${id}`, created);
  return created;
}

export function updateBackgroundTaskProgress(
  taskId: string,
  patch: {
    status?: BackgroundTaskStatus;
    stage?: string;
    totalItems?: number;
    processedItems?: number;
    succeededItems?: number;
    failedItems?: number;
    currentItem?: string | null;
    relatedJobId?: string | null;
    log?: { message: string; level?: "info" | "warn" | "error"; stage?: string };
  }
): void {
  const db = getDb();
  const existing = db
    .select()
    .from(backgroundTasks)
    .where(eq(backgroundTasks.id, taskId))
    .get();
  if (!existing) return;

  const now = Date.now();
  const nextStage = patch.stage ?? existing.stage;
  let logs = parseJsonSafe<BackgroundTaskLogEntry[]>(existing.logsJson, []);
  if (patch.log?.message) {
    logs = [
      ...logs,
      {
        at: now,
        stage: patch.log.stage ?? nextStage,
        message: redactSensitiveText(patch.log.message, 300),
        level: patch.log.level ?? "info",
      },
    ].slice(-MAX_TASK_LOGS);
  }

  db.update(backgroundTasks)
    .set({
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.status === "RUNNING" && !existing.startedAt ? { startedAt: now } : {}),
      stage: nextStage,
      ...(patch.totalItems !== undefined ? { totalItems: patch.totalItems } : {}),
      ...(patch.processedItems !== undefined ? { processedItems: patch.processedItems } : {}),
      ...(patch.succeededItems !== undefined ? { succeededItems: patch.succeededItems } : {}),
      ...(patch.failedItems !== undefined ? { failedItems: patch.failedItems } : {}),
      ...(patch.currentItem !== undefined ? { currentItem: patch.currentItem } : {}),
      ...(patch.relatedJobId !== undefined ? { relatedJobId: patch.relatedJobId } : {}),
      logsJson: JSON.stringify(logs),
      updatedAt: now,
    })
    .where(eq(backgroundTasks.id, taskId))
    .run();

  emitTaskSnapshot(taskId);
}

export function completeBackgroundTask(
  taskId: string,
  params?: {
    stage?: string;
    totalItems?: number;
    processedItems?: number;
    succeededItems?: number;
    failedItems?: number;
    summary?: Record<string, unknown> | null;
    log?: string;
  }
): void {
  const db = getDb();
  const existing = db
    .select()
    .from(backgroundTasks)
    .where(eq(backgroundTasks.id, taskId))
    .get();
  if (!existing) return;

  const now = Date.now();
  const stage = params?.stage ?? "DONE";
  let logs = parseJsonSafe<BackgroundTaskLogEntry[]>(existing.logsJson, []);
  if (params?.log) {
    logs = [
      ...logs,
      {
        at: now,
        stage,
        message: redactSensitiveText(params.log, 300),
        level: "info" as const,
      },
    ].slice(-MAX_TASK_LOGS);
  }

  db.update(backgroundTasks)
    .set({
      status: "SUCCEEDED",
      stage,
      ...(params?.totalItems !== undefined ? { totalItems: params.totalItems } : {}),
      ...(params?.processedItems !== undefined ? { processedItems: params.processedItems } : {}),
      ...(params?.succeededItems !== undefined ? { succeededItems: params.succeededItems } : {}),
      ...(params?.failedItems !== undefined ? { failedItems: params.failedItems } : {}),
      currentItem: null,
      summaryJson: params?.summary ? JSON.stringify(params.summary) : existing.summaryJson,
      logsJson: JSON.stringify(logs),
      updatedAt: now,
      completedAt: now,
    })
    .where(eq(backgroundTasks.id, taskId))
    .run();

  emitTaskSnapshot(taskId);
}

export function failBackgroundTask(
  taskId: string,
  params: {
    errorStage?: string;
    errorMessage: string;
    summary?: Record<string, unknown> | null;
  }
): void {
  const db = getDb();
  const existing = db
    .select()
    .from(backgroundTasks)
    .where(eq(backgroundTasks.id, taskId))
    .get();
  if (!existing) return;

  const now = Date.now();
  const stage = params.errorStage ?? existing.stage ?? "FAILED";
  const safeError = redactSensitiveText(params.errorMessage, 600);
  const logs = [
    ...parseJsonSafe<BackgroundTaskLogEntry[]>(existing.logsJson, []),
    { at: now, stage, message: safeError, level: "error" as const },
  ].slice(-MAX_TASK_LOGS);

  db.update(backgroundTasks)
    .set({
      status: "FAILED",
      stage,
      currentItem: null,
      errorStage: stage,
      errorMessage: safeError,
      ...(params.summary ? { summaryJson: JSON.stringify(params.summary) } : {}),
      logsJson: JSON.stringify(logs),
      updatedAt: now,
      completedAt: now,
    })
    .where(eq(backgroundTasks.id, taskId))
    .run();

  emitTaskSnapshot(taskId);
}

export function getBackgroundTask(taskId: string): BackgroundTaskDTO | null {
  const row = getDb()
    .select()
    .from(backgroundTasks)
    .where(eq(backgroundTasks.id, taskId))
    .get();
  if (!row) return null;
  const actorMap = resolveActorNames([row.actorId]);
  return toBackgroundTaskDTO(row, row.actorId ? (actorMap.get(row.actorId) ?? null) : null);
}

export function subscribeBackgroundTask(
  taskId: string,
  listener: (task: BackgroundTaskDTO) => void
): () => void {
  const bus = getTaskEventBus();
  const channel = `task:${taskId}`;
  bus.on(channel, listener);
  return () => {
    bus.off(channel, listener);
  };
}

export function listBackgroundTasks(params: {
  page?: number;
  pageSize?: number;
  kind?: string;
  status?: string;
  activeOnly?: boolean;
  from?: number;
  until?: number;
  q?: string;
}): RuntimeLogsListResponse<BackgroundTaskDTO> {
  const db = getDb();
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 25));

  const conditions = [];
  if (params.kind && params.kind !== "ALL") {
    conditions.push(eq(backgroundTasks.kind, params.kind as BackgroundTaskKind));
  }
  if (params.activeOnly) {
    conditions.push(inArray(backgroundTasks.status, ["PENDING", "RUNNING"]));
  } else if (params.status && params.status !== "ALL") {
    conditions.push(eq(backgroundTasks.status, params.status as BackgroundTaskStatus));
  }
  if (params.from !== undefined) {
    conditions.push(gte(backgroundTasks.createdAt, params.from));
  }
  if (params.until !== undefined) {
    conditions.push(lt(backgroundTasks.createdAt, params.until));
  }
  if (params.q?.trim()) {
    const q = params.q.trim();
    conditions.push(
      or(
        eq(backgroundTasks.id, q),
        eq(backgroundTasks.requestId, q),
        eq(backgroundTasks.relatedJobId, q),
        eq(backgroundTasks.targetId, q),
        like(backgroundTasks.errorMessage, `%${q}%`)
      )
    );
  }

  const whereExpr = conditions.length > 0 ? and(...conditions) : undefined;
  const allRows = whereExpr
    ? db
        .select()
        .from(backgroundTasks)
        .where(whereExpr)
        .orderBy(desc(backgroundTasks.createdAt))
        .all()
    : db
        .select()
        .from(backgroundTasks)
        .orderBy(desc(backgroundTasks.createdAt))
        .all();

  const total = allRows.length;
  const sliced = allRows.slice((page - 1) * pageSize, page * pageSize);
  const actorMap = resolveActorNames(sliced.map((r) => r.actorId));

  return {
    items: sliced.map((row) =>
      toBackgroundTaskDTO(row, row.actorId ? (actorMap.get(row.actorId) ?? null) : null)
    ),
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export function recordApiCallLog(entry: {
  requestId: string;
  actorId?: string | null;
  patId?: string | null;
  callerName?: string | null;
  method: string;
  path: string;
  statusCode: number;
  durationMs: number;
  relatedTaskId?: string | null;
  relatedJobId?: string | null;
  errorCode?: string | null;
  errorSummary?: string | null;
  ipAddress?: string | null;
}): void {
  try {
    const db = getDb();
    db.insert(apiCallLogs)
      .values({
        id: generateId(),
        requestId: entry.requestId,
        actorId: entry.actorId ?? null,
        patId: entry.patId ?? null,
        callerName: entry.callerName ? redactSensitiveText(entry.callerName, 120) : null,
        method: entry.method.slice(0, 16),
        path: entry.path.slice(0, 240),
        statusCode: entry.statusCode,
        durationMs: Math.max(0, Math.round(entry.durationMs)),
        relatedTaskId: entry.relatedTaskId ?? null,
        relatedJobId: entry.relatedJobId ?? null,
        errorCode: entry.errorCode ? entry.errorCode.slice(0, 80) : null,
        errorSummary: entry.errorSummary ? redactSensitiveText(entry.errorSummary, 400) : null,
        ipAddress: entry.ipAddress ?? null,
        createdAt: Date.now(),
      })
      .run();
  } catch (err) {
    console.error("[RefBox] Failed to record api_call_logs", err);
  }
}

export function listApiCallLogs(params: {
  page?: number;
  pageSize?: number;
  statusGroup?: string;
  pathPrefix?: string;
  from?: number;
  until?: number;
  q?: string;
}): RuntimeLogsListResponse<ApiCallLogDTO> {
  const sqlite = getSqlite();
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 25));

  const conditions: string[] = [];
  const bindings: Record<string, string | number> = {};

  if (params.statusGroup === "2xx") {
    conditions.push("status_code >= 200 AND status_code < 300");
  } else if (params.statusGroup === "4xx") {
    conditions.push("status_code >= 400 AND status_code < 500");
  } else if (params.statusGroup === "5xx") {
    conditions.push("status_code >= 500");
  } else if (params.statusGroup === "ERROR") {
    conditions.push("status_code >= 400");
  }

  if (params.pathPrefix?.trim()) {
    conditions.push("path LIKE @pathPrefix");
    bindings.pathPrefix = `${params.pathPrefix.trim()}%`;
  }
  if (params.from !== undefined) {
    conditions.push("created_at >= @from");
    bindings.from = params.from;
  }
  if (params.until !== undefined) {
    conditions.push("created_at < @until");
    bindings.until = params.until;
  }
  if (params.q?.trim()) {
    conditions.push(
      "(request_id = @exactQ OR related_task_id = @exactQ OR related_job_id = @exactQ OR caller_name LIKE @likeQ OR path LIKE @likeQ OR error_code LIKE @likeQ)"
    );
    bindings.exactQ = params.q.trim();
    bindings.likeQ = `%${params.q.trim()}%`;
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  const total = (
    sqlite
      .prepare(`SELECT count(*) AS count FROM api_call_logs ${whereSql}`)
      .get(bindings) as { count: number }
  ).count;

  const rows = sqlite
    .prepare(
      `SELECT id, request_id AS requestId, actor_id AS actorId, pat_id AS patId, caller_name AS callerName,
              method, path, status_code AS statusCode, duration_ms AS durationMs,
              related_task_id AS relatedTaskId, related_job_id AS relatedJobId,
              error_code AS errorCode, error_summary AS errorSummary, ip_address AS ipAddress,
              created_at AS createdAt
       FROM api_call_logs
       ${whereSql}
       ORDER BY created_at DESC
       LIMIT @limit OFFSET @offset`
    )
    .all({
      ...bindings,
      limit: pageSize,
      offset: (page - 1) * pageSize,
    }) as Array<Omit<ApiCallLogDTO, "actorName">>;

  const actorMap = resolveActorNames(rows.map((r) => r.actorId));
  return {
    items: rows.map((row) => ({
      ...row,
      actorName: row.actorId ? (actorMap.get(row.actorId) ?? null) : null,
    })),
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export function listAuditLogs(params: {
  page?: number;
  pageSize?: number;
  action?: string;
  from?: number;
  until?: number;
  q?: string;
}): RuntimeLogsListResponse<AuditLogDTO> {
  const sqlite = getSqlite();
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 25));

  const conditions: string[] = [];
  const bindings: Record<string, string | number> = {};

  if (params.action?.trim() && params.action !== "ALL") {
    conditions.push("action LIKE @actionPrefix");
    bindings.actionPrefix = `${params.action.trim()}%`;
  }
  if (params.from !== undefined) {
    conditions.push("created_at >= @from");
    bindings.from = params.from;
  }
  if (params.until !== undefined) {
    conditions.push("created_at < @until");
    bindings.until = params.until;
  }
  if (params.q?.trim()) {
    conditions.push(
      "(target_id = @exactQ OR action LIKE @likeQ OR target_type LIKE @likeQ OR detail_json LIKE @likeQ)"
    );
    bindings.exactQ = params.q.trim();
    bindings.likeQ = `%${params.q.trim()}%`;
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  const total = (
    sqlite
      .prepare(`SELECT count(*) AS count FROM audit_logs ${whereSql}`)
      .get(bindings) as { count: number }
  ).count;

  const rows = sqlite
    .prepare(
      `SELECT id, actor_id AS actorId, action, target_type AS targetType, target_id AS targetId,
              detail_json AS detailJson, ip_address AS ipAddress, created_at AS createdAt
       FROM audit_logs
       ${whereSql}
       ORDER BY created_at DESC
       LIMIT @limit OFFSET @offset`
    )
    .all({
      ...bindings,
      limit: pageSize,
      offset: (page - 1) * pageSize,
    }) as Array<{
    id: string;
    actorId: string | null;
    action: string;
    targetType: string | null;
    targetId: string | null;
    detailJson: string | null;
    ipAddress: string | null;
    createdAt: number;
  }>;

  const actorMap = resolveActorInfo(rows.map((r) => r.actorId));
  return {
    items: rows.map((r) => {
      const actor = r.actorId ? actorMap.get(r.actorId) : undefined;
      return {
        id: r.id,
        actorId: r.actorId,
        actorUsername: actor?.username ?? null,
        actorDisplayName: actor?.displayName ?? null,
        action: r.action,
        targetType: r.targetType,
        targetId: r.targetId,
        detail: parseJsonSafe<Record<string, unknown> | null>(r.detailJson, null),
        ipAddress: r.ipAddress,
        createdAt: r.createdAt,
      };
    }),
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export async function withV1ApiLogging(
  request: Request,
  handler: () => Promise<NextResponse>
): Promise<NextResponse> {
  const startedAt = Date.now();
  const incomingId = request.headers.get("x-request-id")?.trim();
  const requestId = incomingId && incomingId.length <= 64 ? incomingId : generateId();
  const clientHeader = request.headers.get("x-refbox-client")?.trim() || null;
  const ctx: RequestLogContext = {
    requestId,
    callerName: clientHeader,
  };

  const url = new URL(request.url);
  const ipAddress = getClientIp(request);

  return requestContextStorage.run(ctx, async () => {
    let response: NextResponse;
    try {
      response = await handler();
    } catch (err) {
      const msg = redactSensitiveText(err instanceof Error ? err.message : String(err), 400);
      recordApiCallLog({
        requestId,
        actorId: ctx.actorId ?? null,
        patId: ctx.patId ?? null,
        callerName: ctx.callerName ?? clientHeader,
        method: request.method,
        path: url.pathname,
        statusCode: 500,
        durationMs: Date.now() - startedAt,
        relatedTaskId: ctx.relatedTaskId ?? null,
        relatedJobId: ctx.relatedJobId ?? null,
        errorCode: "INTERNAL_ERROR",
        errorSummary: msg,
        ipAddress,
      });
      throw err;
    }

    const statusCode = response.status;
    let errorCode: string | null = null;
    let errorSummary: string | null = null;
    let relatedTaskId = ctx.relatedTaskId ?? null;
    let relatedJobId = ctx.relatedJobId ?? null;

    const contentType = response.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      try {
        const cloned = response.clone();
        const body = (await cloned.json()) as Record<string, unknown>;
        if (!relatedJobId && body?.job && typeof body.job === "object") {
          const jid = (body.job as { id?: unknown }).id;
          if (typeof jid === "string") relatedJobId = jid;
        }
        if (!relatedTaskId && body?.task && typeof body.task === "object") {
          const tid = (body.task as { id?: unknown }).id;
          if (typeof tid === "string") relatedTaskId = tid;
        }
        if (statusCode >= 400) {
          if (typeof body?.code === "string") errorCode = body.code;
          if (typeof body?.error === "string") errorSummary = body.error;
          else if (typeof body?.message === "string") errorSummary = body.message;
        }
      } catch {
        // ignore non-parseable json response
      }
    }

    recordApiCallLog({
      requestId,
      actorId: ctx.actorId ?? null,
      patId: ctx.patId ?? null,
      callerName: ctx.callerName ?? clientHeader,
      method: request.method,
      path: url.pathname,
      statusCode,
      durationMs: Date.now() - startedAt,
      relatedTaskId,
      relatedJobId,
      errorCode,
      errorSummary,
      ipAddress,
    });

    const headers = new Headers(response.headers);
    headers.set("X-Request-Id", requestId);
    return new NextResponse(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  });
}
