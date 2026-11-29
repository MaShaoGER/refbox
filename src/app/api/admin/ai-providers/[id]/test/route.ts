import { NextResponse } from "next/server";
import { getClientIp, logAudit, requireAdmin } from "@/lib/auth";
import { handleAiRouteError } from "@/lib/ai/route-schemas";
import { testSavedAiProvider } from "@/lib/ai/service";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const { id } = await context.params;
    const { result, provider } = await testSavedAiProvider({
      id,
      scope: "GLOBAL",
      ownerId: null,
    });

    logAudit({
      actorId: auth.user.id,
      action: "admin.ai.test",
      targetType: "ai_provider",
      targetId: id,
      detail: {
        name: provider.name,
        ok: result.ok,
        latencyMs: result.latencyMs,
      },
      ipAddress: getClientIp(request),
    });

    return NextResponse.json({ ...result, provider });
  } catch (err) {
    return handleAiRouteError(err);
  }
}
