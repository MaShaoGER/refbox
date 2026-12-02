import fs from "node:fs";
import path from "node:path";
import sharp, { type Metadata } from "sharp";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { mediaAssets } from "@/db/schema";
import { generateId, sha256Hex } from "@/lib/crypto";
import { ensureDataDirs, getThumbsDir, safeResolveUnder } from "@/lib/paths";
import { toMediaAssetDTO } from "@/lib/prompts-service";
import { formatStorageError } from "@/lib/storage/path-utils";
import {
  createDriverForSource,
  generateWebpThumbnail,
  getDefaultStorageSource,
  getStorageSourceRow,
  MAX_IMAGE_PIXELS,
  type StorageSourceRow,
} from "@/lib/storage/service";
import type { MediaAssetDTO, SafeUser, Visibility } from "@/types/api";

export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024; // 15 MB

export const ALLOWED_MIME_TO_EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
};

const FORMAT_TO_MIME: Record<string, { mime: string; ext: string }> = {
  png: { mime: "image/png", ext: "png" },
  jpeg: { mime: "image/jpeg", ext: "jpg" },
  webp: { mime: "image/webp", ext: "webp" },
  gif: { mime: "image/gif", ext: "gif" },
};

export class MediaUploadError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 400, code = "UPLOAD_ERROR") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function validateAndNormalizeImageBuffer(params: {
  buffer: Buffer;
  declaredMime?: string | null;
  maxBytes?: number;
}): Promise<{
  mime: string;
  ext: string;
  width: number | null;
  height: number | null;
  sha256: string;
}> {
  const maxBytes = params.maxBytes ?? MAX_UPLOAD_BYTES;
  if (params.buffer.length === 0) {
    throw new MediaUploadError("上传文件为空", 400, "EMPTY_FILE");
  }
  if (params.buffer.length > maxBytes) {
    throw new MediaUploadError(
      `图片大小不能超过 ${Math.round(maxBytes / (1024 * 1024))} MB`,
      413,
      "FILE_TOO_LARGE"
    );
  }
  if (params.declaredMime && !ALLOWED_MIME_TO_EXT[params.declaredMime]) {
    throw new MediaUploadError(
      "仅支持 PNG、JPEG、WebP、GIF 格式的位图图片",
      400,
      "UNSUPPORTED_MEDIA_TYPE"
    );
  }

  let metadata: Metadata;
  try {
    metadata = await sharp(params.buffer, {
      limitInputPixels: MAX_IMAGE_PIXELS,
    }).metadata();
  } catch {
    throw new MediaUploadError(
      "无法解析图片内容，请确认文件未损坏",
      400,
      "INVALID_IMAGE"
    );
  }

  const detected = metadata.format ? FORMAT_TO_MIME[metadata.format] : null;
  if (!detected) {
    throw new MediaUploadError(
      "仅支持 PNG、JPEG、WebP、GIF 位图图片",
      400,
      "UNSUPPORTED_MEDIA_TYPE"
    );
  }
  if ((metadata.width ?? 0) * (metadata.height ?? 0) > MAX_IMAGE_PIXELS) {
    throw new MediaUploadError(
      "图片不能超过 2500 万像素",
      413,
      "IMAGE_TOO_LARGE"
    );
  }

  return {
    mime: detected.mime,
    ext: detected.ext,
    width: metadata.width ?? null,
    height: metadata.height ?? null,
    sha256: sha256Hex(params.buffer),
  };
}

export async function uploadImageBuffer(params: {
  user: SafeUser;
  buffer: Buffer;
  declaredMime?: string | null;
  visibility: Visibility;
  requestedSourceId?: string | null;
  deduplicateForUser?: boolean;
}): Promise<{
  asset: MediaAssetDTO;
  sha256: string;
  deduplicated: boolean;
  storageSource: StorageSourceRow;
}> {
  const info = await validateAndNormalizeImageBuffer({
    buffer: params.buffer,
    declaredMime: params.declaredMime,
  });

  const db = getDb();
  let targetSource = getDefaultStorageSource();
  if (
    params.user.role === "ADMIN" &&
    params.requestedSourceId &&
    params.requestedSourceId.trim()
  ) {
    const explicit = getStorageSourceRow(params.requestedSourceId.trim());
    if (!explicit || !explicit.isEnabled) {
      throw new MediaUploadError(
        "指定的存储源不存在或未启用",
        400,
        "INVALID_STORAGE_SOURCE"
      );
    }
    targetSource = explicit;
  }

  if (params.deduplicateForUser) {
    const existing = db
      .select()
      .from(mediaAssets)
      .where(
        and(
          eq(mediaAssets.sha256, info.sha256),
          eq(mediaAssets.ownerId, params.user.id)
        )
      )
      .get();
    if (existing) {
      return {
        asset: toMediaAssetDTO(existing),
        sha256: info.sha256,
        deduplicated: true,
        storageSource: getStorageSourceRow(existing.storageSourceId) ?? targetSource,
      };
    }
  }

  ensureDataDirs();
  const now = new Date();
  const yearMonth = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  const id = generateId();
  const origRelPath = `${yearMonth}/${id}.${info.ext}`;
  const sourceSlug = targetSource.id.replace(/[^a-zA-Z0-9_-]/g, "_");
  const thumbRelPath = `${sourceSlug}/${yearMonth}/${id}-thumb.webp`;

  try {
    const driver = await createDriverForSource(targetSource);
    await driver.putObject(origRelPath, params.buffer, info.mime);
  } catch (err) {
    throw new MediaUploadError(
      `写入存储源「${targetSource.name}」失败：${formatStorageError(err)}`,
      502,
      "STORAGE_UPLOAD_FAILED"
    );
  }

  let savedThumbPath: string | null = null;
  try {
    const thumbAbsPath = safeResolveUnder(getThumbsDir(), thumbRelPath);
    if (thumbAbsPath) {
      const thumbBytes = await generateWebpThumbnail(params.buffer);
      fs.mkdirSync(path.dirname(thumbAbsPath), { recursive: true });
      fs.writeFileSync(thumbAbsPath, thumbBytes);
      savedThumbPath = thumbRelPath;
    }
  } catch {
    // Non-fatal: /api/media/[id]?variant=thumb can rebuild on demand
  }

  const createdAt = Date.now();
  const assetValues = {
    id,
    storageSourceId: targetSource.id,
    remotePath: origRelPath,
    thumbPath: savedThumbPath,
    mimeType: info.mime,
    sizeBytes: params.buffer.length,
    width: info.width,
    height: info.height,
    sha256: info.sha256,
    visibility: params.visibility,
    ownerId: params.user.id,
    createdAt,
  };

  db.insert(mediaAssets).values(assetValues).run();

  return {
    asset: toMediaAssetDTO(assetValues),
    sha256: info.sha256,
    deduplicated: false,
    storageSource: targetSource,
  };
}
