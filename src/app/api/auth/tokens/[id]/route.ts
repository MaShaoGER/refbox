import { NextResponse } from "next/server";
import { getClientIp, logAudit, requireUser } from "@/lib/auth";
import { handleRouteError, jsonError } from "@/lib/http";
import { revokeUserPat } from "@/lib/pat";

export const dynamic = "force-dynamic";

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireUser();
    if (auth.error) return auth.error;

    const { id } = await context.params;
    const revoked = revokeUserPat({
      id,
      userId: auth.user.id,
      isAdmin: auth.user.role === "ADMIN",
    });

    if (!revoked) {
      return jsonError("Token 不存在或无权吊销", 404, "NOT_FOUND");
    }

    logAudit({
      actorId: auth.user.id,
      action: "pat.revoke",
      targetType: "pat",
      targetId: id,
      ipAddress: getClientIp(request),
    });

    return NextResponse.json({ ok: true, id });
  } catch (err) {
    return handleRouteError(err);
  }
}
