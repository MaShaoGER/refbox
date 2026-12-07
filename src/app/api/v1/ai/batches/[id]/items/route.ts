import { NextResponse } from "next/server";
import { jsonError } from "@/lib/http";
import { hasPermission } from "@/lib/permissions";
import { requirePatAuth } from "@/lib/pat";
import { withV1ApiLogging } from "@/lib/runtime-logs";
import {
  addGenerationBatchItem,
  reorderGenerationBatchItems,
} from "@/lib/ai/batch-generate";
import {
  createBatchItemSchema,
  handleAiRouteError,
  reorderBatchItemsSchema,
} from "@/lib/ai/route-schemas";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  return withV1ApiLogging(request, async () => {
    try {
      const auth = await requirePatAuth(request, "ai:generate");
      if (auth.error) return auth.error;
      if (!hasPermission(auth.user, "aiGenerate")) {
        return jsonError("当前账号无权编辑 AI 分镜", 403, "PERMISSION_DENIED");
      }

      const { id } = await context.params;
      const body = await request.json();
      const parsed = createBatchItemSchema.parse(body);
      const batch = addGenerationBatchItem({
        userId: auth.user.id,
        batchId: id,
        input: parsed,
      });
      return NextResponse.json({ batch }, { status: 201 });
    } catch (err) {
      return handleAiRouteError(err);
    }
  });
}

export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  return withV1ApiLogging(request, async () => {
    try {
      const auth = await requirePatAuth(request, "ai:generate");
      if (auth.error) return auth.error;
      if (!hasPermission(auth.user, "aiGenerate")) {
        return jsonError("当前账号无权调整 AI 分镜顺序", 403, "PERMISSION_DENIED");
      }

      const { id } = await context.params;
      const body = await request.json();
      const parsed = reorderBatchItemsSchema.parse(body);
      const batch = reorderGenerationBatchItems({
        userId: auth.user.id,
        batchId: id,
        itemIds: parsed.itemIds,
      });
      return NextResponse.json({ batch });
    } catch (err) {
      return handleAiRouteError(err);
    }
  });
}
