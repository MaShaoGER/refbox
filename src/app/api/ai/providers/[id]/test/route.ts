import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { handleAiRouteError } from "@/lib/ai/route-schemas";
import { testSavedAiProvider } from "@/lib/ai/service";

export const dynamic = "force-dynamic";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireUser();
    if (auth.error) return auth.error;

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
