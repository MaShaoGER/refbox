import { NextResponse } from "next/server";
import { asc, gt, isNull, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { personalAccessTokens, sessions, users } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { handleRouteError } from "@/lib/http";
import { resolveUserPermissions } from "@/lib/permissions";
import { getDefaultUserPermissions, getGuestPermissions } from "@/lib/settings";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const db = getDb();
    const now = Date.now();
    const userRows = db
      .select()
      .from(users)
      .orderBy(asc(users.createdAt))
      .all();

    const sessionCounts = db
      .select({
        userId: sessions.userId,
        count: sql<number>`count(*)`,
      })
      .from(sessions)
      .where(gt(sessions.expiresAt, now))
      .groupBy(sessions.userId)
      .all();
    const sessionMap = new Map(
      sessionCounts.map((r) => [r.userId, Number(r.count ?? 0)])
    );

    const patCounts = db
      .select({
        userId: personalAccessTokens.userId,
        count: sql<number>`count(*)`,
      })
      .from(personalAccessTokens)
      .where(isNull(personalAccessTokens.revokedAt))
      .groupBy(personalAccessTokens.userId)
      .all();
    const patMap = new Map(
      patCounts.map((r) => [r.userId, Number(r.count ?? 0)])
    );

    return NextResponse.json({
      guestPermissions: getGuestPermissions(),
      defaultUserPermissions: getDefaultUserPermissions(),
      users: userRows.map((u) => ({
        id: u.id,
        username: u.username,
        displayName: u.displayName,
        email: u.email ?? null,
        role: u.role,
        status: u.status,
        dailyQuota: u.dailyQuota,
        permissions: resolveUserPermissions(u.role, u.permissionsJson),
        activeSessionCount: sessionMap.get(u.id) ?? 0,
        activePatCount: patMap.get(u.id) ?? 0,
        lastLoginAt: u.lastLoginAt ?? null,
      })),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
