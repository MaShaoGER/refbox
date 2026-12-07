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
import {
  getSidecarPath,
  readPromptSidecar,
  type RefBoxSidecarV1,
} from "@/lib/storage/sidecar";
import { applySidecarTagDetails } from "@/lib/tags-service";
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
  isGeneratedMediaPath,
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

export interface ScannedRemoteFile {
  remotePath: string;
  fileName: string;
  sizeBytes: number;
  fromDirectoryScan: boolean;
}

const SIDECAR_SUFFIX = ".refbox.json";

async function collectFilesFromDirectory(
  driver: StorageDriver,
  dirPath: string,
  recursive: boolean,
  maxFiles: number,
  depth: number,
  collected: Map<string, ScannedRemoteFile>,
  sidecarPaths: Set<string>,
  excludeUnsavedGenerated = false
): Promise<void> {
  if (collected.size >= maxFiles || depth > MAX_RECURSIVE_DEPTH) return;

  const entries: DriverListEntry[] = await driver.listDirectory(dirPath);
  for (const entry of entries) {
    if (entry.kind === "file") {
      const norm = normalizeSafeRelativePath(entry.path);
      if (norm && norm.toLowerCase().endsWith(SIDECAR_SUFFIX)) {
        sidecarPaths.add(norm);
      }
    }
  }

  for (const entry of entries) {
    if (entry.kind === "file") {
      const norm = normalizeSafeRelativePath(entry.path);
      if (!norm) continue;
      if (norm.toLowerCase().endsWith(SIDECAR_SUFFIX)) {
        continue;
      }
      if (collected.size >= maxFiles) continue;
      if (!isSupportedImageFilename(entry.name)) continue;
      if (
        excludeUnsavedGenerated &&
        isGeneratedMediaPath(norm) &&
        !sidecarPaths.has(getSidecarPath(norm))
      ) {
        continue;
      }
      if (collected.has(norm)) continue;
      collected.set(norm, {
        remotePath: norm,
        fileName: entry.name,
        sizeBytes: entry.sizeBytes,
        fromDirectoryScan: true,
      });
    } else if (entry.kind === "directory" && recursive && depth < MAX_RECURSIVE_DEPTH) {
      await collectFilesFromDirectory(
        driver,
        entry.path,
        recursive,
        maxFiles,
        depth + 1,
        collected,
        sidecarPaths,
        excludeUnsavedGenerated
      );
    }
  }
}

export async function collectRemoteImagesForSource(params: {
  driver: StorageDriver;
  paths: string[];
  recursive: boolean;
  maxFiles: number;
  excludeUnsavedGenerated?: boolean;
}): Promise<{
  files: ScannedRemoteFile[];
  sidecarPaths: Set<string>;
  failed: WebDavImportItemResult[];
}> {
  const collected = new Map<string, ScannedRemoteFile>();
  const sidecarPaths = new Set<string>();
  const failed: WebDavImportItemResult[] = [];
  const excludeUnsavedGenerated = Boolean(params.excludeUnsavedGenerated);

  for (const rawPath of params.paths) {
    if (collected.size >= params.maxFiles) break;
    const trimmed = rawPath.trim();
    if (!trimmed) continue;

    const looksLikeDir =
      trimmed === "/" || trimmed.startsWith("/") || trimmed.endsWith("/");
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
          params.driver,
          normDir,
          params.recursive,
          params.maxFiles,
          0,
          collected,
          sidecarPaths,
          excludeUnsavedGenerated
        );
      } catch (err) {
        const asRel = normalizeSafeRelativePath(trimmed);
        if (asRel && isSupportedImageFilename(asRel)) {
          collected.set(asRel, {
            remotePath: asRel,
            fileName: path.posix.basename(asRel),
            sizeBytes: 0,
            fromDirectoryScan: false,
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
          fromDirectoryScan: false,
        });
      }
    }
  }

  return {
    files: Array.from(collected.values()),
    sidecarPaths,
    failed,
  };
}

