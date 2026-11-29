import { NextResponse } from "next/server";
import { z } from "zod";
import { getClientIp, logAudit, requireAdmin } from "@/lib/auth";
import { handleRouteError } from "@/lib/http";
import { getPublicSiteSettings, updateSiteSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

const updateSettingsSchema = z.object({
  siteName: z.string().trim().min(1, "站点名称不能为空").max(64).optional(),
  siteSubtitle: z.string().trim().max(120).optional(),
  registrationMode: z.enum(["OPEN", "INVITE_ONLY", "ADMIN_ONLY"]).optional(),
  allowGuestBrowse: z.boolean().optional(),
  defaultVisibility: z.enum(["PUBLIC", "AUTH_ONLY", "PRIVATE"]).optional(),
});

export async function GET() {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    return NextResponse.json({ site: getPublicSiteSettings() });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PATCH(request: Request) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const body = await request.json();
    const data = updateSettingsSchema.parse(body);
    const updated = updateSiteSettings(data);

    logAudit({
      actorId: auth.user.id,
      action: "admin.settings_update",
      targetType: "site_settings",
      targetId: "global",
      detail: data as Record<string, unknown>,
      ipAddress: getClientIp(request),
    });

    return NextResponse.json({ site: updated });
  } catch (err) {
    return handleRouteError(err);
  }
}
