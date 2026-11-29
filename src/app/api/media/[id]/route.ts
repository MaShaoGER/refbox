import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { mediaAssets } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { handleRouteError, jsonError } from "@/lib/http";
import { canViewMedia } from "@/lib/permissions";
import { getPublicSiteSettings } from "@/lib/settings";
import { normalizeSafeRelativePath } from "@/lib/storage/path-utils";
import { readMediaBytes } from "@/lib/storage/service";

export const dynamic = "force-dynamic";

function isNotFoundError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const anyErr = err as {
    code?: string;
    name?: string;
    status?: number;
    $metadata?: { httpStatusCode?: number };
  };
  return (
    anyErr.code === "ENOENT" ||
    anyErr.name === "NoSuchKey" ||
    anyErr.status === 404 ||
    anyErr.$metadata?.httpStatusCode === 404
  );
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const db = getDb();
    const asset = db
      .select()
      .from(mediaAssets)
      .where(eq(mediaAssets.id, id))
      .get();

    if (!asset) {
      return jsonError("媒体资源不存在", 404, "NOT_FOUND");
    }

    const user = await getCurrentUser();
    const site = getPublicSiteSettings();
    if (!canViewMedia(user, asset, site)) {
      return jsonError(
        user ? "无权访问该媒体资源" : "请登录后访问该媒体资源",
        user ? 403 : 401,
        user ? "FORBIDDEN" : "UNAUTHORIZED"
      );
    }

    if (!normalizeSafeRelativePath(asset.remotePath)) {
      return jsonError("非法的资源路径", 400, "INVALID_PATH");
    }

    const url = new URL(request.url);
    const variant =
      url.searchParams.get("variant") === "thumb" ? "thumb" : "original";

    const etag = `"${asset.sha256 ? asset.sha256.slice(0, 24) : asset.id}-${variant}"`;
    const ifNoneMatch = request.headers.get("if-none-match");
    const cacheControl =
      asset.visibility === "PUBLIC"
        ? "public, max-age=3600, stale-while-revalidate=86400"
        : "private, no-store, max-age=0";

    if (asset.visibility === "PUBLIC" && ifNoneMatch === etag) {
      return new NextResponse(null, {
        status: 304,
        headers: {
          ETag: etag,
          "Cache-Control": cacheControl,
        },
      });
    }

    let payload: { bytes: Buffer; contentType: string };
    try {
      payload = await readMediaBytes(asset, variant);
    } catch (err) {
      if (
        err instanceof Error &&
        err.message === "STORAGE_SOURCE_MISSING"
      ) {
        return jsonError("关联存储源不存在", 404, "STORAGE_SOURCE_MISSING");
      }
      if (isNotFoundError(err)) {
        return jsonError("媒体文件丢失", 404, "FILE_MISSING");
      }
      console.error("[RefBox Media Proxy Error]", {
        assetId: asset.id,
        storageSourceId: asset.storageSourceId,
        error: err instanceof Error ? err.message : String(err),
      });
      return jsonError("无法从远端存储读取媒体文件", 502, "STORAGE_READ_FAILED");
    }

    return new NextResponse(new Uint8Array(payload.bytes), {
      status: 200,
      headers: {
        "Content-Type": payload.contentType,
        "Content-Length": String(payload.bytes.length),
        "Cache-Control": cacheControl,
        ETag: etag,
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