function findLinkedPromptByMedia(
  sourceId: string,
  remotePath: string,
  sha256?: string
): { prompt: typeof prompts.$inferSelect; media: typeof mediaAssets.$inferSelect } | null {
  const db = getDb();
  const byPath = db
    .select()
    .from(mediaAssets)
    .where(
      and(
        eq(mediaAssets.storageSourceId, sourceId),
        eq(mediaAssets.remotePath, remotePath)
      )
    )
    .get();
  if (byPath) {
    const p = db
      .select()
      .from(prompts)
      .where(eq(prompts.coverMediaId, byPath.id))
      .get();
    if (p) return { prompt: p, media: byPath };
  }

  if (sha256) {
    const bySha = db
      .select({
        prompt: prompts,
        media: mediaAssets,
      })
      .from(mediaAssets)
      .innerJoin(prompts, eq(prompts.coverMediaId, mediaAssets.id))
      .where(eq(mediaAssets.sha256, sha256))
      .limit(1)
      .get();
    if (bySha) return bySha;
  }

  return null;
}

function resolveExtraMediaIdsFromSidecar(
  sourceId: string,
  sidecar: RefBoxSidecarV1,
  coverMediaId: string
): string[] {
  if (!sidecar.extraMedia || sidecar.extraMedia.length === 0) return [];
  const db = getDb();
  const paths = sidecar.extraMedia.map((e) => e.remotePath).filter(Boolean);
  if (paths.length === 0) return [];
  const rows = db
    .select({ id: mediaAssets.id })
    .from(mediaAssets)
    .where(
      and(
        eq(mediaAssets.storageSourceId, sourceId),
        inArray(mediaAssets.remotePath, paths)
      )
    )
    .all();
  return rows.map((r) => r.id).filter((id) => id !== coverMediaId);
}

export interface StorageProgressEvent {
  stage: string;
  total?: number;
  processed?: number;
  succeeded?: number;
  failed?: number;
  currentItem?: string | null;
  log?: string;
}

