import { NextResponse } from "next/server";
import { or, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import {
  createSession,
  getClientIp,
  logAudit,
  setSessionCookie,
  toSafeUser,
} from "@/lib/auth";
import { verifyPassword } from "@/lib/crypto";
import { handleRouteError, jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

const loginSchema = z
  .object({
    identifier: z.string().trim().min(1).max(320).optional(),
    username: z.string().trim().min(1).max(320).optional(),
    password: z.string().min(1, "请输入密码").max(128),
  })
  .refine((v) => Boolean(v.identifier || v.username), {
    message: "请输入用户名或邮箱",
  });

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = loginSchema.parse(body);
    const rawId = (parsed.identifier || parsed.username || "").trim().toLowerCase();

    const db = getDb();
    const userRow = db
      .select()
      .from(users)
      .where(
        or(
          sql`lower(${users.username}) = ${rawId}`,
          sql`lower(${users.email}) = ${rawId}`
        )
      )
      .get();

    if (!userRow) {
      return jsonError("用户名或密码错误", 401, "INVALID_CREDENTIALS");
    }

    const ok = await verifyPassword(parsed.password, userRow.passwordHash);
    if (!ok) {
      return jsonError("用户名或密码错误", 401, "INVALID_CREDENTIALS");
    }

    if (userRow.status !== "ACTIVE") {
      return jsonError("该账号已被禁用，请联系管理员", 403, "ACCOUNT_DISABLED");
    }

    const { token, expiresAt } = createSession(userRow.id, request);
    logAudit({
      actorId: userRow.id,
      action: "auth.login",
      targetType: "user",
      targetId: userRow.id,
      ipAddress: getClientIp(request),
    });

    const safeUser = toSafeUser({
      ...userRow,
      lastLoginAt: Date.now(),
    });

    const response = NextResponse.json({ user: safeUser });
    setSessionCookie(response, token, expiresAt, request);
    return response;
  } catch (err) {
    return handleRouteError(err);
  }
}
