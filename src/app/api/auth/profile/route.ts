import { NextResponse } from "next/server";
import { and, eq, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import {
  getClientIp,
  logAudit,
  requireUser,
  toSafeUser,
} from "@/lib/auth";
import { hashPassword, verifyPassword } from "@/lib/crypto";
import { handleRouteError, jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

const updateProfileSchema = z.object({
  displayName: z.string().trim().min(1, "昵称不能为空").max(64).optional(),
  email: z
    .union([z.string().trim().email("邮箱格式不正确"), z.literal(""), z.null()])
    .optional(),
  currentPassword: z.string().min(1).optional(),
  newPassword: z.string().min(12, "新密码至少 12 位").max(128).optional(),
});

export async function PATCH(request: Request) {
  try {
    const auth = await requireUser();
    if (auth.error) return auth.error;

    const body = await request.json();
    const data = updateProfileSchema.parse(body);
    const db = getDb();

    const userRow = db
      .select()
      .from(users)
      .where(eq(users.id, auth.user.id))
      .get();
    if (!userRow) {
      return jsonError("用户不存在", 404, "USER_NOT_FOUND");
    }

    const updates: Partial<typeof users.$inferInsert> = {
      updatedAt: Date.now(),
    };

    if (data.displayName !== undefined) {
      updates.displayName = data.displayName;
    }

    if (data.email !== undefined) {
      const normalizedEmail =
        data.email && data.email.trim() ? data.email.trim().toLowerCase() : null;
      if (normalizedEmail) {
        const conflict = db
          .select({ id: users.id })
          .from(users)
          .where(
            and(
              sql`lower(${users.email}) = ${normalizedEmail}`,
              ne(users.id, auth.user.id)
            )
          )
          .get();
        if (conflict) {
          return jsonError("该邮箱已被其他账号使用", 409, "EMAIL_EXISTS");
        }
      }
      updates.email = normalizedEmail;
    }

    if (data.newPassword) {
      if (!data.currentPassword) {
        return jsonError("修改密码需提供当前密码", 400, "CURRENT_PASSWORD_REQUIRED");
      }
      const valid = await verifyPassword(
        data.currentPassword,
        userRow.passwordHash
      );
      if (!valid) {
        return jsonError("当前密码不正确", 400, "INVALID_CURRENT_PASSWORD");
      }
      updates.passwordHash = await hashPassword(data.newPassword);
    }

    db.update(users).set(updates).where(eq(users.id, auth.user.id)).run();
    const updated = db
      .select()
      .from(users)
      .where(eq(users.id, auth.user.id))
      .get();

    logAudit({
      actorId: auth.user.id,
      action: "auth.profile_update",
      targetType: "user",
      targetId: auth.user.id,
      detail: {
        passwordChanged: Boolean(data.newPassword),
      },
      ipAddress: getClientIp(request),
    });

    return NextResponse.json({
      user: updated ? toSafeUser(updated) : auth.user,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
