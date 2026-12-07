import { NextResponse } from "next/server";
import { getClientIp, logAudit } from "@/lib/auth";
import { jsonError } from "@/lib/http";
import { hasPermission } from "@/lib/permissions";
import { requirePatAuth } from "@/lib/pat";
import { withV1ApiLogging } from "@/lib/runtime-logs";
import { executeBatchAction } from "@/lib/ai/batch-generate";
import { batchActionSchema, handleAiRouteError } from "@/lib/ai/route-schemas";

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
        return jsonError("当前账号无权执行 AI 批量任务", 403, "PERMISSION_DENIED");
      }

      const { id } = await context.params;
      const body = await request.json();
      const parsed = batchActionSchema.parse(body);
      const ipAddress = getClientIp(request);

      const result = await executeBatchAction({
        user: auth.user,
        batchId: id,
        action: parsed.action,
        itemId: parsed.itemId,
        overrides: {
          ...(parsed.pilotFirst !== undefined ? { pilotFirst: parsed.pilotFirst } : {}),
          ...(parsed.onlyDirty !== undefined ? { onlyDirty: parsed.onlyDirty } : {}),
        },
        ipAddress,
      });

      logAudit({
        actorId: auth.user.id,
        action: "v1.ai.batch.action",
        targetType: "generation_batch",
        targetId: id,
        detail: {
          patId: auth.pat.id,
          action: parsed.action,
          itemId: parsed.itemId ?? null,
          started: result.started,
        },
        ipAddress,
      });

      return NextResponse.json(result, { status: result.started ? 202 : 200 });
    } catch (err) {
      return handleAiRouteError(err);
    }
  });
}
