import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { handleRouteError, jsonError } from "@/lib/http";
import { getBackgroundTask } from "@/lib/runtime-logs";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const { id } = await context.params;
    const task = getBackgroundTask(id);
    if (!task) {
      return jsonError("后台任务不存在", 404, "NOT_FOUND");
    }
    return NextResponse.json({ task });
  } catch (err) {
    return handleRouteError(err);
  }
}
