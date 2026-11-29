import { NextResponse } from "next/server";
import { desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { inviteCodes, users } from "@/db/schema";
import { getClientIp, logAudit, requireAdmin } from "@/lib/auth";
import { generateId, generateInviteCode } from "@/lib/crypto";
import { handleRouteError, jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

const createInviteSchema = z.object({
  code: z
    .string()
    .trim()
    .min(4, "邀请码至少 4 个字符")
    .max(32, "邀请码最多 32 个字符")
    .regex(/^[a-zA-Z0-9_-]+$/, "邀请码仅支持字母、数字、下划线和连字符")
    .optional(),
  maxUses: z.number().int().min(1).max(10000).optional().default(1),
  expiresInDays: z.number().int().min(1).max(3650).nullable().optional(),
  note: z.string().trim().max(200).optional(),
});

export async function GET() {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const db = getDb();
    const rows = db
      .select({
        id: inviteCodes.id,
        code: inviteCodes.code,
        createdBy: inviteCodes.createdBy,
        createdByUsername: users.username,
        maxUses: inviteCodes.maxUses,
        usedCount: inviteCodes.usedCount,
        expiresAt: inviteCodes.expiresAt,
        note: inviteCodes.note,
        isActive: inviteCodes.isActive,
        createdAt: inviteCodes.createdAt,
      })
      .from(inviteCodes)
      .leftJoin(users, eq(inviteCodes.createdBy, users.id))
      .orderBy(desc(inviteCodes.createdAt))
      .all();

    return NextResponse.json({
      items: rows.map((r) => ({
        ...r,
        createdBy: r.createdBy ?? null,
        createdByUsername: r.createdByUsername ?? null,
        expiresAt: r.expiresAt ?? null,
        note: r.note ?? null,
      })),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const body = await request.json();
    const data = createInviteSchema.parse(body);
    const db = getDb();

    const code = (data.code || generateInviteCode(8)).toUpperCase();
    const existing = db
      .select({ id: inviteCodes.id })
      .from(inviteCodes)
      .where(sql`upper(${inviteCodes.code}) = ${code}`)
      .get();
    if (existing) {
      return jsonError("该邀请码已存在", 409, "INVITE_CODE_EXISTS");
    }

    const now = Date.now();
    const expiresAt =
      data.expiresInDays != null
        ? now + data.expiresInDays * 24 * 60 * 60 * 1000
        : null;
    const id = generateId();

    db.insert(inviteCodes)
      .values({
        id,
        code,
        createdBy: auth.user.id,
        maxUses: data.maxUses,
        usedCount: 0,
        expiresAt,
        note: data.note || null,
        isActive: true,
        createdAt: now,
      })
      .run();

    logAudit({
      actorId: auth.user.id,
      action: "admin.invite_create",
      targetType: "invite",
      targetId: id,
      detail: { code, maxUses: data.maxUses, expiresAt },
      ipAddress: getClientIp(request),
    });

    return NextResponse.json(
      {
        invite: {
          id,
          code,
          createdBy: auth.user.id,
          createdByUsername: auth.user.username,
          maxUses: data.maxUses,
          usedCount: 0,
          expiresAt,
          note: data.note || null,
          isActive: true,
          createdAt: now,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    return handleRouteError(err);
  }
}
