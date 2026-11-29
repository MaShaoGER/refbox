import { NextResponse } from "next/server";
import {
  clearSessionCookie,
  getClientIp,
  getCurrentUser,
  logAudit,
  revokeCurrentSession,
} from "@/lib/auth";
import { handleRouteError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();
    await revokeCurrentSession();
    if (user) {
      logAudit({
        actorId: user.id,
        action: "auth.logout",
        targetType: "user",
        targetId: user.id,
        ipAddress: getClientIp(request),
      });
    }
    const response = NextResponse.json({ ok: true });
    clearSessionCookie(response, request);
    return response;
  } catch (err) {
    return handleRouteError(err);
  }
}
