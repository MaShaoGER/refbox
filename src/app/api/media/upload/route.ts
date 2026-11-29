import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import sharp from "sharp";
import { getDb } from "@/db";
import { mediaAssets } from "@/db/schema";
import { getClientIp, logAudit, requireUser } from "@/lib/auth";
import { generateId, sha256Hex } from "@/lib/crypto";
import { handleRouteError, jsonError } from "@/lib/http";
import { ensureDataDirs, getThumbsDir, getUploadsDir } from "@/lib/paths";
import { toMediaAssetDTO } from "@/lib/prompts-service";
import { getPublicSiteSettings } from "@/lib/settings";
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
    let metadata: sharp.Metadata;
    try {
      metadata = await sharp(buffer).metadata();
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

    const visibilityRaw = formData.get("visibility");
    const site = getPublicSiteSettings();
    const visibility: Visibility =
      typeof visibilityRaw === "string" &&
      VALID_VISIBILITIES.has(visibilityRaw as Visibility)
        ? (visibilityRaw as Visibility)
        : site.defaultVisibility;

    ensureDataDirs();
    const now = new Date();
    const yearMonth = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
    const id = generateId();
    const origRelPath = `${yearMonth}/${id}.${detected.ext}`;
    const thumbRelPath = `${yearMonth}/${id}-thumb.webp`;

    const origAbsPath = path.join(getUploadsDir(), origRelPath);
    const thumbAbsPath = path.join(getThumbsDir(), thumbRelPath);
    fs.mkdirSync(path.dirname(origAbsPath), { recursive: true });
    fs.mkdirSync(path.dirname(thumbAbsPath), { recursive: true });

    fs.writeFileSync(origAbsPath, buffer);

    await sharp(buffer, { animated: false })
      .rotate()
      .resize({ width: 640, withoutEnlargement: true })
      .webp({ quality: 82 })
      .toFile(thumbAbsPath);

    const db = getDb();
    const createdAt = Date.now();
    const assetValues = {
      id,
      storageSourceId: "local",
      remotePath: origRelPath,
      thumbPath: thumbRelPath,
      mimeType: detected.mime,
      sizeBytes: buffer.length,
      width: metadata.width ?? null,
      height: metadata.height ?? null,
      sha256: sha256Hex(buffer),
      visibility,
      ownerId: auth.user.id,
      createdAt,
    };

    db.insert(mediaAssets).values(assetValues).run();

    logAudit({
      actorId: auth.user.id,
      action: "media.upload",
      targetType: "media",
      targetId: id,
      detail: {
        mimeType: detected.mime,
        sizeBytes: buffer.length,
        visibility,
      },
      ipAddress: getClientIp(request),
    });

    return NextResponse.json(
      { asset: toMediaAssetDTO(assetValues) },
      { status: 201 }
    );
  } catch (err) {
    return handleRouteError(err);
  }
}
