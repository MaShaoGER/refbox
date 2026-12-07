import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { personalAccessTokens, users } from "@/db/schema";
import { toSafeUser } from "@/lib/auth";
import { generateId, generateToken, sha256Hex } from "@/lib/crypto";
import { hasPermission } from "@/lib/permissions";
import { updateCurrentRequestContext } from "@/lib/runtime-logs";
import type {
  PatScope,
  PersonalAccessTokenDTO,
  SafeUser,
} from "@/types/api";

export const PAT_SCOPES: readonly PatScope[] = [
  "prompts:read",
  "prompts:write",
  "media:read",
  "media:write",
  "ai:generate",
  "ai:assist",
  "batch:write",
  "storage:import",
] as const;

export const PAT_SCOPE_LABELS: Record<
  PatScope,
  { label: string; description: string }
> = {
  "prompts:read": {
    label: "读取参考库",
    description: "浏览、搜索提示词卡片、详情与标签目录",
  },
  "prompts:write": {
    label: "编辑参考库",
    description: "创建、修改与删除自己权限范围内的提示词卡片",
  },
  "media:read": {
    label: "读取媒体资源",
    description: "通过 Bearer Token 访问权限范围内的原图与缩略图",
  },
  "media:write": {
    label: "上传媒体资源",
    description: "上传参考图片至存储源并生成缩略图",
  },
  "ai:generate": {
    label: "调用 AI 生图",
    description: "发起单次或批量生图任务、管理分镜批次与查询生图历史记录",
  },
  "ai:assist": {
    label: "调用 AI 辅助",
    description: "执行提示词润色、翻译、反推与识图整理",
  },
  "batch:write": {
    label: "写入批量队列",
    description: "向暂存审核队列推送批量采集与识图结果",
  },
  "storage:import": {
    label: "触发存储导入（仅管理员）",
    description: "通过 REST API 触发 S3 / WebDAV 批量扫描导入",
  },
};

export function canUserUsePatScope(user: SafeUser, scope: PatScope): boolean {
  if (user.role === "ADMIN") return true;
  if (!hasPermission(user, "patManage")) return false;
  switch (scope) {
    case "prompts:read":
    case "media:read":
      return hasPermission(user, "browsePublic") || hasPermission(user, "browseAuthOnly");
    case "prompts:write":
      return hasPermission(user, "createPrivate");
    case "media:write":
      return hasPermission(user, "createPrivate") || hasPermission(user, "batchImport");
    case "ai:generate":
      return hasPermission(user, "aiGenerate");
    case "ai:assist":
      return hasPermission(user, "aiAssist");
    case "batch:write":
      return hasPermission(user, "batchImport");
    case "storage:import":
      return false;
    default:
      return false;
  }
}

const VALID_SCOPES = new Set<string>(PAT_SCOPES);

function parseScopesJson(raw: string): PatScope[] {
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is PatScope =>
        typeof item === "string" && VALID_SCOPES.has(item)
    );
  } catch {
    return [];
  }
}

export function toPatDTO(
  row: typeof personalAccessTokens.$inferSelect
): PersonalAccessTokenDTO {
  return {
    id: row.id,
    name: row.name,
    tokenPrefix: row.tokenPrefix,
    scopes: parseScopesJson(row.scopesJson),
    expiresAt: row.expiresAt ?? null,
    lastUsedAt: row.lastUsedAt ?? null,
    revokedAt: row.revokedAt ?? null,
    createdAt: row.createdAt,
  };
}

export function createUserPat(params: {
  userId: string;
  name: string;
  scopes: PatScope[];
  expiresInDays?: number | null;
}): { pat: PersonalAccessTokenDTO; rawToken: string } {
  const db = getDb();
  const id = generateId();
  const rawToken = `rfb_${generateToken(24)}`;
  const tokenPrefix = rawToken.slice(0, 12);
  const tokenHash = sha256Hex(rawToken);
  const uniqueScopes = Array.from(
    new Set(params.scopes.filter((s) => VALID_SCOPES.has(s)))
  );
  const now = Date.now();
  const expiresAt =
    params.expiresInDays && params.expiresInDays > 0
      ? now + params.expiresInDays * 24 * 60 * 60 * 1000
      : null;

  db.insert(personalAccessTokens)
    .values({
      id,
      userId: params.userId,
      name: params.name.trim(),
      tokenPrefix,
      tokenHash,
      scopesJson: JSON.stringify(uniqueScopes),
      expiresAt,
      lastUsedAt: null,
      revokedAt: null,
      createdAt: now,
    })
    .run();

  const row = db
    .select()
    .from(personalAccessTokens)
    .where(eq(personalAccessTokens.id, id))
    .get()!;

  return { pat: toPatDTO(row), rawToken };
}

