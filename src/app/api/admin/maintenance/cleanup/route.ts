import { NextResponse } from "next/server";
import { getClientIp, logAudit, requireAdmin } from "@/lib/auth";
import { handleRouteError } from "@/lib/http";
import { runRetentionCleanup } from "@/lib/maintenance";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const result = runRetentionCleanup();

    logAudit({
      actorId: auth.user.id,
      action: "admin.maintenance_cleanup",
      detail: { ...result },
      ipAddress: getClientIp(request),
    });

    return NextResponse.json({ result });
  } catch (err) {
    return handleRouteError(err);
  }
}
