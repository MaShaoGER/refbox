import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { and, eq, gt } from "drizzle-orm";
import { getDb } from "@/db";
import { auditLogs, sessions, users } from "@/db/schema";
import { generateId, generateToken, sha256Hex } from "@/lib/crypto";
import { resolveUserPermissions } from "@/lib/permissions";
import type { SafeUser } from "@/types/api";

export const SESSION_COOKIE_NAME = "refbox_session";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export function toSafeUser(row: typeof users.$inferSelect): SafeUser {
  return {
    id: row.id,
    username: row.username,
    email: row.email ?? null,
    displayName: row.displayName,
    role: row.role,
    status: row.status,
    dailyQuota: row.dailyQuota,
    permissions: resolveUserPermissions(row.role, row.permissionsJson),
    avatarUrl: row.avatarUrl ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    lastLoginAt: row.lastLoginAt ?? null,
  };
}

export function getClientIp(request?: Request): string | null {
  if (!request) return null;
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0]?.trim() || null;
  }
  return request.headers.get("x-real-ip")?.trim() || null;
}

export function shouldUseSecureCookie(request?: Request): boolean {
  if (process.env.REFBOX_COOKIE_SECURE === "true") {
    return true;
  }
  if (process.env.REFBOX_COOKIE_SECURE === "false") {
    return false;
  }
  if (process.env.NODE_ENV === "production") {
    return true;
  }
  if (request) {
    const proto = request.headers.get("x-forwarded-proto");
    if (proto) {
      return proto.split(",")[0]?.trim().toLowerCase() === "https";
    }
    try {
      return new URL(request.url).protocol === "https:";
    } catch {
      return false;
    }
  }
  return false;
}

export function createSession(
  userId: string,
  request?: Request
): { token: string; expiresAt: number } {
  const db = getDb();
  const token = generateToken(32);
  const tokenHash = sha256Hex(token);
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;

  db.insert(sessions)
    .values({
      id: generateId(),
      userId,
      tokenHash,
      userAgent: request?.headers.get("user-agent")?.slice(0, 256) ?? null,
      ipAddress: getClientIp(request),
      expiresAt,
      createdAt: now,
    })
    .run();

  db.update(users)
    .set({ lastLoginAt: now, updatedAt: now })
    .where(eq(users.id, userId))
    .run();

  return { token, expiresAt };
}

export function setSessionCookie(
  response: NextResponse,
  token: string,
  expiresAt: number,
  request?: Request
): void {
  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: shouldUseSecureCookie(request),
    path: "/",
    expires: new Date(expiresAt),
  });
}

export function clearSessionCookie(
  response: NextResponse,
  request?: Request
): void {
  response.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: shouldUseSecureCookie(request),
    path: "/",
    maxAge: 0,
  });
}

export async function revokeCurrentSession(): Promise<void> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return;
  const db = getDb();
  db.delete(sessions)
    .where(eq(sessions.tokenHash, sha256Hex(token)))
    .run();
}

export async function getCurrentUser(): Promise<SafeUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;

  const db = getDb();
  const tokenHash = sha256Hex(token);
  const now = Date.now();

  const row = db
    .select({
      user: users,
      sessionId: sessions.id,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, now)))
    .get();

  if (!row) return null;
  if (row.user.status !== "ACTIVE") {
    return null;
  }

  return toSafeUser(row.user);
}

export async function requireUser(): Promise<
  { user: SafeUser; error?: never } | { user?: never; error: NextResponse }
> {
  const user = await getCurrentUser();
  if (!user) {
    return {
      error: NextResponse.json(
        { error: "请先登录", code: "UNAUTHORIZED" },
        { status: 401 }
      ),
    };
  }
  return { user };
}

export async function requireAdmin(): Promise<
  { user: SafeUser; error?: never } | { user?: never; error: NextResponse }
> {
  const auth = await requireUser();
  if (auth.error) return auth;
  if (auth.user.role !== "ADMIN") {
    return {
      error: NextResponse.json(
        { error: "仅管理员可执行此操作", code: "FORBIDDEN" },
        { status: 403 }
      ),
    };
  }
  return { user: auth.user };
}

export function logAudit(params: {
  actorId?: string | null;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  detail?: Record<string, unknown> | null;
  ipAddress?: string | null;
}): void {
  try {
    const db = getDb();
    db.insert(auditLogs)
      .values({
        id: generateId(),
        actorId: params.actorId ?? null,
        action: params.action,
        targetType: params.targetType ?? null,
        targetId: params.targetId ?? null,
        detailJson: params.detail ? JSON.stringify(params.detail) : null,
        ipAddress: params.ipAddress ?? null,
        createdAt: Date.now(),
      })
      .run();
  } catch (err) {
    console.error("[RefBox] Failed to write audit log:", err);
  }
}