export function listUserPats(userId: string): PersonalAccessTokenDTO[] {
  const db = getDb();
  const rows = db
    .select()
    .from(personalAccessTokens)
    .where(eq(personalAccessTokens.userId, userId))
    .orderBy(desc(personalAccessTokens.createdAt))
    .all();

  return rows.map(toPatDTO);
}

export function revokeUserPat(params: {
  id: string;
  userId: string;
  isAdmin: boolean;
}): boolean {
  const db = getDb();
  const existing = db
    .select()
    .from(personalAccessTokens)
    .where(
      params.isAdmin
        ? eq(personalAccessTokens.id, params.id)
        : and(
            eq(personalAccessTokens.id, params.id),
            eq(personalAccessTokens.userId, params.userId)
          )
    )
    .get();

  if (!existing) {
    return false;
  }

  if (existing.revokedAt === null) {
    db.update(personalAccessTokens)
      .set({ revokedAt: Date.now() })
      .where(eq(personalAccessTokens.id, params.id))
      .run();
  }

  return true;
}

function extractBearerToken(request: Request): string | null {
  const header = request.headers.get("authorization");
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  const token = match?.[1]?.trim();
  return token ? token : null;
}

export type PatAuthResult =
  | {
      user: SafeUser;
      pat: PersonalAccessTokenDTO;
      scopes: PatScope[];
      error?: never;
    }
  | {
      user?: never;
      pat?: never;
      scopes?: never;
      error: NextResponse;
    };

export async function requirePatAuth(
  request: Request,
  requiredScope?: PatScope
): Promise<PatAuthResult> {
  const rawToken = extractBearerToken(request);
  if (!rawToken) {
    return {
      error: NextResponse.json(
        {
          error: "缺少 Bearer Token，请在 Authorization 头中传入 PAT",
          code: "UNAUTHORIZED",
        },
        { status: 401 }
      ),
    };
  }

  const db = getDb();
  const tokenHash = sha256Hex(rawToken);
  const row = db
    .select({
      pat: personalAccessTokens,
      user: users,
    })
    .from(personalAccessTokens)
    .innerJoin(users, eq(personalAccessTokens.userId, users.id))
    .where(eq(personalAccessTokens.tokenHash, tokenHash))
    .get();

  if (!row) {
    return {
      error: NextResponse.json(
        { error: "无效的 Personal Access Token", code: "UNAUTHORIZED" },
        { status: 401 }
      ),
    };
  }

  if (row.pat.revokedAt !== null) {
    return {
      error: NextResponse.json(
        { error: "该 Token 已被吊销", code: "TOKEN_REVOKED" },
        { status: 401 }
      ),
    };
  }

  const now = Date.now();
  if (row.pat.expiresAt !== null && row.pat.expiresAt <= now) {
    return {
      error: NextResponse.json(
        { error: "该 Token 已过期", code: "TOKEN_EXPIRED" },
        { status: 401 }
      ),
    };
  }

  if (row.user.status !== "ACTIVE") {
    return {
      error: NextResponse.json(
        { error: "关联账号已被禁用", code: "USER_DISABLED" },
        { status: 403 }
      ),
    };
  }

  const safeUser = toSafeUser(row.user);
  if (!hasPermission(safeUser, "patManage")) {
    return {
      error: NextResponse.json(
        { error: "当前账号无权使用 PAT 令牌", code: "PERMISSION_DENIED" },
        { status: 403 }
      ),
    };
  }

  const scopes = parseScopesJson(row.pat.scopesJson);
  if (requiredScope && !scopes.includes(requiredScope)) {
    return {
      error: NextResponse.json(
        {
          error: `Token 缺少所需权限作用域：${requiredScope}`,
          code: "INSUFFICIENT_SCOPE",
        },
        { status: 403 }
      ),
    };
  }
  if (requiredScope && !canUserUsePatScope(safeUser, requiredScope)) {
    return {
      error: NextResponse.json(
        {
          error: `当前账号权限不允许执行作用域操作：${requiredScope}`,
          code: "PERMISSION_DENIED",
        },
        { status: 403 }
      ),
    };
  }

  db.update(personalAccessTokens)
    .set({ lastUsedAt: now })
    .where(eq(personalAccessTokens.id, row.pat.id))
    .run();

  const patDto = toPatDTO({ ...row.pat, lastUsedAt: now });
  updateCurrentRequestContext({
    actorId: safeUser.id,
    patId: patDto.id,
    callerName: patDto.name,
  });

  return {
    user: safeUser,
    pat: patDto,
    scopes,
  };
}
