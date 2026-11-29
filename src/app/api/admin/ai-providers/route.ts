import { NextResponse } from "next/server";
import type { AiProviderCapability } from "@/types/api";
import { getClientIp, logAudit, requireAdmin } from "@/lib/auth";
import {
  createAiProviderSchema,
  handleAiRouteError,
} from "@/lib/ai/route-schemas";
import {
  createAiProvider,
  listGlobalAiProviders,
} from "@/lib/ai/service";

export const dynamic = "force-dynamic";

function parseCapabilityParam(raw: string | null): AiProviderCapability | undefined {
  if (raw === "IMAGE" || raw === "CHAT" || raw === "BOTH") return raw;
  return undefined;
}

export async function GET(request: Request) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const { searchParams } = new URL(request.url);
    const capability = parseCapabilityParam(searchParams.get("capability"));
    const items = listGlobalAiProviders(capability);
    return NextResponse.json({ items });
  } catch (err) {
    return handleAiRouteError(err);
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const body = await request.json();
    const parsed = createAiProviderSchema.parse(body);
    const provider = createAiProvider({
      scope: "GLOBAL",
      ownerId: null,
      input: parsed,
    });

    logAudit({
      actorId: auth.user.id,
      action: "admin.ai.create",
      targetType: "ai_provider",
      targetId: provider.id,
      detail: {
        name: provider.name,
        providerType: provider.providerType,
        capability: provider.capability,
        isDefault: provider.isDefault,
      },
      ipAddress: getClientIp(request),
    });

    return NextResponse.json({ provider }, { status: 201 });
  } catch (err) {
    return handleAiRouteError(err);
  }
}
