import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { inviteCodes, users } from "@/db/schema";
import { getClientIp, logAudit, requireAdmin } from "@/lib/auth";
import { handleRouteError, jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

const updateInviteSchema = z.object({
  isActive: z.boolean().optional(),
  maxUses: z.number().int().min(1).max(10000).optional(),
  note: z.string().trim().max(200).nullable().optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const { id } = await context.params;
    const db = getDb();
    const existing = db
      .select()
      .from(inviteCodes)
      .where(eq(inviteCodes.id, id))
      .get();
    if (!existing) {
      return jsonError("邀请码不存在", 404, "INVITE_NOT_FOUND");
    }

    const body = await request.json();
    const data = updateInviteSchema.parse(body);

    const updates: Partial<typeof inviteCodes.$inferInsert> = {};
    if (data.isActive !== undefined) updates.isActive = data.isActive;
    if (data.maxUses !== undefined) updates.maxUses = data.maxUses;
    if (data.note !== undefined) updates.note = data.note || null;

    if (Object.keys(updates).length > 0) {
      db.update(inviteCodes).set(updates).where(eq(inviteCodes.id, id)).run();
    }

    const updated = db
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
      .where(eq(inviteCodes.id, id))
      .get();

    logAudit({
      actorId: auth.user.id,
      action: "admin.invite_update",
      targetType: "invite",
      targetId: id,
      detail: data as Record<string, unknown>,
      ipAddress: getClientIp(request),
    });

    return NextResponse.json({
      invite: updated
        ? {
            ...updated,
            createdBy: updated.createdBy ?? null,
            createdByUsername: updated.createdByUsername ?? null,
            expiresAt: updated.expiresAt ?? null,
            note: updated.note ?? null,
          }
        : null,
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
    const existing = db
      .select()
      .from(inviteCodes)
      .where(eq(inviteCodes.id, id))
      .get();
    if (!existing) {
      return jsonError("邀请码不存在", 404, "INVITE_NOT_FOUND");
    }

    db.delete(inviteCodes).where(eq(inviteCodes.id, id)).run();

    logAudit({
      actorId: auth.user.id,
      action: "admin.invite_delete",
      targetType: "invite",
      targetId: id,
      detail: { code: existing.code },
      ipAddress: getClientIp(request),
    });

    return NextResponse.json({ ok: true, id });
  } catch (err) {
    return handleRouteError(err);
  }
}
