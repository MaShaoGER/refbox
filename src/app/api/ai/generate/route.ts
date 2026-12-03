import { NextResponse } from "next/server";
import { jsonError, withOperationLimit } from "@/lib/http";
import { getClientIp, requireUser } from "@/lib/auth";
import { generateJobSchema, handleAiRouteError } from "@/lib/ai/route-schemas";
import { runGenerationJob, startGenerationJob } from "@/lib/ai/service";
import { hasPermission } from "@/lib/permissions";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const auth = await requireUser();
    if (auth.error) return auth.error;

    const user = auth.user;
    if (!hasPermission(user, "aiGenerate")) {
      return jsonError("当前账号无权调用 AI 生图", 403, "PERMISSION_DENIED");
    }
    const body = await request.json();
    const parsed = generateJobSchema.parse(body);
    const ipAddress = getClientIp(request);

    if (parsed.async) {
      const result = await startGenerationJob({
        user,
        input: parsed,
        ipAddress,
      });
      return NextResponse.json(result, { status: 202 });
    }

    const result = await withOperationLimit("ai", () => runGenerationJob({
      user,
      input: parsed,
      ipAddress,
    }));

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return handleAiRouteError(err);
  }
}
