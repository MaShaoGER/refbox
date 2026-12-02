import { NextResponse } from "next/server";
import { getClientIp, logAudit, requireUser } from "@/lib/auth";
import { jsonError } from "@/lib/http";
import {
  handleAiRouteError,
  updateAiProviderSchema,
} from "@/lib/ai/route-schemas";
import { deleteAiProvider, updateAiProvider } from "@/lib/ai/service";
import { hasPermission } from "@/lib/permissions";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireUser();
    if (auth.error) return auth.error;
    if (!hasPermission(auth.user, "aiPersonalProvider")) {
      return jsonError("当前账号无权管理个人 AI 渠道", 403, "PERMISSION_DENIED");
    }

    const { id } = await context.params;
    const body = await request.json();
    const parsed = updateAiProviderSchema.parse(body);

    const provider = updateAiProvider({
      id,
      scope: "USER",
      ownerId: auth.user.id,
      input: parsed,
    });

    logAudit({
      actorId: auth.user.id,
      action: "ai.provider.update",
      targetType: "ai_provider",
      targetId: provider.id,
      detail: { name: provider.name, isDefault: provider.isDefault, isEnabled: provider.isEnabled },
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
    const auth = await requireUser();
    if (auth.error) return auth.error;
    if (!hasPermission(auth.user, "aiPersonalProvider")) {
      return jsonError("当前账号无权管理个人 AI 渠道", 403, "PERMISSION_DENIED");
    }

    const { id } = await context.params;
    const { deletedName } = deleteAiProvider({
      id,
      scope: "USER",
      ownerId: auth.user.id,
    });

    logAudit({
      actorId: auth.user.id,
      action: "ai.provider.delete",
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
