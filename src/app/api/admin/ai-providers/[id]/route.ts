import { NextResponse } from "next/server";
import { getClientIp, logAudit, requireAdmin } from "@/lib/auth";
import {
  handleAiRouteError,
  updateAiProviderSchema,
} from "@/lib/ai/route-schemas";
import { deleteAiProvider, updateAiProvider } from "@/lib/ai/service";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const { id } = await context.params;
    const body = await request.json();
    const parsed = updateAiProviderSchema.parse(body);

    const provider = updateAiProvider({
      id,
      scope: "GLOBAL",
      ownerId: null,
      input: parsed,
    });

    logAudit({
      actorId: auth.user.id,
      action: "admin.ai.update",
      targetType: "ai_provider",
      targetId: provider.id,
      detail: {
        name: provider.name,
        isDefault: provider.isDefault,
        isEnabled: provider.isEnabled,
      },
      ipAddress: getClientIp(request),
    });

    return NextResponse.json({ provider });
  } catch (err) {
    return handleAiRouteError(err);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const { id } = await context.params;
    const { deletedName } = deleteAiProvider({
      id,
      scope: "GLOBAL",
      ownerId: null,
    });

    logAudit({
      actorId: auth.user.id,
      action: "admin.ai.delete",
      targetType: "ai_provider",
      targetId: id,
      detail: { name: deletedName },
      ipAddress: getClientIp(request),
    });

    return NextResponse.json({ deleted: true, id });
  } catch (err) {
    return handleAiRouteError(err);
  }
}
