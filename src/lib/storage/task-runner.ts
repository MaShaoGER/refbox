import { NextResponse } from "next/server";
import { acquireOperationSlot, jsonError, withOperationLimit } from "@/lib/http";
import {
  completeBackgroundTask,
  createBackgroundTask,
  failBackgroundTask,
  getBackgroundTask,
  updateBackgroundTaskProgress,
} from "@/lib/runtime-logs";
import { formatStorageError } from "@/lib/storage/path-utils";
import type { StorageProgressCallback } from "@/lib/storage/webdav-import";
import type { BackgroundTaskKind } from "@/types/api";

export async function executeTrackedStorageTask<T>(params: {
  kind: Extract<
    BackgroundTaskKind,
    "STORAGE_SYNC" | "STORAGE_BACKFILL" | "STORAGE_IMPORT" | "STORAGE_ORPHANS"
  >;
  actorId: string;
  targetType?: string;
  targetId?: string;
  asyncMode?: boolean;
  initialLog: string;
  errorCode: string;
  errorPrefix: string;
  runner: (onProgress: StorageProgressCallback) => Promise<{
    result: T;
    totalItems?: number;
    processedItems?: number;
    succeededItems?: number;
    failedItems?: number;
    summary: Record<string, unknown>;
    doneLog: string;
  }>;
  onSuccess?: (result: T) => void;
}): Promise<NextResponse> {
  const onProgressForTask = (taskId: string): StorageProgressCallback => (evt) => {
    updateBackgroundTaskProgress(taskId, {
      stage: evt.stage,
      ...(evt.total !== undefined ? { totalItems: evt.total } : {}),
      ...(evt.processed !== undefined ? { processedItems: evt.processed } : {}),
      ...(evt.succeeded !== undefined ? { succeededItems: evt.succeeded } : {}),
      ...(evt.failed !== undefined ? { failedItems: evt.failed } : {}),
      ...(evt.currentItem !== undefined ? { currentItem: evt.currentItem } : {}),
      ...(evt.log ? { log: { message: evt.log, stage: evt.stage } } : {}),
    });
  };

  if (params.asyncMode) {
    const release = acquireOperationSlot("import");
    const task = createBackgroundTask({
      kind: params.kind,
      stage: "QUEUED",
      actorId: params.actorId,
      targetType: params.targetType ?? "storage_source",
      targetId: params.targetId ?? null,
      initialLog: params.initialLog,
    });

    void (async () => {
      try {
        const outcome = await params.runner(onProgressForTask(task.id));
        params.onSuccess?.(outcome.result);
        completeBackgroundTask(task.id, {
          stage: "DONE",
          ...(outcome.totalItems !== undefined ? { totalItems: outcome.totalItems } : {}),
          ...(outcome.processedItems !== undefined ? { processedItems: outcome.processedItems } : {}),
          ...(outcome.succeededItems !== undefined ? { succeededItems: outcome.succeededItems } : {}),
          ...(outcome.failedItems !== undefined ? { failedItems: outcome.failedItems } : {}),
          summary: outcome.summary,
          log: outcome.doneLog,
        });
      } catch (err) {
        const msg =
          err instanceof Error && err.message === "NOT_FOUND"
            ? "存储源不存在"
            : `${params.errorPrefix}：${formatStorageError(err)}`;
        failBackgroundTask(task.id, {
          errorStage: getBackgroundTask(task.id)?.stage ?? "EXECUTION",
          errorMessage: msg,
        });
      } finally {
        release();
      }
    })();

    return NextResponse.json({ task: getBackgroundTask(task.id) ?? task }, { status: 202 });
  }

  return await withOperationLimit("import", async () => {
    const task = createBackgroundTask({
      kind: params.kind,
      stage: "RUNNING",
      actorId: params.actorId,
      targetType: params.targetType ?? "storage_source",
      targetId: params.targetId ?? null,
      initialLog: params.initialLog,
    });
    try {
      const outcome = await params.runner(onProgressForTask(task.id));
      params.onSuccess?.(outcome.result);
      completeBackgroundTask(task.id, {
        stage: "DONE",
        ...(outcome.totalItems !== undefined ? { totalItems: outcome.totalItems } : {}),
        ...(outcome.processedItems !== undefined ? { processedItems: outcome.processedItems } : {}),
        ...(outcome.succeededItems !== undefined ? { succeededItems: outcome.succeededItems } : {}),
        ...(outcome.failedItems !== undefined ? { failedItems: outcome.failedItems } : {}),
        summary: outcome.summary,
        log: outcome.doneLog,
      });
      return NextResponse.json(outcome.result);
    } catch (err) {
      if (err instanceof Error && err.message === "NOT_FOUND") {
        failBackgroundTask(task.id, {
          errorStage: getBackgroundTask(task.id)?.stage ?? "LOOKUP",
          errorMessage: "存储源不存在",
        });
        return jsonError("存储源不存在", 404, "NOT_FOUND");
      }
      const msg = `${params.errorPrefix}：${formatStorageError(err)}`;
      failBackgroundTask(task.id, {
        errorStage: getBackgroundTask(task.id)?.stage ?? "EXECUTION",
        errorMessage: msg,
      });
      return jsonError(msg, 400, params.errorCode);
    }
  });
}
