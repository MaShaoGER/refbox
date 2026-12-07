import { NextResponse } from "next/server";
import { jsonError } from "@/lib/http";
import { hasPermission } from "@/lib/permissions";
import { requirePatAuth } from "@/lib/pat";
import { withV1ApiLogging } from "@/lib/runtime-logs";
import {
  deleteGenerationBatch,
  getGenerationBatchDetail,
  updateGenerationBatch,
} from "@/lib/ai/batch-generate";
import {
  handleAiRouteError,
  updateGenerationBatchSchema,
} from "@/lib/ai/route-schemas";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  return withV1ApiLogging(request, async () => {
    try {
      const auth = await requirePatAuth(request, "ai:generate");
      if (auth.error) return auth.error;

      const { id } = await context.params;
      const batch = getGenerationBatchDetail({ userId: auth.user.id, batchId: id });
      return NextResponse.json({ batch });
    } catch (err) {
      return handleAiRouteError(err);
    }
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  return withV1ApiLogging(request, async () => {
    try {
      const auth = await requirePatAuth(request, "ai:generate");
      if (auth.error) return auth.error;
      if (!hasPermission(auth.user, "aiGenerate")) {
        return jsonError("当前账号无权修改 AI 批量任务", 403, "PERMISSION_DENIED");
      }

      const { id } = await context.params;
      const body = await request.json();
      const parsed = updateGenerationBatchSchema.parse(body);
      const batch = updateGenerationBatch({
        userId: auth.user.id,
        batchId: id,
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
  context: { params: Promise<{ id: string }> }
) {
  return withV1ApiLogging(request, async () => {
    try {
      const auth = await requirePatAuth(request, "ai:generate");
      if (auth.error) return auth.error;
      if (!hasPermission(auth.user, "aiGenerate")) {
        return jsonError("当前账号无权删除 AI 批量任务", 403, "PERMISSION_DENIED");
      }

      const { id } = await context.params;
      const result = deleteGenerationBatch({ userId: auth.user.id, batchId: id });
      return NextResponse.json(result);
    } catch (err) {
      return handleAiRouteError(err);
    }
  });
}
