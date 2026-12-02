import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { jsonError } from "@/lib/http";
import {
  handleAiRouteError,
  testAiProviderSchema,
} from "@/lib/ai/route-schemas";
import { testAdHocAiProvider } from "@/lib/ai/service";
import { hasPermission } from "@/lib/permissions";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const auth = await requireUser();
    if (auth.error) return auth.error;
    if (!hasPermission(auth.user, "aiPersonalProvider")) {
      return jsonError("当前账号无权测试个人 AI 渠道", 403, "PERMISSION_DENIED");
    }

    const body = await request.json();
    const parsed = testAiProviderSchema.parse(body);

    const result = await testAdHocAiProvider({
      scope: "USER",
      ownerId: auth.user.id,
      input: parsed,
    });

    return NextResponse.json(result);
  } catch (err) {
    return handleAiRouteError(err);
  }
}
