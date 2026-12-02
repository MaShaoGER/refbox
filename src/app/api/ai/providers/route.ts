import { NextResponse } from "next/server";
import type { AiProviderTask } from "@/types/api";
import { getClientIp, logAudit, requireUser } from "@/lib/auth";
import { jsonError } from "@/lib/http";
import {
  createAiProviderSchema,
  handleAiRouteError,
} from "@/lib/ai/route-schemas";
import {
  createAiProvider,
  getUserProvidersPayload,
} from "@/lib/ai/service";
import { hasPermission } from "@/lib/permissions";

export const dynamic = "force-dynamic";

function parseTaskParam(raw: string | null): AiProviderTask | undefined {
  if (raw === "IMAGE" || raw === "CHAT") return raw;
  return undefined;
}

export async function GET(request: Request) {
  try {
    const auth = await requireUser();
    if (auth.error) return auth.error;

    const { searchParams } = new URL(request.url);
    const task = parseTaskParam(searchParams.get("capability"));
    return NextResponse.json(getUserProvidersPayload(auth.user, task));
  } catch (err) {
    return handleAiRouteError(err);
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireUser();
    if (auth.error) return auth.error;
    if (!hasPermission(auth.user, "aiPersonalProvider")) {
      return jsonError("当前账号无权配置个人 AI 渠道", 403, "PERMISSION_DENIED");
    }

    const body = await request.json();
    const parsed = createAiProviderSchema.parse(body);

    const provider = createAiProvider({
      scope: "USER",
      ownerId: auth.user.id,
      input: parsed,
    });

    logAudit({
      actorId: auth.user.id,
      action: "ai.provider.create",
      targetType: "ai_provider",
      targetId: provider.id,
      detail: {
        name: provider.name,
        providerType: provider.providerType,
        capability: provider.capability,
      },
      ipAddress: getClientIp(request),
    });

    return NextResponse.json({ provider }, { status: 201 });
  } catch (err) {
    return handleAiRouteError(err);
  }
}
