import { NextResponse } from "next/server";
import { jsonError, withOperationLimit } from "@/lib/http";
import { getClientIp } from "@/lib/auth";
import { generateJobSchema, handleAiRouteError } from "@/lib/ai/route-schemas";
import { runGenerationJob } from "@/lib/ai/service";
import { requirePatAuth } from "@/lib/pat";
import { hasPermission } from "@/lib/permissions";
import { withV1ApiLogging } from "@/lib/runtime-logs";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return withV1ApiLogging(request, async () => {
    try {
      const auth = await requirePatAuth(request, "ai:generate");
      if (auth.error) return auth.error;

      const user = auth.user;
      if (!hasPermission(user, "aiGenerate")) {
        return jsonError("当前账号无权调用 AI 生图", 403, "PERMISSION_DENIED");
      }
      const body = await request.json();
      const parsed = generateJobSchema.parse(body);

      const result = await withOperationLimit("ai", () => runGenerationJob({
        user,
        input: parsed,
        ipAddress: getClientIp(request),
      }));

      return NextResponse.json(result, { status: 201 });
    } catch (err) {
      return handleAiRouteError(err);
    }
  });
}
