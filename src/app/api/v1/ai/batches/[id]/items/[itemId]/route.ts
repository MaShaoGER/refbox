import { NextResponse } from "next/server";
import { jsonError } from "@/lib/http";
import { hasPermission } from "@/lib/permissions";
import { requirePatAuth } from "@/lib/pat";
import { withV1ApiLogging } from "@/lib/runtime-logs";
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
  return withV1ApiLogging(request, async () => {
    try {
      const auth = await requirePatAuth(request, "ai:generate");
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
  });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string; itemId: string }> }
) {
  return withV1ApiLogging(request, async () => {
    try {
      const auth = await requirePatAuth(request, "ai:generate");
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
  });
}
