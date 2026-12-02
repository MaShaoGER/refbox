import { NextResponse } from "next/server";
import { jsonError, withOperationLimit } from "@/lib/http";
import { requireUser } from "@/lib/auth";
import { extractSubjectSchema, handleAiRouteError } from "@/lib/ai/route-schemas";
import { runSubjectExtract } from "@/lib/ai/service";
import { hasPermission } from "@/lib/permissions";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const auth = await requireUser();
    if (auth.error) return auth.error;

    const user = auth.user;
    if (!hasPermission(user, "aiAssist")) {
      return jsonError("当前账号无权使用 AI 主体提取", 403, "PERMISSION_DENIED");
    }
    const body = await request.json();
    const parsed = extractSubjectSchema.parse(body);

    const res = await withOperationLimit("ai", () =>
      runSubjectExtract({
        user,
        input: parsed,
      })
    );

    return NextResponse.json(res);
  } catch (err) {
    return handleAiRouteError(err);
  }
}
