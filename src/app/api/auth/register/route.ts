import { NextResponse } from "next/server";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, getSqlite } from "@/db";
import { users } from "@/db/schema";
import {
  createSession,
  getClientIp,
  logAudit,
  setSessionCookie,
  toSafeUser,
} from "@/lib/auth";
import { generateId, hashPassword } from "@/lib/crypto";
import { handleRouteError, jsonError } from "@/lib/http";
import {
  getDefaultUserPermissions,
  getPublicSiteSettings,
  isInitialized,
} from "@/lib/settings";

export const dynamic = "force-dynamic";

const registerSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3, "用户名至少 3 个字符")
    .max(32, "用户名最多 32 个字符")
    .regex(/^[a-zA-Z0-9_-]+$/, "用户名仅支持字母、数字、下划线和连字符"),
  password: z
    .string()
    .min(12, "密码至少 12 位")
    .max(128, "密码最长 128 位"),
  displayName: z.string().trim().max(64).optional(),
  email: z
    .union([z.string().trim().email("邮箱格式不正确"), z.literal("")])
    .optional(),
  inviteCode: z.string().trim().max(64).optional(),
});

export async function POST(request: Request) {
  try {
    if (!isInitialized()) {
      return jsonError("系统尚未完成初始化", 400, "NOT_INITIALIZED");
    }

    const site = getPublicSiteSettings();
    if (site.registrationMode === "ADMIN_ONLY") {
      return jsonError(
        "当前站点未开放自主注册，请联系管理员开号",
        403,
        "REGISTRATION_CLOSED"
      );
    }

    const body = await request.json();
    const data = registerSchema.parse(body);

    if (site.registrationMode === "INVITE_ONLY" && !data.inviteCode) {
      return jsonError("当前站点需要有效的邀请码才能注册", 400, "INVITE_REQUIRED");
    }

    const passwordHash = await hashPassword(data.password);
    const db = getDb();
    const sqlite = getSqlite();

    const userId = generateId();
    const now = Date.now();
    const email = data.email ? data.email.toLowerCase() : null;
    const displayName = data.displayName || data.username;

    type TxResult =
      | { ok: true; inviteId: string | null }
      | { ok: false; status: number; code: string; error: string };

    const tx = sqlite.transaction((): TxResult => {
      const existingUsername = db
        .select({ id: users.id })
        .from(users)
        .where(sql`lower(${users.username}) = ${data.username.toLowerCase()}`)
        .get();
      if (existingUsername) {
        return {
          ok: false,
          status: 409,
          code: "USERNAME_EXISTS",
          error: "该用户名已被使用",
        };
      }

      if (email) {
        const existingEmail = db
          .select({ id: users.id })
          .from(users)
          .where(sql`lower(${users.email}) = ${email}`)
          .get();
        if (existingEmail) {
          return {
            ok: false,
            status: 409,
            code: "EMAIL_EXISTS",
            error: "该邮箱已被注册",
          };
        }
      }

      let consumedInviteId: string | null = null;
      if (site.registrationMode === "INVITE_ONLY") {
        const codeNormalized = (data.inviteCode || "").trim();
        const inviteRow = sqlite
          .prepare(
            `SELECT id, max_uses, used_count, expires_at, is_active
             FROM invite_codes
             WHERE upper(code) = upper(?)`
          )
          .get(codeNormalized) as
          | {
              id: string;
              max_uses: number;
              used_count: number;
              expires_at: number | null;
              is_active: number;
            }
          | undefined;

        if (!inviteRow || inviteRow.is_active !== 1) {
          return {
            ok: false,
            status: 400,
            code: "INVITE_INVALID",
            error: "邀请码无效或已停用",
          };
        }
        if (inviteRow.expires_at && inviteRow.expires_at <= now) {
          return {
            ok: false,
            status: 400,
            code: "INVITE_EXPIRED",
            error: "邀请码已过期",
          };
        }
        if (inviteRow.used_count >= inviteRow.max_uses) {
          return {
            ok: false,
            status: 400,
            code: "INVITE_EXHAUSTED",
            error: "邀请码已达到最大使用次数",
          };
        }

        const updateRes = sqlite
          .prepare(
            `UPDATE invite_codes
             SET used_count = used_count + 1
             WHERE id = ? AND is_active = 1 AND used_count < max_uses`
          )
          .run(inviteRow.id);
        if (updateRes.changes !== 1) {
          return {
            ok: false,
            status: 400,
            code: "INVITE_EXHAUSTED",
            error: "邀请码已被使用完毕",
          };
        }
        consumedInviteId = inviteRow.id;
      }

      const defaultPermissionsJson = JSON.stringify(getDefaultUserPermissions());
      db.insert(users)
        .values({
          id: userId,
          username: data.username,
          email,
          displayName,
          passwordHash,
          role: "USER",
          status: "ACTIVE",
          dailyQuota: 0,
          permissionsJson: defaultPermissionsJson,
          avatarUrl: null,
          createdAt: now,
          updatedAt: now,
          lastLoginAt: now,
        })
        .run();

      return { ok: true, inviteId: consumedInviteId };
    });

    const result = tx();
    if (!result.ok) {
      return jsonError(result.error, result.status, result.code);
    }

    const userRow = db.select().from(users).where(eq(users.id, userId)).get();
    const { token, expiresAt } = createSession(userId, request);

    logAudit({
      actorId: userId,
      action: "auth.register",
      targetType: "user",
      targetId: userId,
      detail: result.inviteId ? { inviteId: result.inviteId } : null,
      ipAddress: getClientIp(request),
    });

    const response = NextResponse.json(
      { user: userRow ? toSafeUser(userRow) : null },
      { status: 201 }
    );
    setSessionCookie(response, token, expiresAt, request);
    return response;
  } catch (err) {
    return handleRouteError(err);
  }
}
