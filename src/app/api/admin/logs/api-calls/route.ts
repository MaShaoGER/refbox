import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { handleRouteError } from "@/lib/http";
import { listApiCallLogs } from "@/lib/runtime-logs";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const url = new URL(request.url);
    const page = Number(url.searchParams.get("page") || "1") || 1;
    const pageSize = Number(url.searchParams.get("pageSize") || "25") || 25;
    const statusGroup = url.searchParams.get("statusGroup") ?? undefined;
    const pathPrefix = url.searchParams.get("pathPrefix") ?? undefined;
    const q = url.searchParams.get("q") ?? undefined;
    const fromRaw = url.searchParams.get("from");
    const untilRaw = url.searchParams.get("until");
    const from = fromRaw ? Number(fromRaw) : undefined;
    const until = untilRaw ? Number(untilRaw) : undefined;

    const result = listApiCallLogs({
      page,
      pageSize,
      statusGroup,
      pathPrefix,
      q,
      from: Number.isFinite(from) ? from : undefined,
      until: Number.isFinite(until) ? until : undefined,
    });
    return NextResponse.json(result);
  } catch (err) {
    return handleRouteError(err);
  }
}
