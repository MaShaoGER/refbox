import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { mediaAssets, prompts, storageSources, users } from "@/db/schema";
import { sha256Hex } from "@/lib/crypto";
import {
  createDriverForSource,
  getStorageSourceRow,
  parseStorageSyncConfig,
  toStorageSourceDTO,
} from "@/lib/storage/service";
import {
  buildPromptSidecarPayload,
  getSidecarPath,
  isRemoteSyncSourceType,
  readPromptSidecar,
} from "@/lib/storage/sidecar";
import {
  collectRemoteImagesForSource,
  importFromStorageSource,
  type StorageProgressCallback,
} from "@/lib/storage/webdav-import";
import { formatStorageError } from "@/lib/storage/path-utils";
import type {
  SidecarBackfillItemResult,
  SidecarBackfillResponse,
  StorageSyncRequest,
  StorageSyncResponse,
} from "@/types/api";

const MAX_BACKFILL_FILE_BYTES = 20 * 1024 * 1024;
const DEFAULT_BACKFILL_MAX_FILES = 200;
const HARD_BACKFILL_MAX_FILES = 500;
const AUTO_SYNC_TICK_MS = 5 * 60 * 1000;

declare global {
  var __refboxAutoSyncTimer: ReturnType<typeof setInterval> | undefined;
}

const inFlightSyncs = new Set<string>();

interface MatchedPromptRef {
  promptId: string;
  title: string;
  updatedAt: number;
  sha256: string | null;
  mimeType: string;
}