export type StorageProgressCallback = (event: StorageProgressEvent) => void;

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
  restoreSidecar?: boolean;
  onlyWithSidecar?: boolean;
  excludeUnsavedGenerated?: boolean;
  maxFiles?: number;
  actorUserId: string;
  onProgress?: StorageProgressCallback;
}): Promise<WebDavImportResponse> {
  const sourceRow = getStorageSourceRow(params.sourceId);
  if (!sourceRow) {
    throw new Error("NOT_FOUND");
  }
  if (!sourceRow.isEnabled) {
    throw new Error("该存储源已被停用，请先启用后再执行导入");
  }

  const onlyWithSidecar = Boolean(params.onlyWithSidecar);
  const restoreSidecar = onlyWithSidecar ? true : params.restoreSidecar !== false;
  const explicitGeneratedTarget = params.paths.some((p) => isGeneratedMediaPath(p));
  const excludeUnsavedGenerated =
    params.excludeUnsavedGenerated ?? !explicitGeneratedTarget;
  const maxFiles = Math.min(
    HARD_MAX_FILES,
    Math.max(1, params.maxFiles ?? DEFAULT_MAX_FILES)
  );
  const driver = await createDriverForSource(sourceRow);
  params.onProgress?.({
    stage: "SCANNING",
    log: `开始扫描存储源「${sourceRow.name}」目录…`,
  });

  // 1. Resolve all selected file and directory paths into a deduplicated file list
  const {
    files: candidateFiles,
    sidecarPaths,
    failed,
  } = await collectRemoteImagesForSource({
    driver,
    paths: params.paths,
    recursive: params.recursive,
    maxFiles,
    excludeUnsavedGenerated,
  });
  const imported: WebDavImportItemResult[] = [];
  const updated: WebDavImportItemResult[] = [];
  const skipped: WebDavImportItemResult[] = [];
  let restoredCount = 0;

  params.onProgress?.({
    stage: "PROCESSING",
    total: candidateFiles.length,
    processed: 0,
    succeeded: 0,
    failed: failed.length,
    log: `扫描完成，共发现 ${candidateFiles.length} 个候选图片文件`,
  });

  if (candidateFiles.length === 0) {
    return {
      sourceId: params.sourceId,
      scannedCount: 0,
      importedCount: 0,
      updatedCount: 0,
      restoredCount: 0,
      skippedCount: 0,
      failedCount: failed.length,
      aiTagDeferred: params.autoTagWithAi,
      imported,
      updated,
      skipped,
      failed,
    };
  }

  const db = getDb();
  const canRunAiTag =
    params.autoTagWithAi && hasAvailableAiProviderForUser(params.actorUserId);
  const aiTagDeferred = params.autoTagWithAi && !canRunAiTag;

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

  let processedIndex = 0;
  for (const file of candidateFiles) {
    processedIndex += 1;
    params.onProgress?.({
      stage: "PROCESSING",
      total: candidateFiles.length,
      processed: processedIndex - 1,
      succeeded: imported.length + updated.length,
      failed: failed.length,
      currentItem: file.fileName,
    });
    const expectedSidecarPath = getSidecarPath(file.remotePath);
    if (
      onlyWithSidecar &&
      file.fromDirectoryScan &&
      !sidecarPaths.has(expectedSidecarPath)
    ) {
      skipped.push({
        remotePath: file.remotePath,
        fileName: file.fileName,
        reason: "无 .refbox.json 伴生元数据，已跳过",
      });
      continue;
    }

    const isUnsavedGeneratedCheck =
      excludeUnsavedGenerated && isGeneratedMediaPath(file.remotePath);
    const sidecar =
      restoreSidecar || isUnsavedGeneratedCheck
        ? await readPromptSidecar(driver, file.remotePath)
        : null;

    if (isUnsavedGeneratedCheck && !sidecar) {
      skipped.push({
        remotePath: file.remotePath,
        fileName: file.fileName,
        reason: "AI 生图产物未保存到参考库（无 .refbox.json），已跳过",
      });
      continue;
    }

    if (onlyWithSidecar && !sidecar) {
      skipped.push({
        remotePath: file.remotePath,
        fileName: file.fileName,
        reason: "无 .refbox.json 伴生元数据，已跳过",
      });
      continue;
    }

    if (params.skipExisting && existingPathSet.has(file.remotePath)) {
      // Check if sidecar has newer updatedAt for incremental merge
      if (sidecar) {
        const linked = findLinkedPromptByMedia(params.sourceId, file.remotePath);
        if (linked && sidecar.updatedAt > linked.prompt.updatedAt) {
          const extraIds = resolveExtraMediaIdsFromSidecar(
            params.sourceId,
            sidecar,
            linked.media.id
          );
          db.update(prompts)
            .set({
              title: sidecar.title,
              category: resolveCategory(sidecar.category),
              visibility: sidecar.visibility,
              promptZh: sidecar.promptZh,
              promptEn: sidecar.promptEn,
              negativePrompt: sidecar.negativePrompt,
              notes: sidecar.notes,
              modelHint: sidecar.modelHint,
              aspectRatio: sidecar.aspectRatio,
              isNsfw: sidecar.isNsfw,
              extraMediaIds:
                extraIds.length > 0
                  ? JSON.stringify(extraIds)
                  : linked.prompt.extraMediaIds,
              updatedAt: sidecar.updatedAt,
            })
            .where(eq(prompts.id, linked.prompt.id))
            .run();
          db.update(mediaAssets)
            .set({ visibility: sidecar.visibility })
            .where(eq(mediaAssets.id, linked.media.id))
            .run();
          setPromptTags(linked.prompt.id, sidecar.tags);
          applySidecarTagDetails(sidecar.tagDetails);

          updated.push({
            remotePath: file.remotePath,
            fileName: file.fileName,
            promptId: linked.prompt.id,
            mediaId: linked.media.id,
            title: sidecar.title,
            reason: "已按 .refbox.json 更新时间增量合并",
          });
          continue;
        }
      }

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

      const fileSha256 = sha256Hex(data);

      // Cross-instance sha256 deduplication / incremental merge
      if (params.skipExisting) {
        const matchedBySha = findLinkedPromptByMedia(
          params.sourceId,
          file.remotePath,
          fileSha256
        );
        if (matchedBySha) {
          if (sidecar && sidecar.updatedAt > matchedBySha.prompt.updatedAt) {
            db.update(prompts)
              .set({
                title: sidecar.title,
                category: resolveCategory(sidecar.category),
                visibility: sidecar.visibility,
                promptZh: sidecar.promptZh,
                promptEn: sidecar.promptEn,
                negativePrompt: sidecar.negativePrompt,
                notes: sidecar.notes,
                modelHint: sidecar.modelHint,
                aspectRatio: sidecar.aspectRatio,
                isNsfw: sidecar.isNsfw,
                updatedAt: sidecar.updatedAt,
              })
              .where(eq(prompts.id, matchedBySha.prompt.id))
              .run();
            setPromptTags(matchedBySha.prompt.id, sidecar.tags);
            applySidecarTagDetails(sidecar.tagDetails);
            updated.push({
              remotePath: file.remotePath,
              fileName: file.fileName,
              promptId: matchedBySha.prompt.id,
              mediaId: matchedBySha.media.id,
              title: sidecar.title,
              reason: "按 SHA-256 匹配并增量合并 .refbox.json",
            });
          } else {
            skipped.push({
              remotePath: file.remotePath,
              fileName: file.fileName,
              reason: "相同 SHA-256 图片已在库中，已跳过",
            });
          }
          continue;
        }
      }

      const now = Date.now();
      const mediaId = generateId();
      const promptId = generateId();

      const width = meta.width ?? null;
      const height = meta.height ?? null;
      const computedAspectRatio =
        width && height ? formatAspectRatio(width, height) : null;

      let title = deriveTitleFromFilename(file.remotePath);
      let category = resolveCategory(params.category);
      let visibility = params.visibility;
      let promptZh = "";
      let promptEn = "";
      let negativePrompt = "";
      let notes = `从「${sourceRow.name}」导入：${file.remotePath}`;
      let modelHint: string | null = null;
      let aspectRatio: string | null = computedAspectRatio;
      let isNsfw = false;
      let restoredTags: string[] = [];
      let aiTagged = false;
      let createdAt = now;
      let updatedAt = now;

      if (sidecar) {
        title = sidecar.title;
        category = resolveCategory(sidecar.category);
        visibility = sidecar.visibility;
        promptZh = sidecar.promptZh;
        promptEn = sidecar.promptEn;
        negativePrompt = sidecar.negativePrompt;
        notes = sidecar.notes || notes;
        modelHint = sidecar.modelHint;
        aspectRatio = sidecar.aspectRatio || computedAspectRatio;
        isNsfw = sidecar.isNsfw;
        restoredTags = sidecar.tags;
        createdAt = sidecar.createdAt;
        updatedAt = sidecar.updatedAt;
        restoredCount += 1;
      } else if (canRunAiTag) {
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
          restoredTags = caption.tags ?? [];
          aiTagged = true;
        }
      }

      const assetRow = {
        id: mediaId,
        storageSourceId: params.sourceId,
        remotePath: file.remotePath,
        thumbPath: null as string | null,
        mimeType: detectedMime,
        sizeBytes: data.length,
        width,
        height,
        sha256: fileSha256,
        visibility,
        ownerId: params.actorUserId,
        createdAt,
      };

      db.insert(mediaAssets).values(assetRow).run();

      if (params.generateThumbs) {
        try {
          await buildAndCacheThumbnail(assetRow, data);
        } catch {
          // Thumbnail generation can be retried on demand via /api/media/[id]?variant=thumb
        }
      }

      const extraIds = sidecar
        ? resolveExtraMediaIdsFromSidecar(params.sourceId, sidecar, mediaId)
        : [];

      const sourceMeta = JSON.stringify({
        storageSourceId: params.sourceId,
        storageSourceName: sourceRow.name,
        storageSourceType: sourceRow.type,
        remotePath: file.remotePath,
        fileName: file.fileName,
        importedAt: now,
        restoredFromSidecar: Boolean(sidecar),
        aiTagPending: !sidecar && params.autoTagWithAi && !aiTagged,
        aiTagged,
      });

      db.insert(prompts)
        .values({
          id: promptId,
          title,
          category,
          visibility,
          promptZh,
          promptEn,
          negativePrompt,
          notes,
          modelHint,
          aspectRatio,
          coverMediaId: mediaId,
          extraMediaIds: JSON.stringify(extraIds),
          sourceType: "WEBDAV_IMPORT",
          sourceMeta,
          authorId: params.actorUserId,
          isFeatured: false,
          isNsfw,
          copyCount: 0,
          createdAt,
          updatedAt,
        })
        .run();

      const mergedTags = Array.from(new Set([...params.tags, ...restoredTags]));
      if (mergedTags.length > 0) {
        setPromptTags(promptId, mergedTags);
      }
      if (sidecar?.tagDetails) {
        applySidecarTagDetails(sidecar.tagDetails);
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

  params.onProgress?.({
    stage: "FINALIZING",
    total: candidateFiles.length,
    processed: candidateFiles.length,
    succeeded: imported.length + updated.length,
    failed: failed.length,
    currentItem: null,
    log: `处理完成：新增 ${imported.length} · 更新 ${updated.length} · 跳过 ${skipped.length} · 失败 ${failed.length}`,
  });

  return {
    sourceId: params.sourceId,
    scannedCount: candidateFiles.length,
    importedCount: imported.length,
    updatedCount: updated.length,
    restoredCount,
    skippedCount: skipped.length,
    failedCount: failed.length,
    aiTagDeferred,
    imported,
    updated,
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
