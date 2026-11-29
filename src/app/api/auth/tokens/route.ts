import { NextResponse } from "next/server";
import { z } from "zod";
import { getClientIp, logAudit, requireUser } from "@/lib/auth";
import { handleRouteError, jsonError } from "@/lib/http";
import { createUserPat, listUserPats } from "@/lib/pat";

export const dynamic = "force-dynamic";

const createPatSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "请填写 Token 名称")
    .max(64, "Token 名称最多 64 字"),
  scopes: z
    .array(
      z.enum([
        "prompts:read",
        "prompts:write",
        "ai:generate",
        "storage:import",
      ])
    )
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

    const body = await request.json();
    const parsed = createPatSchema.parse(body);

    if (
      parsed.scopes.includes("storage:import") &&
      auth.user.role !== "ADMIN"
    ) {
      return jsonError(
        "仅管理员可签发包含 storage:import 作用域的 Token",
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
