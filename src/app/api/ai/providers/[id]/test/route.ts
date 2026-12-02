import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { jsonError } from "@/lib/http";
import { handleAiRouteError } from "@/lib/ai/route-schemas";
import { testSavedAiProvider } from "@/lib/ai/service";
import { hasPermission } from "@/lib/permissions";

export const dynamic = "force-dynamic";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireUser();
    if (auth.error) return auth.error;
    if (!hasPermission(auth.user, "aiPersonalProvider")) {
      return jsonError("当前账号无权测试个人 AI 渠道", 403, "PERMISSION_DENIED");
    }

    const { id } = await context.params;
    const { result, provider } = await testSavedAiProvider({
      id,
      scope: "USER",
      ownerId: auth.user.id,
    });

    return NextResponse.json({ ...result, provider });
  } catch (err) {
    return handleAiRouteError(err);
  }
}