export async function backfillStorageSidecars(params: {
  sourceId: string;
  paths?: string[];
  recursive?: boolean;
  matchBySha256?: boolean;
  crossSource?: boolean;
  overwriteExisting?: boolean;
  maxFiles?: number;
  mode: "preview" | "execute";
  onProgress?: StorageProgressCallback;
}): Promise<SidecarBackfillResponse> {
  const sourceRow = getStorageSourceRow(params.sourceId);
  if (!sourceRow) {
    throw new Error("NOT_FOUND");
  }
  if (!sourceRow.isEnabled) {
    throw new Error("该存储源已被停用，请先启用后再操作");
  }
  if (!isRemoteSyncSourceType(sourceRow.type)) {
    throw new Error("仅支持对 S3 或 WebDAV 存储源执行伴生元数据补写");
  }

  const paths =
    params.paths && params.paths.length > 0 ? params.paths : ["/"];
  const recursive = params.recursive !== false;
  const matchBySha256 = params.matchBySha256 !== false;
  const crossSource = Boolean(params.crossSource);
  const overwriteExisting = Boolean(params.overwriteExisting);
  const maxFiles = Math.min(
    HARD_BACKFILL_MAX_FILES,
    Math.max(1, params.maxFiles ?? DEFAULT_BACKFILL_MAX_FILES)
  );

  const driver = await createDriverForSource(sourceRow);
  params.onProgress?.({
    stage: "SCANNING",
    log: `开始扫描「${sourceRow.name}」用于伴生元数据${params.mode === "preview" ? "预览" : "补写"}…`,
  });
  const { files, sidecarPaths, failed } = await collectRemoteImagesForSource({
    driver,
    paths,
    recursive,
    maxFiles,
  });
  params.onProgress?.({
    stage: "MATCHING",
    total: files.length,
    processed: 0,
    succeeded: 0,
    failed: failed.length,
    log: `共扫描到 ${files.length} 个远端图片文件，开始匹配数据库记录…`,
  });

  const db = getDb();
  const linkedRows = db
    .select({
      promptId: prompts.id,
      title: prompts.title,
      updatedAt: prompts.updatedAt,
      storageSourceId: mediaAssets.storageSourceId,
      remotePath: mediaAssets.remotePath,
      sha256: mediaAssets.sha256,
      mimeType: mediaAssets.mimeType,
    })
    .from(prompts)
    .innerJoin(mediaAssets, eq(prompts.coverMediaId, mediaAssets.id))
    .all();

  const bySameSourcePath = new Map<string, MatchedPromptRef>();
  const bySameSourceSha = new Map<string, MatchedPromptRef>();
  const byAnySourceSha = new Map<string, MatchedPromptRef>();

  for (const row of linkedRows) {
    const ref: MatchedPromptRef = {
      promptId: row.promptId,
      title: row.title,
      updatedAt: row.updatedAt,
      sha256: row.sha256 ?? null,
      mimeType: row.mimeType,
    };
    if (row.storageSourceId === params.sourceId) {
      if (!bySameSourcePath.has(row.remotePath)) {
        bySameSourcePath.set(row.remotePath, ref);
      }
      if (row.sha256 && !bySameSourceSha.has(row.sha256)) {
        bySameSourceSha.set(row.sha256, ref);
      }
    }
    if (row.sha256 && !byAnySourceSha.has(row.sha256)) {
      byAnySourceSha.set(row.sha256, ref);
    }
  }

  const items: SidecarBackfillItemResult[] = failed.map((f) => ({
    remotePath: f.remotePath,
    fileName: f.fileName,
    status: "FAILED",
    reason: f.reason,
  }));

  let matchedNeedWriteCount = 0;
  let upToDateCount = 0;
  let unmatchedCount = 0;
  let writtenCount = 0;
  let failedCount = failed.length;

  let processedIdx = 0;
  for (const file of files) {
    processedIdx += 1;
    params.onProgress?.({
      stage: params.mode === "preview" ? "MATCHING" : "WRITING",
      total: files.length,
      processed: processedIdx - 1,
      succeeded: writtenCount + upToDateCount,
      failed: failedCount,
      currentItem: file.fileName,
    });
    let matched: MatchedPromptRef | undefined = bySameSourcePath.get(file.remotePath);
    let matchedBy: "PATH" | "SHA256" | undefined = matched ? "PATH" : undefined;
    let computedSha: string | null = matched?.sha256 ?? null;

    if (!matched && matchBySha256) {
      if (file.sizeBytes > MAX_BACKFILL_FILE_BYTES) {
        items.push({
          remotePath: file.remotePath,
          fileName: file.fileName,
          status: "FAILED",
          reason: "文件体积超过 20 MB，跳过 SHA-256 校验",
        });
        failedCount += 1;
        continue;
      }

      try {
        const { data } = await driver.getObject(file.remotePath);
        if (data.length > MAX_BACKFILL_FILE_BYTES) {
          items.push({
            remotePath: file.remotePath,
            fileName: file.fileName,
            status: "FAILED",
            reason: "文件体积超过 20 MB，跳过 SHA-256 校验",
          });
          failedCount += 1;
          continue;
        }
        computedSha = sha256Hex(data);
        matched =
          bySameSourceSha.get(computedSha) ??
          (crossSource ? byAnySourceSha.get(computedSha) : undefined);
        if (matched) {
          matchedBy = "SHA256";
        }
      } catch (err) {
        items.push({
          remotePath: file.remotePath,
          fileName: file.fileName,
          status: "FAILED",
          reason: `读取远端文件失败: ${formatStorageError(err)}`,
        });
        failedCount += 1;
        continue;
      }
    }

    if (!matched) {
      unmatchedCount += 1;
      items.push({
        remotePath: file.remotePath,
        fileName: file.fileName,
        status: "UNMATCHED",
        reason: "当前提示词库中未找到匹配卡片",
      });
      continue;
    }

    const sidecarPath = getSidecarPath(file.remotePath);
    const hasSidecarFile = !file.fromDirectoryScan || sidecarPaths.has(sidecarPath);
    const existingSidecar = hasSidecarFile
      ? await readPromptSidecar(driver, file.remotePath)
      : null;

    if (
      existingSidecar &&
      existingSidecar.updatedAt >= matched.updatedAt &&
      !overwriteExisting
    ) {
      upToDateCount += 1;
      items.push({
        remotePath: file.remotePath,
        fileName: file.fileName,
        status: "UP_TO_DATE",
        matchedBy,
        promptId: matched.promptId,
        promptTitle: matched.title,
        reason: "远端 .refbox.json 已是最新",
      });
      continue;
    }

    if (params.mode === "preview") {
      matchedNeedWriteCount += 1;
      items.push({
        remotePath: file.remotePath,
        fileName: file.fileName,
        status: existingSidecar ? "OUTDATED_SIDECAR" : "NEED_BACKFILL",
        matchedBy,
        promptId: matched.promptId,
        promptTitle: matched.title,
        reason: existingSidecar ? "远端伴生文件较旧，需更新" : "缺少 .refbox.json，可补写",
      });
      continue;
    }

    try {
      const payload = buildPromptSidecarPayload(matched.promptId, {
        remotePath: file.remotePath,
        sha256: computedSha ?? matched.sha256,
        mimeType: matched.mimeType,
      });
      if (!payload) {
        failedCount += 1;
        items.push({
          remotePath: file.remotePath,
          fileName: file.fileName,
          status: "FAILED",
          matchedBy,
          promptId: matched.promptId,
          promptTitle: matched.title,
          reason: "无法构建伴生元数据载荷",
        });
        continue;
      }

      await driver.putObject(
        sidecarPath,
        Buffer.from(JSON.stringify(payload, null, 2), "utf8"),
        "application/json"
      );
      writtenCount += 1;
      matchedNeedWriteCount += 1;
      items.push({
        remotePath: file.remotePath,
        fileName: file.fileName,
        status: "WRITTEN",
        matchedBy,
        promptId: matched.promptId,
        promptTitle: matched.title,
        reason: existingSidecar ? "已更新 .refbox.json" : "已补写 .refbox.json",
      });
    } catch (err) {
      failedCount += 1;
      items.push({
        remotePath: file.remotePath,
        fileName: file.fileName,
        status: "FAILED",
        matchedBy,
        promptId: matched.promptId,
        promptTitle: matched.title,
        reason: `写入失败: ${formatStorageError(err)}`,
      });
    }
  }

  params.onProgress?.({
    stage: "FINALIZING",
    total: files.length,
    processed: files.length,
    succeeded: writtenCount + upToDateCount,
    failed: failedCount,
    currentItem: null,
    log: `补写扫描完成：写入 ${writtenCount} · 最新 ${upToDateCount} · 未匹配 ${unmatchedCount} · 失败 ${failedCount}`,
  });

  return {
    sourceId: params.sourceId,
    mode: params.mode,
    scannedCount: files.length,
    matchedNeedWriteCount,
    upToDateCount,
    unmatchedCount,
    writtenCount,
    failedCount,
    items,
  };
}

