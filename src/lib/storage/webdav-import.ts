import { resolveCategory } from "@/lib/categories";
import path from "node:path";
import sharp, { type Metadata } from "sharp";
import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { mediaAssets, prompts } from "@/db/schema";
import { generateId, sha256Hex } from "@/lib/crypto";
import {
  hasAvailableAiProviderForUser,
  tryAutoCaptionBufferForImport,
} from "@/lib/ai/service";
import { setPromptTags } from "@/lib/prompts-service";
import type {
  PromptCategory,
  RemoteBrowseEntry,
  StorageBrowseResponse,
  Visibility,
  WebDavImportItemResult,
  WebDavImportResponse,
} from "@/types/api";
import {
  deriveTitleFromFilename,
  formatStorageError,
  getParentDirPath,
  isSupportedImageFilename,
  normalizeSafeDirPath,
  normalizeSafeRelativePath,
} from "./path-utils";
import {
  buildAndCacheThumbnail,
  createDriverForSource,
  getStorageSourceRow,
  MAX_IMAGE_PIXELS,
  toStorageSourceDTO,
} from "./service";
import type { DriverListEntry, StorageDriver } from "./types";

const MAX_IMPORT_FILE_BYTES = 20 * 1024 * 1024; // 20 MB per imported image
const MAX_RECURSIVE_DEPTH = 6;
const DEFAULT_MAX_FILES = 100;
const HARD_MAX_FILES = 200;

const FORMAT_TO_MIME: Record<string, string> = {
  png: "image/png",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
};

export async function browseStorageDirectory(
  sourceId: string,
  rawDirPath: string | null | undefined
): Promise<StorageBrowseResponse> {
  const sourceRow = getStorageSourceRow(sourceId);
  if (!sourceRow) {
    throw new Error("NOT_FOUND");
  }
  const currentPath = normalizeSafeDirPath(rawDirPath);
  if (!currentPath) {
    throw new Error("非法的目录路径");
  }

  const driver = await createDriverForSource(sourceRow);
  const rawEntries = await driver.listDirectory(currentPath);

  const filePaths = rawEntries
    .filter((e) => e.kind === "file")
    .map((e) => e.path);

  const importedMap = new Map<string, string | null>();
  if (filePaths.length > 0) {
    const db = getDb();
    const existingAssets = db
      .select({
        id: mediaAssets.id,
        remotePath: mediaAssets.remotePath,
      })
      .from(mediaAssets)
      .where(
        and(
          eq(mediaAssets.storageSourceId, sourceId),
          inArray(mediaAssets.remotePath, filePaths)
        )
      )
      .all();

    if (existingAssets.length > 0) {
      const assetIds = existingAssets.map((a) => a.id);
      const linkedPrompts = db
        .select({
          id: prompts.id,
          coverMediaId: prompts.coverMediaId,
        })
        .from(prompts)
        .where(inArray(prompts.coverMediaId, assetIds))
        .all();
      const promptByMedia = new Map<string, string>();
      for (const p of linkedPrompts) {
        if (p.coverMediaId && !promptByMedia.has(p.coverMediaId)) {
          promptByMedia.set(p.coverMediaId, p.id);
        }
      }
      for (const a of existingAssets) {
        importedMap.set(a.remotePath, promptByMedia.get(a.id) ?? null);
      }
    }
  }

  const entries: RemoteBrowseEntry[] = rawEntries.map((e) => ({
    name: e.name,
    path: e.path,
    kind: e.kind,
    sizeBytes: e.sizeBytes,
    mimeType: e.mimeType,
    lastModified: e.lastModified,
    isImage: e.kind === "file" && isSupportedImageFilename(e.name),
    alreadyImported: e.kind === "file" && importedMap.has(e.path),
    importedPromptId:
      e.kind === "file" ? (importedMap.get(e.path) ?? null) : null,
  }));

  return {
    source: toStorageSourceDTO(sourceRow),
    currentPath,
    parentPath: getParentDirPath(currentPath),
    entries,
  };
}

interface ScannedFile {
  remotePath: string;
  fileName: string;
  sizeBytes: number;
}

async function collectFilesFromDirectory(
  driver: StorageDriver,
  dirPath: string,
  recursive: boolean,
  maxFiles: number,
  depth: number,
  collected: Map<string, ScannedFile>
): Promise<void> {
  if (collected.size >= maxFiles || depth > MAX_RECURSIVE_DEPTH) return;

  const entries: DriverListEntry[] = await driver.listDirectory(dirPath);
  for (const entry of entries) {
    if (collected.size >= maxFiles) break;
    if (entry.kind === "file") {
      if (!isSupportedImageFilename(entry.name)) continue;
      const norm = normalizeSafeRelativePath(entry.path);
      if (!norm || collected.has(norm)) continue;
      collected.set(norm, {
        remotePath: norm,
        fileName: entry.name,
        sizeBytes: entry.sizeBytes,
      });
    } else if (entry.kind === "directory" && recursive && depth < MAX_RECURSIVE_DEPTH) {
      await collectFilesFromDirectory(
        driver,
        entry.path,
        recursive,
        maxFiles,
        depth + 1,
        collected
      );
    }
  }
}

