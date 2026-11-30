import { NextResponse } from "next/server";
import { desc, eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import {
  auditLogs,
  inviteCodes,
  mediaAssets,
  prompts,
  users,
} from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { handleRouteError } from "@/lib/http";
import { getPublicSiteSettings } from "@/lib/settings";
import type { AuditLogDTO, PromptCategory } from "@/types/api";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const db = getDb();
    const now = Date.now();

    const userStats = db
      .select({
        total: sql<number>`count(*)`,
        active: sql<number>`sum(case when ${users.status} = 'ACTIVE' then 1 else 0 end)`,
      })
      .from(users)
      .get();

    const promptStats = db
      .select({
        total: sql<number>`count(*)`,
        pub: sql<number>`sum(case when ${prompts.visibility} = 'PUBLIC' then 1 else 0 end)`,
        authOnly: sql<number>`sum(case when ${prompts.visibility} = 'AUTH_ONLY' then 1 else 0 end)`,
        priv: sql<number>`sum(case when ${prompts.visibility} = 'PRIVATE' then 1 else 0 end)`,
        copies: sql<number>`coalesce(sum(${prompts.copyCount}), 0)`,
      })
      .from(prompts)
      .get();

    const catRows = db
      .select({
        category: prompts.category,
        count: sql<number>`count(*)`,
      })
      .from(prompts)
      .groupBy(prompts.category)
      .all();

    const categoryBreakdown: Record<PromptCategory, number> = Object.assign(Object.create(null), {
      POSE: 0,
      OUTFIT: 0,
      SUBJECT: 0,
      EXPRESSION: 0,
      HAIR: 0,
      SCENE: 0,
      FULL: 0,
    });
    for (const r of catRows) {
      categoryBreakdown[r.category] = Number(r.count ?? 0);
    }

    const mediaStats = db
      .select({
        total: sql<number>`count(*)`,
        bytes: sql<number>`coalesce(sum(${mediaAssets.sizeBytes}), 0)`,
      })
      .from(mediaAssets)
      .get();

    const activeInviteStats = db
      .select({
        count: sql<number>`count(*)`,
      })
      .from(inviteCodes)
      .where(
        sql`${inviteCodes.isActive} = 1 AND ${inviteCodes.usedCount} < ${inviteCodes.maxUses} AND (${inviteCodes.expiresAt} IS NULL OR ${inviteCodes.expiresAt} > ${now})`
      )
      .get();

    const auditRows = db
      .select({
        id: auditLogs.id,
        actorId: auditLogs.actorId,
        actorUsername: users.username,
        actorDisplayName: users.displayName,
        action: auditLogs.action,
        targetType: auditLogs.targetType,
        targetId: auditLogs.targetId,
        detailJson: auditLogs.detailJson,
        ipAddress: auditLogs.ipAddress,
        createdAt: auditLogs.createdAt,
      })
      .from(auditLogs)
      .leftJoin(users, eq(auditLogs.actorId, users.id))
      .orderBy(desc(auditLogs.createdAt))
      .limit(20)
      .all();

    const recentAudits: AuditLogDTO[] = auditRows.map((a) => {
      let detail: Record<string, unknown> | null = null;
      if (a.detailJson) {
        try {
          detail = JSON.parse(a.detailJson) as Record<string, unknown>;
        } catch {
          detail = null;
        }
      }
      return {
        id: a.id,
        actorId: a.actorId ?? null,
        actorUsername: a.actorUsername ?? null,
        actorDisplayName: a.actorDisplayName ?? null,
        action: a.action,
        targetType: a.targetType ?? null,
        targetId: a.targetId ?? null,
        detail,
        ipAddress: a.ipAddress ?? null,
        createdAt: a.createdAt,
      };
    });

    return NextResponse.json({
      stats: {
        totalUsers: Number(userStats?.total ?? 0),
        activeUsers: Number(userStats?.active ?? 0),
        totalPrompts: Number(promptStats?.total ?? 0),
        publicPrompts: Number(promptStats?.pub ?? 0),
        authOnlyPrompts: Number(promptStats?.authOnly ?? 0),
        privatePrompts: Number(promptStats?.priv ?? 0),
        totalMedia: Number(mediaStats?.total ?? 0),
        totalMediaBytes: Number(mediaStats?.bytes ?? 0),
        activeInvites: Number(activeInviteStats?.count ?? 0),
        totalCopies: Number(promptStats?.copies ?? 0),
      },
      categoryBreakdown,
      recentAudits,
      site: getPublicSiteSettings(),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
