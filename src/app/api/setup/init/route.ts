import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, getSqlite } from "@/db";
import { siteSettings, users } from "@/db/schema";
import {
  createSession,
  getClientIp,
  logAudit,
  setSessionCookie,
  toSafeUser,
} from "@/lib/auth";
import { generateId, hashPassword, sha256Hex } from "@/lib/crypto";
import { seedDemoPrompts } from "@/lib/demo-seed";
import { handleRouteError, jsonError } from "@/lib/http";
import {
  DEFAULT_SITE_SETTINGS,
  getPublicSiteSettings,
  isInitialized,
} from "@/lib/settings";

export const dynamic = "force-dynamic";

const setupInitSchema = z.object({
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
  siteName: z.string().trim().min(1).max(64).optional(),
  siteSubtitle: z.string().trim().max(120).optional(),
  registrationMode: z.enum(["OPEN", "INVITE_ONLY", "ADMIN_ONLY"]).optional(),
  allowGuestBrowse: z.boolean().optional(),
  defaultVisibility: z.enum(["PUBLIC", "AUTH_ONLY", "PRIVATE"]).optional(),
  seedDemo: z.boolean().optional(),
  seedDemoData: z.boolean().optional(),
  setupToken: z.string().max(256).optional(),
});

export async function POST(request: Request) {
  try {
    if (isInitialized()) {
      return jsonError("系统已完成初始化，无法重复执行", 409, "ALREADY_INITIALIZED");
    }

    const setupToken = process.env.REFBOX_SETUP_TOKEN?.trim();
    if (process.env.NODE_ENV === "production" && (!setupToken || setupToken.length < 32)) {
      return jsonError("请在服务端配置至少 32 字符的初始化令牌", 503, "SETUP_UNAVAILABLE");
    }

    const body = await request.json();
    const data = setupInitSchema.parse(body);
    if (setupToken && !timingSafeEqual(
      Buffer.from(sha256Hex(data.setupToken ?? ""), "hex"),
      Buffer.from(sha256Hex(setupToken), "hex")
    )) {
      return jsonError("初始化令牌不正确", 403, "INVALID_SETUP_TOKEN");
    }

    const passwordHash = await hashPassword(data.password);
    const db = getDb();
    const sqlite = getSqlite();

    const adminId = generateId();
    const now = Date.now();
    const displayName = data.displayName || data.username;
    const email = data.email ? data.email.toLowerCase() : null;

    const siteName = data.siteName || DEFAULT_SITE_SETTINGS.siteName;
    const siteSubtitle =
      data.siteSubtitle !== undefined
        ? data.siteSubtitle
        : DEFAULT_SITE_SETTINGS.siteSubtitle;
    const registrationMode =
      data.registrationMode ?? DEFAULT_SITE_SETTINGS.registrationMode;
    const allowGuestBrowse =
      data.allowGuestBrowse ?? DEFAULT_SITE_SETTINGS.allowGuestBrowse;
    const defaultVisibility =
      data.defaultVisibility ?? DEFAULT_SITE_SETTINGS.defaultVisibility;

    const runInitTx = sqlite.transaction(() => {
      const existingCount = sqlite
        .prepare("SELECT COUNT(*) as cnt FROM users")
        .get() as { cnt: number };
      if (existingCount.cnt > 0) {
        return false;
      }

      db.insert(users)
        .values({
          id: adminId,
          username: data.username,
          email,
          displayName,
          passwordHash,
          role: "ADMIN",
          status: "ACTIVE",
          dailyQuota: 0,
          avatarUrl: null,
          createdAt: now,
          updatedAt: now,
          lastLoginAt: now,
        })
        .run();

      const settingsRows: Array<[string, string]> = [
        ["site_name", siteName],
        ["site_subtitle", siteSubtitle],
        ["registration_mode", registrationMode],
        ["allow_guest_browse", allowGuestBrowse ? "true" : "false"],
        ["default_visibility", defaultVisibility],
        ["initialized", "true"],
      ];

      for (const [key, value] of settingsRows) {
        db.insert(siteSettings)
          .values({ key, value, updatedAt: now })
          .onConflictDoUpdate({
            target: siteSettings.key,
            set: { value, updatedAt: now },
          })
          .run();
      }

      return true;
    });

    const created = runInitTx.immediate();
    if (!created) {
      return jsonError("系统已完成初始化，无法重复执行", 409, "ALREADY_INITIALIZED");
    }

    let seededCount = 0;
    const shouldSeed = data.seedDemo ?? data.seedDemoData ?? true;
    if (shouldSeed) {
      seededCount = await seedDemoPrompts(adminId);
    }

    const adminRow = db
      .select()
      .from(users)
      .where(eq(users.id, adminId))
      .get();

    const { token, expiresAt } = createSession(adminId, request);
    logAudit({
      actorId: adminId,
      action: "system.init",
      targetType: "system",
      targetId: adminId,
      detail: { siteName, registrationMode, allowGuestBrowse, seededCount },
      ipAddress: getClientIp(request),
    });

    const response = NextResponse.json(
      {
        user: adminRow ? toSafeUser(adminRow) : null,
        site: getPublicSiteSettings(),
        seededCount,
      },
      { status: 201 }
    );
    setSessionCookie(response, token, expiresAt, request);
    return response;
  } catch (err) {
    return handleRouteError(err);
  }
}
