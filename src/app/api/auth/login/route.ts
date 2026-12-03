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
import {
  checkLoginRateLimit,
  clearLoginFailures,
  recordLoginFailure,
} from "@/lib/rate-limit";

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
    const ip = getClientIp(request) || "unknown";

    const rate = checkLoginRateLimit(ip, rawId);
    if (!rate.allowed) {
      logAudit({
        action: "auth.login_rate_limited",
        detail: { identifier: rawId, retryAfterSec: rate.retryAfterSec },
        ipAddress: ip,
      });
      const res = jsonError(
        `登录尝试过于频繁，请 ${rate.retryAfterSec} 秒后再试`,
        429,
        "RATE_LIMITED",
        { retryAfterSec: rate.retryAfterSec }
      );
      res.headers.set("Retry-After", String(rate.retryAfterSec));
      return res;
    }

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
      recordLoginFailure(ip, rawId);
      logAudit({
        action: "auth.login_failed",
        targetType: "user",
        detail: { identifier: rawId, reason: "user_not_found" },
        ipAddress: ip,
      });
      return jsonError("用户名或密码错误", 401, "INVALID_CREDENTIALS");
    }

    const ok = await verifyPassword(parsed.password, userRow.passwordHash);
    if (!ok) {
      recordLoginFailure(ip, rawId);
      logAudit({
        action: "auth.login_failed",
        targetType: "user",
        targetId: userRow.id,
        detail: { identifier: rawId, reason: "wrong_password" },
        ipAddress: ip,
      });
      return jsonError("用户名或密码错误", 401, "INVALID_CREDENTIALS");
    }

    if (userRow.status !== "ACTIVE") {
      return jsonError("该账号已被禁用，请联系管理员", 403, "ACCOUNT_DISABLED");
    }

    clearLoginFailures(rawId);
    const { token, expiresAt } = createSession(userRow.id, request);
    logAudit({
      actorId: userRow.id,
      action: "auth.login",
      targetType: "user",
      targetId: userRow.id,
      ipAddress: ip,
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
