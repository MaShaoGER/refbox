import { NextResponse } from "next/server";
import { getClientIp, requireUser } from "@/lib/auth";
import { jsonError } from "@/lib/http";
import { hasPermission } from "@/lib/permissions";
import { executeBatchAction } from "@/lib/ai/batch-generate";
import { batchActionSchema, handleAiRouteError } from "@/lib/ai/route-schemas";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireUser();
    if (auth.error) return auth.error;
    if (!hasPermission(auth.user, "aiGenerate")) {
      return jsonError("当前账号无权执行 AI 批量任务", 403, "PERMISSION_DENIED");
    }

    const { id } = await context.params;
    const body = await request.json();
    const parsed = batchActionSchema.parse(body);

    const result = await executeBatchAction({
      user: auth.user,
      batchId: id,
      action: parsed.action,
      itemId: parsed.itemId,
      overrides: {
        ...(parsed.pilotFirst !== undefined ? { pilotFirst: parsed.pilotFirst } : {}),
        ...(parsed.onlyDirty !== undefined ? { onlyDirty: parsed.onlyDirty } : {}),
      },
      ipAddress: getClientIp(request),
    });

    return NextResponse.json(result, { status: result.started ? 202 : 200 });
  } catch (err) {
    return handleAiRouteError(err);
  }
}
