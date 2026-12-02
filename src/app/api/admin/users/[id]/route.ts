import { NextResponse } from "next/server";
import { and, eq, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { prompts, sessions, users } from "@/db/schema";
import { getClientIp, logAudit, requireAdmin, toSafeUser } from "@/lib/auth";
import { hashPassword } from "@/lib/crypto";
import { handleRouteError, jsonError } from "@/lib/http";
import {
  normalizePermissionsPatch,
  resolveUserPermissions,
} from "@/lib/permissions";

export const dynamic = "force-dynamic";

const updateUserSchema = z.object({
  displayName: z.string().trim().min(1).max(64).optional(),
  email: z
    .union([z.string().trim().email("邮箱格式不正确"), z.literal(""), z.null()])
    .optional(),
  role: z.enum(["ADMIN", "USER"]).optional(),
  status: z.enum(["ACTIVE", "DISABLED"]).optional(),
  dailyQuota: z.number().int().min(-1).max(100000).optional(),
  newPassword: z.string().min(12, "新密码至少 12 位").max(128).optional(),
  permissions: z
    .object({
      browsePublic: z.boolean().optional(),
      browseAuthOnly: z.boolean().optional(),
      viewNsfw: z.boolean().optional(),
      createPrivate: z.boolean().optional(),
      publishAuthOnly: z.boolean().optional(),
      publishPublic: z.boolean().optional(),
      batchImport: z.boolean().optional(),
      aiSharedProvider: z.boolean().optional(),
      aiPersonalProvider: z.boolean().optional(),
      aiGenerate: z.boolean().optional(),
      aiAssist: z.boolean().optional(),
      patManage: z.boolean().optional(),
    })
    .optional(),
});

function countActiveAdminsExcluding(excludeUserId: string): number {
  const db = getDb();
  const row = db
    .select({ count: sql<number>`count(*)` })
    .from(users)
    .where(
      and(
        eq(users.role, "ADMIN"),
        eq(users.status, "ACTIVE"),
        ne(users.id, excludeUserId)
      )
    )
    .get();
  return Number(row?.count ?? 0);
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const { id } = await context.params;
    const db = getDb();
    const target = db.select().from(users).where(eq(users.id, id)).get();
    if (!target) {
      return jsonError("用户不存在", 404, "USER_NOT_FOUND");
    }

    const body = await request.json();
    const data = updateUserSchema.parse(body);

    const isSelf = id === auth.user.id;
    if (isSelf && data.status === "DISABLED") {
      return jsonError("不能禁用当前登录的管理员账号", 400, "CANNOT_DISABLE_SELF");
    }
    if (isSelf && data.role === "USER") {
      return jsonError("不能降级当前登录的管理员角色", 400, "CANNOT_DEMOTE_SELF");
    }

    const nextRole = data.role ?? target.role;
    const nextStatus = data.status ?? target.status;
    if (
      target.role === "ADMIN" &&
      target.status === "ACTIVE" &&
      (nextRole !== "ADMIN" || nextStatus !== "ACTIVE")
    ) {
      if (countActiveAdminsExcluding(id) === 0) {
        return jsonError(
          "系统至少需要保留一名启用状态的管理员",
          400,
          "LAST_ADMIN_PROTECTED"
        );
      }
    }

    const updates: Partial<typeof users.$inferInsert> = {
      updatedAt: Date.now(),
    };

    if (data.displayName !== undefined) updates.displayName = data.displayName;
    if (data.role !== undefined) updates.role = data.role;
    if (data.status !== undefined) updates.status = data.status;
    if (data.dailyQuota !== undefined) updates.dailyQuota = data.dailyQuota;
    if (data.permissions !== undefined && nextRole !== "ADMIN") {
      const currentPerms = resolveUserPermissions(target.role, target.permissionsJson);
      const nextPerms = normalizePermissionsPatch(currentPerms, data.permissions);
      updates.permissionsJson = JSON.stringify(nextPerms);
    }

    if (data.email !== undefined) {
      const email =
        data.email && data.email.trim() ? data.email.trim().toLowerCase() : null;
      if (email) {
        const conflict = db
          .select({ id: users.id })
          .from(users)
          .where(and(sql`lower(${users.email}) = ${email}`, ne(users.id, id)))
          .get();
        if (conflict) {
          return jsonError("该邮箱已被其他账号使用", 409, "EMAIL_EXISTS");
        }
      }
      updates.email = email;
    }

    if (data.newPassword) {
      updates.passwordHash = await hashPassword(data.newPassword);
    }

    db.update(users).set(updates).where(eq(users.id, id)).run();

    // Immediately invalidate sessions when disabling an account
    if (data.status === "DISABLED") {
      db.delete(sessions).where(eq(sessions.userId, id)).run();
    }

    const updated = db.select().from(users).where(eq(users.id, id)).get();
    const promptCountRow = db
      .select({ count: sql<number>`count(*)` })
      .from(prompts)
      .where(eq(prompts.authorId, id))
      .get();

    logAudit({
      actorId: auth.user.id,
      action: "admin.user_update",
      targetType: "user",
      targetId: id,
      detail: {
        role: nextRole,
        status: nextStatus,
        dailyQuota: data.dailyQuota,
        permissionsUpdated: Boolean(data.permissions),
        passwordReset: Boolean(data.newPassword),
      },
      ipAddress: getClientIp(request),
    });

    return NextResponse.json({
      user: updated
        ? {
            ...toSafeUser(updated),
            promptCount: Number(promptCountRow?.count ?? 0),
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
    if (id === auth.user.id) {
      return jsonError("不能删除当前登录的管理员账号", 400, "CANNOT_DELETE_SELF");
    }

    const db = getDb();
    const target = db.select().from(users).where(eq(users.id, id)).get();
    if (!target) {
      return jsonError("用户不存在", 404, "USER_NOT_FOUND");
    }

    if (
      target.role === "ADMIN" &&
      target.status === "ACTIVE" &&
      countActiveAdminsExcluding(id) === 0
    ) {
      return jsonError(
        "系统至少需要保留一名启用状态的管理员",
        400,
        "LAST_ADMIN_PROTECTED"
      );
    }

    db.delete(users).where(eq(users.id, id)).run();

    logAudit({
      actorId: auth.user.id,
      action: "admin.user_delete",
      targetType: "user",
      targetId: id,
      detail: { username: target.username },
      ipAddress: getClientIp(request),
    });

    return NextResponse.json({ ok: true, id });
  } catch (err) {
    return handleRouteError(err);
  }
}
