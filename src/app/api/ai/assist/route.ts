import { NextResponse } from "next/server";
import { jsonError, withOperationLimit } from "@/lib/http";
import { requireUser } from "@/lib/auth";
import { aiAssistSchema, handleAiRouteError } from "@/lib/ai/route-schemas";
import { runAiAssist } from "@/lib/ai/service";
import { hasPermission } from "@/lib/permissions";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const auth = await requireUser();
    if (auth.error) return auth.error;

    const user = auth.user;
    if (!hasPermission(user, "aiAssist")) {
      return jsonError("当前账号无权使用 AI 提示词辅助", 403, "PERMISSION_DENIED");
    }
    const body = await request.json();
    const parsed = aiAssistSchema.parse(body);

    const res = await withOperationLimit("ai", () => runAiAssist({
      user,
      input: parsed,
    }));

    return NextResponse.json(res);
  } catch (err) {
    return handleAiRouteError(err);
  }
}
