import { NextResponse } from "next/server";
import { asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { prompts, users } from "@/db/schema";
import { getClientIp, logAudit, requireAdmin, toSafeUser } from "@/lib/auth";
import { generateId, hashPassword } from "@/lib/crypto";
import { handleRouteError, jsonError } from "@/lib/http";
import {
  ADMIN_ALL_PERMISSIONS,
  normalizePermissionsPatch,
} from "@/lib/permissions";
import { getDefaultUserPermissions } from "@/lib/settings";

export const dynamic = "force-dynamic";

const permissionsPatchSchema = z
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
  .optional();

const createUserSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3, "用户名至少 3 个字符")
    .max(32, "用户名最多 32 个字符")
    .regex(/^[a-zA-Z0-9_-]+$/, "用户名仅支持字母、数字、下划线和连字符"),
  password: z.string().min(12, "密码至少 12 位").max(128),
  displayName: z.string().trim().max(64).optional(),
  email: z
    .union([z.string().trim().email("邮箱格式不正确"), z.literal("")])
    .optional(),
  role: z.enum(["ADMIN", "USER"]).optional().default("USER"),
  dailyQuota: z.number().int().min(-1).max(100000).optional().default(0),
  permissions: permissionsPatchSchema,
});

export async function GET() {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const db = getDb();
    const userRows = db
      .select()
      .from(users)
      .orderBy(asc(users.createdAt))
      .all();

    const promptCounts = db
      .select({
        authorId: prompts.authorId,
        count: sql<number>`count(*)`,
      })
      .from(prompts)
      .groupBy(prompts.authorId)
      .all();
    const countMap = new Map(
      promptCounts.map((r) => [r.authorId, Number(r.count ?? 0)])
    );

    const items = userRows.map((u) => ({
      ...toSafeUser(u),
      promptCount: countMap.get(u.id) ?? 0,
    }));

    return NextResponse.json({ items });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const body = await request.json();
    const data = createUserSchema.parse(body);
    const db = getDb();

    const existingUser = db
      .select({ id: users.id })
      .from(users)
      .where(sql`lower(${users.username}) = ${data.username.toLowerCase()}`)
      .get();
    if (existingUser) {
      return jsonError("该用户名已存在", 409, "USERNAME_EXISTS");
    }

    const email = data.email ? data.email.toLowerCase() : null;
    if (email) {
      const existingEmail = db
        .select({ id: users.id })
        .from(users)
        .where(sql`lower(${users.email}) = ${email}`)
        .get();
      if (existingEmail) {
        return jsonError("该邮箱已被使用", 409, "EMAIL_EXISTS");
      }
    }

    const passwordHash = await hashPassword(data.password);
    const id = generateId();
    const now = Date.now();

    const defaultPerms =
      data.role === "ADMIN" ? ADMIN_ALL_PERMISSIONS : getDefaultUserPermissions();
    const resolvedPermissions = data.permissions
      ? normalizePermissionsPatch(defaultPerms, data.permissions)
      : defaultPerms;

    db.insert(users)
      .values({
        id,
        username: data.username,
        email,
        displayName: data.displayName || data.username,
        passwordHash,
        role: data.role,
        status: "ACTIVE",
        dailyQuota: data.dailyQuota,
        permissionsJson: JSON.stringify(resolvedPermissions),
        avatarUrl: null,
        createdAt: now,
        updatedAt: now,
        lastLoginAt: null,
      })
      .run();

    const created = db.select().from(users).where(eq(users.id, id)).get();

    logAudit({
      actorId: auth.user.id,
      action: "admin.user_create",
      targetType: "user",
      targetId: id,
      detail: { username: data.username, role: data.role },
      ipAddress: getClientIp(request),
    });

    return NextResponse.json(
      {
        user: created ? { ...toSafeUser(created), promptCount: 0 } : null,
      },
      { status: 201 }
    );
  } catch (err) {
    return handleRouteError(err);
  }
}
