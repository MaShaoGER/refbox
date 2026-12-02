import { NextResponse } from "next/server";
import { and, desc, eq, gt, ne } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { sessions, users } from "@/db/schema";
import {
  getClientIp,
  logAudit,
  requireAdmin,
  SESSION_COOKIE_NAME,
} from "@/lib/auth";
import { sha256Hex } from "@/lib/crypto";
import { handleRouteError, jsonError } from "@/lib/http";
import { listUserPats, revokeUserPat } from "@/lib/pat";
import { cookies } from "next/headers";

export const dynamic = "force-dynamic";

const revokeAccessSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("session"),
    sessionId: z.string().trim().min(1),
  }),
  z.object({
    type: z.literal("all_sessions"),
  }),
  z.object({
    type: z.literal("pat"),
    tokenId: z.string().trim().min(1),
  }),
]);

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const { id } = await context.params;
    const db = getDb();
    const target = db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, id))
      .get();
    if (!target) {
      return jsonError("用户不存在", 404, "USER_NOT_FOUND");
    }

    const now = Date.now();
    const activeSessions = db
      .select({
        id: sessions.id,
        userAgent: sessions.userAgent,
        ipAddress: sessions.ipAddress,
        createdAt: sessions.createdAt,
        expiresAt: sessions.expiresAt,
      })
      .from(sessions)
      .where(and(eq(sessions.userId, id), gt(sessions.expiresAt, now)))
      .orderBy(desc(sessions.createdAt))
      .all();

    const tokens = listUserPats(id);

    return NextResponse.json({
      userId: id,
      sessions: activeSessions,
      tokens,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const { id } = await context.params;
    const db = getDb();
    const target = db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, id))
      .get();
    if (!target) {
      return jsonError("用户不存在", 404, "USER_NOT_FOUND");
    }

    const body = await request.json();
    const data = revokeAccessSchema.parse(body);

    const cookieStore = await cookies();
    const currentRawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    const currentSessionHash = currentRawToken ? sha256Hex(currentRawToken) : null;

    if (data.type === "session") {
      const targetSession = db
        .select({ id: sessions.id, tokenHash: sessions.tokenHash })
        .from(sessions)
        .where(and(eq(sessions.id, data.sessionId), eq(sessions.userId, id)))
        .get();
      if (!targetSession) {
        return jsonError("会话不存在", 404, "SESSION_NOT_FOUND");
      }
      if (currentSessionHash && targetSession.tokenHash === currentSessionHash) {
        return jsonError("不能强制注销当前正在使用的管理员会话", 400, "CANNOT_REVOKE_CURRENT_SESSION");
      }
      db.delete(sessions).where(eq(sessions.id, data.sessionId)).run();
      logAudit({
        actorId: auth.user.id,
        action: "admin.session_revoke",
        targetType: "session",
        targetId: data.sessionId,
        detail: { userId: id },
        ipAddress: getClientIp(request),
      });
      return NextResponse.json({ ok: true, revoked: "session", sessionId: data.sessionId });
    }

    if (data.type === "all_sessions") {
      if (id === auth.user.id && currentSessionHash) {
        db.delete(sessions)
          .where(and(eq(sessions.userId, id), ne(sessions.tokenHash, currentSessionHash)))
          .run();
      } else {
        db.delete(sessions).where(eq(sessions.userId, id)).run();
      }
      logAudit({
        actorId: auth.user.id,
        action: "admin.sessions_revoke_all",
        targetType: "user",
        targetId: id,
        detail: { excludedCurrent: id === auth.user.id },
        ipAddress: getClientIp(request),
      });
      return NextResponse.json({ ok: true, revoked: "all_sessions" });
    }

    const revoked = revokeUserPat({
      id: data.tokenId,
      userId: id,
      isAdmin: true,
    });
    if (!revoked) {
      return jsonError("Token 不存在", 404, "PAT_NOT_FOUND");
    }
    logAudit({
      actorId: auth.user.id,
      action: "admin.pat_revoke",
      targetType: "pat",
      targetId: data.tokenId,
      detail: { userId: id },
      ipAddress: getClientIp(request),
    });
    return NextResponse.json({ ok: true, revoked: "pat", tokenId: data.tokenId });
  } catch (err) {
    return handleRouteError(err);
  }
}
