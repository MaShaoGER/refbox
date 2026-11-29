import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { handleRouteError, jsonError } from "@/lib/http";
import { formatStorageError } from "@/lib/storage/path-utils";
import { browseStorageDirectory } from "@/lib/storage/webdav-import";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const { id } = await context.params;
    const url = new URL(request.url);
    const dirPath = url.searchParams.get("path") ?? "/";

    try {
      const result = await browseStorageDirectory(id, dirPath);
      return NextResponse.json(result);
    } catch (err) {
      if (err instanceof Error && err.message === "NOT_FOUND") {
        return jsonError("存储源不存在", 404, "NOT_FOUND");
      }
      if (err instanceof Error && err.message.includes("非法")) {
        return jsonError(err.message, 400, "INVALID_PATH");
      }
      return jsonError(
        `读取目录失败：${formatStorageError(err)}`,
        502,
        "STORAGE_BROWSE_FAILED"
      );
    }
  } catch (err) {
    return handleRouteError(err);
  }
}
