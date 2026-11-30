import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { getGenerationHistoryGroup, historyDetailQuery } from "@/lib/ai/history";
import { handleRouteError, jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireUser();
    if (auth.error) return auth.error;
    const { id } = await context.params;
    const { page } = historyDetailQuery.parse(Object.fromEntries(new URL(request.url).searchParams));
    const result = getGenerationHistoryGroup(auth.user.id, id, page);
    if (!result) return jsonError("找不到这组生图记录", 404, "NOT_FOUND");
    return NextResponse.json(result, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    return handleRouteError(err);
  }
}
