import { NextResponse } from "next/server";
import { z } from "zod";
import { getClientIp, logAudit, requireUser } from "@/lib/auth";
import { BatchServiceError, publishBatchItems } from "@/lib/batch/service";
import { handleRouteError, jsonError } from "@/lib/http";
import { hasPermission } from "@/lib/permissions";

export const dynamic = "force-dynamic";

const publishSchema = z.object({
  ids: z.array(z.string().trim().min(1)).min(1).max(200),
});

export async function POST(request: Request) {
  try {
    const auth = await requireUser();
    if (auth.error) return auth.error;
    if (!hasPermission(auth.user, "batchImport")) {
      return jsonError("当前账号无批量导入权限", 403, "PERMISSION_DENIED");
    }

    const body = await request.json();
    const data = publishSchema.parse(body);

    try {
      const res = await publishBatchItems(auth.user, data.ids);
      logAudit({
        actorId: auth.user.id,
        action: "batch.items.publish",
        targetType: "prompt",
        detail: {
          publishedCount: res.publishedPromptIds.length,
          promptIds: res.publishedPromptIds.slice(0, 20),
        },
        ipAddress: getClientIp(request),
      });
      return NextResponse.json(res);
    } catch (err) {
      if (err instanceof BatchServiceError) {
        return jsonError(err.message, err.status, err.code, err.details);
      }
      throw err;
    }
  } catch (err) {
    return handleRouteError(err);
  }
}
