import { NextResponse } from "next/server";
import { getClientIp, logAudit, requireAdmin } from "@/lib/auth";
import { handleRouteError, jsonError } from "@/lib/http";
import { testSavedStorageSource } from "@/lib/storage/service";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const { id } = await context.params;

    let tested;
    try {
      tested = await testSavedStorageSource(id);
    } catch (err) {
      if (err instanceof Error && err.message === "NOT_FOUND") {
        return jsonError("存储源不存在", 404, "NOT_FOUND");
      }
      throw err;
    }

    logAudit({
      actorId: auth.user.id,
      action: "admin.storage.test",
      targetType: "storage_source",
      targetId: id,
      detail: {
        ok: tested.result.ok,
        latencyMs: tested.result.latencyMs,
        message: tested.result.message,
      },
      ipAddress: getClientIp(request),
    });

    return NextResponse.json({
      ok: tested.result.ok,
      message: tested.result.message,
      latencyMs: tested.result.latencyMs,
      source: tested.source,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