export async function importFromStorageSource(params: {
  sourceId: string;
  paths: string[];
  recursive: boolean;
  category: PromptCategory;
  visibility: Visibility;
  tags: string[];
  skipExisting: boolean;
  generateThumbs: boolean;
  autoTagWithAi: boolean;
  maxFiles?: number;
  actorUserId: string;
}): Promise<WebDavImportResponse> {
  const sourceRow = getStorageSourceRow(params.sourceId);
  if (!sourceRow) {
    throw new Error("NOT_FOUND");
  }
  if (!sourceRow.isEnabled) {
    throw new Error("该存储源已被停用，请先启用后再执行导入");
  }

  const maxFiles = Math.min(
    HARD_MAX_FILES,
    Math.max(1, params.maxFiles ?? DEFAULT_MAX_FILES)
  );
  const driver = await createDriverForSource(sourceRow);

  // 1. Resolve all selected file and directory paths into a deduplicated file list
  const collected = new Map<string, ScannedFile>();
  const failed: WebDavImportItemResult[] = [];

  for (const rawPath of params.paths) {
    if (collected.size >= maxFiles) break;
    const trimmed = rawPath.trim();
    if (!trimmed) continue;

    // Directory selection conventions: leading "/" or explicit trailing "/" or stat says not file
    const looksLikeDir = trimmed === "/" || trimmed.startsWith("/") || trimmed.endsWith("/");
    if (looksLikeDir) {
      const normDir = normalizeSafeDirPath(trimmed);
      if (!normDir) {
        failed.push({
          remotePath: trimmed,
          fileName: path.posix.basename(trimmed) || trimmed,
          reason: "非法的目录路径",
        });
        continue;
      }
      try {
        await collectFilesFromDirectory(
          driver,
          normDir,
          params.recursive,
          maxFiles,
          0,
          collected
        );
      } catch (err) {
        // Might have been a file passed with a leading slash; try treating as file
        const asRel = normalizeSafeRelativePath(trimmed);
        if (asRel && isSupportedImageFilename(asRel)) {
          collected.set(asRel, {
            remotePath: asRel,
            fileName: path.posix.basename(asRel),
            sizeBytes: 0,
          });
        } else {
          failed.push({
            remotePath: trimmed,
            fileName: path.posix.basename(trimmed) || trimmed,
            reason: `扫描目录失败: ${formatStorageError(err)}`,
          });
        }
      }
    } else {
      const normFile = normalizeSafeRelativePath(trimmed);
      if (!normFile) {
        failed.push({
          remotePath: trimmed,
          fileName: trimmed,
          reason: "非法的文件路径",
        });
        continue;
      }
      if (!isSupportedImageFilename(normFile)) {
        failed.push({
          remotePath: normFile,
          fileName: path.posix.basename(normFile),
          reason: "仅支持 PNG、JPEG、WebP、GIF 图片文件",
        });
        continue;
      }
      if (!collected.has(normFile)) {
        collected.set(normFile, {
          remotePath: normFile,
          fileName: path.posix.basename(normFile),
          sizeBytes: 0,
        });
      }
    }
  }

  const candidateFiles = Array.from(collected.values());
  const imported: WebDavImportItemResult[] = [];
  const skipped: WebDavImportItemResult[] = [];

  if (candidateFiles.length === 0) {
    return {
      sourceId: params.sourceId,
      scannedCount: 0,
      importedCount: 0,
      skippedCount: 0,
      failedCount: failed.length,
      aiTagDeferred: params.autoTagWithAi,
      imported,
      skipped,
      failed,
    };
  }

  const db = getDb();
  const canRunAiTag =
    params.autoTagWithAi && hasAvailableAiProviderForUser(params.actorUserId);
  const aiTagDeferred = params.autoTagWithAi && !canRunAiTag;

  // Pre-query existing remote paths in this storage source
  const existingRows = db
    .select({
      remotePath: mediaAssets.remotePath,
    })
    .from(mediaAssets)
    .where(
      and(
        eq(mediaAssets.storageSourceId, params.sourceId),
        inArray(
          mediaAssets.remotePath,
          candidateFiles.map((f) => f.remotePath)
        )
      )
    )
    .all();
  const existingPathSet = new Set(existingRows.map((r) => r.remotePath));

  for (const file of candidateFiles) {
    if (params.skipExisting && existingPathSet.has(file.remotePath)) {
      skipped.push({
        remotePath: file.remotePath,
        fileName: file.fileName,
        reason: "该路径已导入过，已自动跳过",
      });
      continue;
    }

    if (file.sizeBytes > MAX_IMPORT_FILE_BYTES) {
      failed.push({
        remotePath: file.remotePath,
        fileName: file.fileName,
        reason: "文件体积超过 20 MB 上限",
      });
      continue;
    }

    try {
      const { data } = await driver.getObject(file.remotePath);
      if (data.length === 0) {
        failed.push({
          remotePath: file.remotePath,
          fileName: file.fileName,
          reason: "文件内容为空",
        });
        continue;
      }
      if (data.length > MAX_IMPORT_FILE_BYTES) {
        failed.push({
          remotePath: file.remotePath,
          fileName: file.fileName,
          reason: "文件体积超过 20 MB 上限",
        });
        continue;
      }

      let meta: Metadata;
      try {
        meta = await sharp(data, { limitInputPixels: MAX_IMAGE_PIXELS }).metadata();
        if ((meta.width ?? 0) * (meta.height ?? 0) > MAX_IMAGE_PIXELS) {
          throw new Error("图片超过像素限制");
        }
      } catch {
        failed.push({
          remotePath: file.remotePath,
          fileName: file.fileName,
          reason: "图片损坏、格式不支持或超过 2500 万像素",
        });
        continue;
      }

      const detectedMime = meta.format ? FORMAT_TO_MIME[meta.format] : null;
      if (!detectedMime) {
        failed.push({
          remotePath: file.remotePath,
          fileName: file.fileName,
          reason: `不支持的图片格式: ${meta.format ?? "unknown"}`,
        });
        continue;
      }

      const now = Date.now();
      const mediaId = generateId();
      const promptId = generateId();
      let title = deriveTitleFromFilename(file.remotePath);
      let promptZh = "";
      let promptEn = "";
      let negativePrompt = "";
      let aiTags: string[] = [];
      let aiTagged = false;

      if (canRunAiTag) {
        const caption = await tryAutoCaptionBufferForImport({
          actorUserId: params.actorUserId,
          imageBuffer: data,
          mimeType: detectedMime,
        });
        if (caption) {
          if (caption.title) title = caption.title;
          promptZh = caption.promptZh;
          promptEn = caption.promptEn;
          negativePrompt = caption.negativePrompt ?? "";
          aiTags = caption.tags ?? [];
          aiTagged = true;
        }
      }

      const width = meta.width ?? null;
      const height = meta.height ?? null;
      const aspectRatio =
        width && height ? formatAspectRatio(width, height) : null;

      const assetRow = {
        id: mediaId,
        storageSourceId: params.sourceId,
        remotePath: file.remotePath,
        thumbPath: null as string | null,
        mimeType: detectedMime,
        sizeBytes: data.length,
        width,
        height,
        sha256: sha256Hex(data),
        visibility: params.visibility,
        ownerId: params.actorUserId,
        createdAt: now,
      };

      db.insert(mediaAssets).values(assetRow).run();

      if (params.generateThumbs) {
        try {
          await buildAndCacheThumbnail(assetRow, data);
        } catch {
          // Thumbnail generation can be retried on demand via /api/media/[id]?variant=thumb
        }
      }

      const sourceMeta = JSON.stringify({
        storageSourceId: params.sourceId,
        storageSourceName: sourceRow.name,
        storageSourceType: sourceRow.type,
        remotePath: file.remotePath,
        fileName: file.fileName,
        importedAt: now,
        aiTagPending: params.autoTagWithAi && !aiTagged,
        aiTagged,
      });

      db.insert(prompts)
        .values({
          id: promptId,
          title,
          category: resolveCategory(params.category),
          visibility: params.visibility,
          promptZh,
          promptEn,
          negativePrompt,
          notes: `从「${sourceRow.name}」导入：${file.remotePath}`,
          modelHint: null,
          aspectRatio,
          coverMediaId: mediaId,
          extraMediaIds: "[]",
          sourceType: "WEBDAV_IMPORT",
          sourceMeta,
          authorId: params.actorUserId,
          isFeatured: false,
          copyCount: 0,
          createdAt: now,
          updatedAt: now,
        })
        .run();

      const mergedTags = Array.from(new Set([...params.tags, ...aiTags]));
      if (mergedTags.length > 0) {
        setPromptTags(promptId, mergedTags);
      }

      existingPathSet.add(file.remotePath);
      imported.push({
        remotePath: file.remotePath,
        fileName: file.fileName,
        promptId,
        mediaId,
        title,
      });
    } catch (err) {
      failed.push({
        remotePath: file.remotePath,
        fileName: file.fileName,
        reason: formatStorageError(err),
      });
    }
  }

  return {
    sourceId: params.sourceId,
    scannedCount: candidateFiles.length,
    importedCount: imported.length,
    skippedCount: skipped.length,
    failedCount: failed.length,
    aiTagDeferred,
    imported,
    skipped,
    failed,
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
