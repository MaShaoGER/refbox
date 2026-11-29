import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import sharp, { type Metadata } from "sharp";
import { getDb } from "@/db";
import { mediaAssets } from "@/db/schema";
import { getClientIp, logAudit, requireUser } from "@/lib/auth";
import { generateId, sha256Hex } from "@/lib/crypto";
import { handleRouteError, jsonError, withOperationLimit } from "@/lib/http";
import { ensureDataDirs, getThumbsDir, safeResolveUnder } from "@/lib/paths";
import { toMediaAssetDTO } from "@/lib/prompts-service";
import { getPublicSiteSettings } from "@/lib/settings";
import { formatStorageError } from "@/lib/storage/path-utils";
import {
  createDriverForSource,
  generateWebpThumbnail,
  getDefaultStorageSource,
  getStorageSourceRow,
  MAX_IMAGE_PIXELS,
} from "@/lib/storage/service";
import type { Visibility } from "@/types/api";

export const dynamic = "force-dynamic";

const MAX_UPLOAD_BYTES = 15 * 1024 * 1024; // 15 MB

const ALLOWED_MIME_TO_EXT: Record<string, string> = {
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

const VALID_VISIBILITIES = new Set<Visibility>([
  "PUBLIC",
  "AUTH_ONLY",
  "PRIVATE",
]);

export async function POST(request: Request) {
  try {
    const auth = await requireUser();
    if (auth.error) return auth.error;

    const user = auth.user;
    return await withOperationLimit("upload", async () => {
      const formData = await request.formData();
      const file = formData.get("file");
      if (!(file instanceof File)) {
        return jsonError("请选择要上传的图片文件", 400, "FILE_REQUIRED");
      }

      if (file.size === 0) {
        return jsonError("上传文件为空", 400, "EMPTY_FILE");
      }
      if (file.size > MAX_UPLOAD_BYTES) {
        return jsonError("图片大小不能超过 15 MB", 413, "FILE_TOO_LARGE");
      }

      if (file.type && !ALLOWED_MIME_TO_EXT[file.type]) {
        return jsonError(
          "仅支持 PNG、JPEG、WebP、GIF 格式的位图图片",
          400,
          "UNSUPPORTED_MEDIA_TYPE"
        );
      }

      const buffer = Buffer.from(await file.arrayBuffer());
      let metadata: Metadata;
      try {
        metadata = await sharp(buffer, { limitInputPixels: MAX_IMAGE_PIXELS }).metadata();
      } catch {
        return jsonError("无法解析图片内容，请确认文件未损坏", 400, "INVALID_IMAGE");
      }

      const detected = metadata.format ? FORMAT_TO_MIME[metadata.format] : null;
      if (!detected) {
        return jsonError(
          "仅支持 PNG、JPEG、WebP、GIF 位图图片",
          400,
          "UNSUPPORTED_MEDIA_TYPE"
        );
      }
      if ((metadata.width ?? 0) * (metadata.height ?? 0) > MAX_IMAGE_PIXELS) {
        return jsonError("图片不能超过 2500 万像素", 413, "IMAGE_TOO_LARGE");
      }

      const visibilityRaw = formData.get("visibility");
      const site = getPublicSiteSettings();
      const visibility: Visibility =
        typeof visibilityRaw === "string" &&
        VALID_VISIBILITIES.has(visibilityRaw as Visibility)
          ? (visibilityRaw as Visibility)
          : site.defaultVisibility;

      // Resolve target storage source (admins may optionally override via storageSourceId)
      const requestedSourceId = formData.get("storageSourceId");
      let targetSource = getDefaultStorageSource();
      if (
        user.role === "ADMIN" &&
        typeof requestedSourceId === "string" &&
        requestedSourceId.trim()
      ) {
        const explicit = getStorageSourceRow(requestedSourceId.trim());
        if (!explicit || !explicit.isEnabled) {
          return jsonError("指定的存储源不存在或未启用", 400, "INVALID_STORAGE_SOURCE");
        }
        targetSource = explicit;
      }

      ensureDataDirs();
      const now = new Date();
      const yearMonth = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
      const id = generateId();
      const origRelPath = `${yearMonth}/${id}.${detected.ext}`;
      const sourceSlug = targetSource.id.replace(/[^a-zA-Z0-9_-]/g, "_");
      const thumbRelPath = `${sourceSlug}/${yearMonth}/${id}-thumb.webp`;

      // Upload original bytes to the resolved storage driver (Local / S3 / WebDAV)
      try {
        const driver = await createDriverForSource(targetSource);
        await driver.putObject(origRelPath, buffer, detected.mime);
      } catch (err) {
        return jsonError(
          `写入存储源「${targetSource.name}」失败：${formatStorageError(err)}`,
          502,
          "STORAGE_UPLOAD_FAILED"
        );
      }

      // Generate local WebP thumbnail cache immediately
      let savedThumbPath: string | null = null;
      try {
        const thumbAbsPath = safeResolveUnder(getThumbsDir(), thumbRelPath);
        if (thumbAbsPath) {
          const thumbBytes = await generateWebpThumbnail(buffer);
          fs.mkdirSync(path.dirname(thumbAbsPath), { recursive: true });
          fs.writeFileSync(thumbAbsPath, thumbBytes);
          savedThumbPath = thumbRelPath;
        }
      } catch {
        // Non-fatal: /api/media/[id]?variant=thumb can rebuild on demand
      }

      const db = getDb();
      const createdAt = Date.now();
      const assetValues = {
        id,
        storageSourceId: targetSource.id,
        remotePath: origRelPath,
        thumbPath: savedThumbPath,
        mimeType: detected.mime,
        sizeBytes: buffer.length,
        width: metadata.width ?? null,
        height: metadata.height ?? null,
        sha256: sha256Hex(buffer),
        visibility,
        ownerId: user.id,
        createdAt,
      };

      db.insert(mediaAssets).values(assetValues).run();

      logAudit({
        actorId: user.id,
        action: "media.upload",
        targetType: "media",
        targetId: id,
        detail: {
          mimeType: detected.mime,
          sizeBytes: buffer.length,
          visibility,
          storageSourceId: targetSource.id,
          storageSourceType: targetSource.type,
        },
        ipAddress: getClientIp(request),
      });

      return NextResponse.json(
        { asset: toMediaAssetDTO(assetValues) },
        { status: 201 }
      );
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