export async function syncStorageSourceSidecars(
  sourceId: string,
  actorUserId: string,
  overrideOptions?: StorageSyncRequest,
  onProgress?: StorageProgressCallback
): Promise<StorageSyncResponse> {
  if (inFlightSyncs.has(sourceId)) {
    throw new Error("该存储源正在执行同步，请稍后再试");
  }
  const sourceRow = getStorageSourceRow(sourceId);
  if (!sourceRow) {
    throw new Error("NOT_FOUND");
  }
  if (!sourceRow.isEnabled) {
    throw new Error("该存储源已被停用，请先启用后再同步");
  }
  if (!isRemoteSyncSourceType(sourceRow.type)) {
    throw new Error("仅支持对 S3 或 WebDAV 存储源执行自动同步");
  }

  inFlightSyncs.add(sourceId);
  const db = getDb();
  const cfg = parseStorageSyncConfig(sourceRow.syncConfigJson);

  try {
    const result = await importFromStorageSource({
      sourceId,
      paths:
        overrideOptions?.paths && overrideOptions.paths.length > 0
          ? overrideOptions.paths
          : cfg.syncPaths,
      recursive: overrideOptions?.recursive ?? cfg.recursive,
      category: "FULL",
      visibility: "PRIVATE",
      tags: [],
      skipExisting: true,
      generateThumbs: overrideOptions?.generateThumbs ?? true,
      autoTagWithAi: false,
      restoreSidecar: true,
      onlyWithSidecar: overrideOptions?.onlyWithSidecar ?? cfg.onlyTaggedSidecars,
      excludeUnsavedGenerated: true,
      maxFiles: overrideOptions?.maxFiles ?? 200,
      actorUserId,
      onProgress,
    });

    const now = Date.now();
    const updatedCount = result.updatedCount ?? 0;
    const summary = `扫描 ${result.scannedCount} · 新增 ${result.importedCount} · 更新 ${updatedCount} · 跳过 ${result.skippedCount}${result.failedCount > 0 ? ` · 失败 ${result.failedCount}` : ""}`;

    db.update(storageSources)
      .set({
        lastSyncedAt: now,
        lastSyncStatus: result.failedCount > 0 && result.importedCount === 0 && updatedCount === 0 ? "ERROR" : "OK",
        lastSyncSummary: summary.slice(0, 500),
        updatedAt: now,
      })
      .where(eq(storageSources.id, sourceId))
      .run();

    const updatedRow = getStorageSourceRow(sourceId)!;
    return {
      source: toStorageSourceDTO(updatedRow),
      result,
    };
  } catch (err) {
    const now = Date.now();
    db.update(storageSources)
      .set({
        lastSyncedAt: now,
        lastSyncStatus: "ERROR",
        lastSyncSummary: formatStorageError(err).slice(0, 500),
        updatedAt: now,
      })
      .where(eq(storageSources.id, sourceId))
      .run();
    throw err;
  } finally {
    inFlightSyncs.delete(sourceId);
  }
}

async function runDueAutoSyncs(): Promise<void> {
  if (process.env.REFBOX_DISABLE_AUTO_SYNC === "1") return;
  const db = getDb();
  const adminUser = db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.role, "ADMIN"), eq(users.status, "ACTIVE")))
    .limit(1)
    .get();
  if (!adminUser) return;

  const sources = db
    .select()
    .from(storageSources)
    .where(eq(storageSources.isEnabled, true))
    .all();

  const now = Date.now();
  for (const source of sources) {
    if (!isRemoteSyncSourceType(source.type)) continue;
    const cfg = parseStorageSyncConfig(source.syncConfigJson);
    if (!cfg.autoSyncEnabled) continue;
    const intervalMs = Math.max(5, cfg.intervalMinutes) * 60 * 1000;
    if (source.lastSyncedAt && now - source.lastSyncedAt < intervalMs) {
      continue;
    }
    try {
      await syncStorageSourceSidecars(source.id, adminUser.id);
    } catch (err) {
      console.warn("[RefBox AutoSync Warning]", {
        sourceId: source.id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
}

export function ensureStorageAutoSyncScheduler(): void {
  if (process.env.REFBOX_DISABLE_AUTO_SYNC === "1") return;
  if (globalThis.__refboxAutoSyncTimer) return;
  const timer = setInterval(() => {
    void runDueAutoSyncs().catch(() => {});
  }, AUTO_SYNC_TICK_MS);
  timer.unref?.();
  globalThis.__refboxAutoSyncTimer = timer;
}
