import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { handleAiRouteError } from "@/lib/ai/route-schemas";
import { buildGenerationParamsFill } from "@/lib/ai/service";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireUser();
    if (auth.error) return auth.error;

    const { id } = await context.params;
    const data = buildGenerationParamsFill(auth.user, id);
    return NextResponse.json(data);
  } catch (err) {
    return handleAiRouteError(err);
  }
}
