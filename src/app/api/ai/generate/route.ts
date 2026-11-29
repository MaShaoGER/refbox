import { NextResponse } from "next/server";
import { withOperationLimit } from "@/lib/http";
import { getClientIp, requireUser } from "@/lib/auth";
import { generateJobSchema, handleAiRouteError } from "@/lib/ai/route-schemas";
import { runGenerationJob } from "@/lib/ai/service";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const auth = await requireUser();
    if (auth.error) return auth.error;

    const user = auth.user;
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
}
