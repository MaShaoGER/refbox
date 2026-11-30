import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { generationHistoryQuery, listGenerationHistory } from "@/lib/ai/history";
import { handleRouteError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const auth = await requireUser();
    if (auth.error) return auth.error;
    const query = generationHistoryQuery.parse(Object.fromEntries(new URL(request.url).searchParams));
    return NextResponse.json(listGenerationHistory(auth.user.id, query), {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
