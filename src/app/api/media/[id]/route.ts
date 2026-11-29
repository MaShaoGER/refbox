import fs from "node:fs";
import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { mediaAssets } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { handleRouteError, jsonError } from "@/lib/http";
import { getThumbsDir, getUploadsDir, safeResolveUnder } from "@/lib/paths";
import { canViewMedia } from "@/lib/permissions";
import { getPublicSiteSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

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

    const url = new URL(request.url);
    const variant = url.searchParams.get("variant") === "thumb" ? "thumb" : "original";

    let filePath: string | null = null;
    let contentType = asset.mimeType;

    if (variant === "thumb" && asset.thumbPath) {
      const candidate = safeResolveUnder(getThumbsDir(), asset.thumbPath);
      if (!candidate) {
        return jsonError("非法的资源路径", 400, "INVALID_PATH");
      }
      if (fs.existsSync(candidate)) {
        filePath = candidate;
        contentType = "image/webp";
      }
    }

    if (!filePath) {
      const origPath = safeResolveUnder(getUploadsDir(), asset.remotePath);
      if (!origPath) {
        return jsonError("非法的资源路径", 400, "INVALID_PATH");
      }
      if (!fs.existsSync(origPath)) {
        return jsonError("媒体文件丢失", 404, "FILE_MISSING");
      }
      filePath = origPath;
      contentType = asset.mimeType;
    }

    const bytes = fs.readFileSync(filePath);
    const cacheControl =
      asset.visibility === "PUBLIC"
        ? "public, max-age=3600, stale-while-revalidate=86400"
        : "private, no-store, max-age=0";

    return new NextResponse(bytes, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(bytes.length),
        "Cache-Control": cacheControl,
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
