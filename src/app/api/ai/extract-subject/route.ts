import { NextResponse } from "next/server";
import { withOperationLimit } from "@/lib/http";
import { requireUser } from "@/lib/auth";
import { extractSubjectSchema, handleAiRouteError } from "@/lib/ai/route-schemas";
import { runSubjectExtract } from "@/lib/ai/service";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const auth = await requireUser();
    if (auth.error) return auth.error;

    const user = auth.user;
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
