import { addAbortSignal, Readable } from "node:stream";
import { finished } from "node:stream/promises";
import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { mediaAssets } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { requirePatAuth } from "@/lib/pat";
import {
  acquireOperationSlot,
  handleRouteError,
  jsonError,
  OperationLimitError,
} from "@/lib/http";
import { canViewMedia } from "@/lib/permissions";
import { getPublicSiteSettings } from "@/lib/settings";
import { normalizeSafeRelativePath } from "@/lib/storage/path-utils";
import { openCachedThumbnail, openMedia } from "@/lib/storage/service";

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

    let user = null;
    const authHeader = request.headers.get("authorization");
    if (authHeader && /^Bearer\s+/i.test(authHeader.trim())) {
      const patAuth = await requirePatAuth(request, "media:read");
      if (patAuth.error) return patAuth.error;
      user = patAuth.user;
    } else {
      user = await getCurrentUser();
    }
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

    const tryCached = variant === "thumb" && Boolean(asset.thumbPath);
    let release = acquireOperationSlot(tryCached ? "thumbnail" : "media");
    let source: Readable | undefined;
    try {
      const cached = tryCached ? await openCachedThumbnail(asset, request.signal) : null;
      if (tryCached && !cached) {
        release();
        release = acquireOperationSlot("media");
      }
      const payload = cached ?? (await openMedia(asset, variant, request.signal));
      source = payload.stream;
      const body = Readable.toWeb(addAbortSignal(request.signal, source), {
        strategy: {
          highWaterMark: 64 * 1024,
          size: (chunk: Uint8Array) => chunk.byteLength,
        },
      }) as ReadableStream<Uint8Array>;
      void finished(source, { cleanup: true }).then(release, release);
      return new NextResponse(body, {
        status: 200,
        headers: {
          "Content-Type": payload.contentType || "application/octet-stream",
          ...(payload.sizeBytes !== undefined ? { "Content-Length": String(payload.sizeBytes) } : {}),
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    } catch (err) {
      source?.destroy();
      release();
      if (err instanceof OperationLimitError) throw err;
      if (err instanceof Error && err.message === "STORAGE_SOURCE_MISSING") {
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
  } catch (err) {
    return handleRouteError(err);
  }
}
