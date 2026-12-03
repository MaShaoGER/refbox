import { NextResponse } from "next/server";
import { jsonError, withOperationLimit } from "@/lib/http";
import { aiAssistSchema, handleAiRouteError } from "@/lib/ai/route-schemas";
import { runAiAssist } from "@/lib/ai/service";
import { requirePatAuth } from "@/lib/pat";
import { hasPermission } from "@/lib/permissions";
import { withV1ApiLogging } from "@/lib/runtime-logs";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return withV1ApiLogging(request, async () => {
    try {
      const auth = await requirePatAuth(request, "ai:assist");
      if (auth.error) return auth.error;

      const user = auth.user;
      if (!hasPermission(user, "aiAssist")) {
        return jsonError("当前账号无权使用 AI 提示词辅助", 403, "PERMISSION_DENIED");
      }
      const body = await request.json();
      const parsed = aiAssistSchema.parse(body);

      const result = await withOperationLimit("ai", () => runAiAssist({
        user,
        input: parsed,
      }));

      return NextResponse.json({ result });
    } catch (err) {
      return handleAiRouteError(err);
    }
  });
}
