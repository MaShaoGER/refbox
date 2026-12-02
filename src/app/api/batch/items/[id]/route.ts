import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import {
  BatchServiceError,
  deleteBatchItems,
  updateBatchItem,
} from "@/lib/batch/service";
import { handleRouteError, jsonError } from "@/lib/http";
import { hasPermission } from "@/lib/permissions";

export const dynamic = "force-dynamic";

const patchSchema = z.object({
  title: z.string().max(120).optional(),
  category: z.string().trim().min(1).max(40).optional(),
  visibility: z.enum(["PUBLIC", "AUTH_ONLY", "PRIVATE"]).optional(),
  promptZh: z.string().max(10000).optional(),
  promptEn: z.string().max(10000).optional(),
  negativePrompt: z.string().max(5000).optional(),
  notes: z.string().max(5000).optional(),
  tags: z.array(z.string().trim()).max(20).optional(),
  isNsfw: z.boolean().optional(),
  extractMode: z.enum(["FULL", "PERSON", "OBJECT"]).optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireUser();
    if (auth.error) return auth.error;
    if (!hasPermission(auth.user, "batchImport")) {
      return jsonError("当前账号无批量导入权限", 403, "PERMISSION_DENIED");
    }

    const { id } = await context.params;
    const body = await request.json();
    const data = patchSchema.parse(body);

    try {
      const item = updateBatchItem(auth.user, id, data);
      return NextResponse.json({ item });
    } catch (err) {
      if (err instanceof BatchServiceError) {
        return jsonError(err.message, err.status, err.code);
      }
      throw err;
    }
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireUser();
    if (auth.error) return auth.error;
    if (!hasPermission(auth.user, "batchImport")) {
      return jsonError("当前账号无批量导入权限", 403, "PERMISSION_DENIED");
    }

    const { id } = await context.params;
    const res = await deleteBatchItems(auth.user, [id]);
    if (res.deletedIds.length === 0) {
      return jsonError("暂存条目不存在或无权删除", 404, "NOT_FOUND");
    }
    return NextResponse.json({ ok: true, ...res });
  } catch (err) {
    return handleRouteError(err);
  }
}
