import { NextResponse } from "next/server";
import { getClientIp, logAudit, requireAdmin } from "@/lib/auth";
import { handleRouteError, jsonError } from "@/lib/http";
import {
  QuickTagsConfigError,
  saveQuickTagsConfig,
  updateQuickTagsConfigSchema,
} from "@/lib/quick-tags";

export async function PUT(request: Request) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const { scopes } = updateQuickTagsConfigSchema.parse(await request.json());
    const config = saveQuickTagsConfig(scopes);
    logAudit({
      actorId: auth.user.id,
      action: "admin.quick_tags_update",
      targetType: "site_settings",
      targetId: "quick_tags_config",
      detail: { scopes: Object.keys(scopes) },
      ipAddress: getClientIp(request),
    });

    return NextResponse.json(config);
  } catch (err) {
    if (err instanceof QuickTagsConfigError) {
      return jsonError(err.message, 400, "VALIDATION_ERROR");
    }
    return handleRouteError(err);
  }
}
