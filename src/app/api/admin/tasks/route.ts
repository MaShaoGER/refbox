import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { handleRouteError } from "@/lib/http";
import { listBackgroundTasks } from "@/lib/runtime-logs";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const url = new URL(request.url);
    const kind = url.searchParams.get("kind") ?? undefined;
    const status = url.searchParams.get("status") ?? undefined;
    const activeOnly = url.searchParams.get("activeOnly") === "1" || url.searchParams.get("activeOnly") === "true";
    const page = Number(url.searchParams.get("page") || "1") || 1;
    const pageSize = Number(url.searchParams.get("pageSize") || "25") || 25;

    const result = listBackgroundTasks({
      kind,
      status,
      activeOnly,
      page,
      pageSize,
    });
    return NextResponse.json(result);
  } catch (err) {
    return handleRouteError(err);
  }
}
