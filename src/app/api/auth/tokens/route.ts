import { NextResponse } from "next/server";
import { z } from "zod";
import { getClientIp, logAudit, requireUser } from "@/lib/auth";
import { handleRouteError, jsonError } from "@/lib/http";
import { canUserUsePatScope, createUserPat, listUserPats, PAT_SCOPES } from "@/lib/pat";
import { hasPermission } from "@/lib/permissions";
import type { PatScope } from "@/types/api";

export const dynamic = "force-dynamic";

const createPatSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "请填写 Token 名称")
    .max(64, "Token 名称最多 64 字"),
  scopes: z
    .array(z.enum(PAT_SCOPES as [PatScope, ...PatScope[]]))
    .min(1, "请至少选择一个权限作用域")
    .max(10),
  expiresInDays: z
    .number()
    .int()
    .min(1, "有效期最少 1 天")
    .max(3650, "有效期最多 3650 天")
    .nullable()
    .optional(),
});

export async function GET() {
  try {
    const auth = await requireUser();
    if (auth.error) return auth.error;
    if (!hasPermission(auth.user, "patManage")) {
      return jsonError("当前账号无权管理 Personal Access Token", 403, "PERMISSION_DENIED");
    }

    const tokens = listUserPats(auth.user.id);
    return NextResponse.json({ tokens });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireUser();
    if (auth.error) return auth.error;
    if (!hasPermission(auth.user, "patManage")) {
      return jsonError("当前账号无权创建 Personal Access Token", 403, "PERMISSION_DENIED");
    }

    const body = await request.json();
    const parsed = createPatSchema.parse(body);

    const disallowedScope = parsed.scopes.find(
      (scope) => !canUserUsePatScope(auth.user, scope)
    );
    if (disallowedScope) {
      return jsonError(
        `当前账号权限不支持签发作用域：${disallowedScope}`,
        403,
        "FORBIDDEN"
      );
    }

    const { pat, rawToken } = createUserPat({
      userId: auth.user.id,
      name: parsed.name,
      scopes: parsed.scopes,
      expiresInDays: parsed.expiresInDays ?? null,
    });

    logAudit({
      actorId: auth.user.id,
      action: "pat.create",
      targetType: "pat",
      targetId: pat.id,
      detail: {
        name: pat.name,
        tokenPrefix: pat.tokenPrefix,
        scopes: pat.scopes,
        expiresAt: pat.expiresAt,
      },
      ipAddress: getClientIp(request),
    });

    return NextResponse.json({ pat, token: rawToken }, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
