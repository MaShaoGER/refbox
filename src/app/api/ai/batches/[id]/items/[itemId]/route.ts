import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { jsonError } from "@/lib/http";
import { hasPermission } from "@/lib/permissions";
import {
  deleteGenerationBatchItem,
  updateGenerationBatchItem,
} from "@/lib/ai/batch-generate";
import {
  handleAiRouteError,
  updateBatchItemSchema,
} from "@/lib/ai/route-schemas";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string; itemId: string }> }
) {
  try {
    const auth = await requireUser();
    if (auth.error) return auth.error;
    if (!hasPermission(auth.user, "aiGenerate")) {
      return jsonError("当前账号无权编辑 AI 分镜", 403, "PERMISSION_DENIED");
    }

    const { id, itemId } = await context.params;
    const body = await request.json();
    const parsed = updateBatchItemSchema.parse(body);
    const batch = updateGenerationBatchItem({
      userId: auth.user.id,
      batchId: id,
      itemId,
      patch: parsed,
    });
    return NextResponse.json({ batch });
  } catch (err) {
    return handleAiRouteError(err);
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string; itemId: string }> }
) {
  try {
    const auth = await requireUser();
    if (auth.error) return auth.error;
    if (!hasPermission(auth.user, "aiGenerate")) {
      return jsonError("当前账号无权删除 AI 分镜", 403, "PERMISSION_DENIED");
    }

    const { id, itemId } = await context.params;
    const batch = deleteGenerationBatchItem({
      userId: auth.user.id,
      batchId: id,
      itemId,
    });
    return NextResponse.json({ batch });
  } catch (err) {
    return handleAiRouteError(err);
  }
}
