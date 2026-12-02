import { NextResponse } from "next/server";
import { z } from "zod";
import { getClientIp, logAudit, requireAdmin } from "@/lib/auth";
import { handleRouteError } from "@/lib/http";
import {
  getAiAllowedOrigins,
  getPublicSiteSettings,
  updateAiAllowedOrigins,
  updateSiteSettings,
} from "@/lib/settings";

export const dynamic = "force-dynamic";

const quotaSettingSchema = z
  .number()
  .int()
  .refine((v) => v === -1 || (v >= 1 && v <= 1000000), {
    message: "配额需为 -1（不限）或正整数",
  });

const updateSettingsSchema = z.object({
  siteName: z.string().trim().min(1, "站点名称不能为空").max(64).optional(),
  siteSubtitle: z.string().trim().max(120).optional(),
  registrationMode: z.enum(["OPEN", "INVITE_ONLY", "ADMIN_ONLY"]).optional(),
  allowGuestBrowse: z.boolean().optional(),
  defaultVisibility: z.enum(["PUBLIC", "AUTH_ONLY", "PRIVATE"]).optional(),
  defaultUserDailyAiQuota: quotaSettingSchema
    .refine((v) => v === -1 || v <= 100000, {
      message: "用户默认每日配额需为 -1（不限）或 1–100000",
    })
    .optional(),
  siteDailyAiQuota: quotaSettingSchema.optional(),
  aiAllowedOrigins: z.array(z.string().trim().max(200)).max(100).optional(),
});

export async function GET() {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    return NextResponse.json({
      site: getPublicSiteSettings(),
      aiAllowedOrigins: getAiAllowedOrigins(),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PATCH(request: Request) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const body = await request.json();
    const { aiAllowedOrigins, ...sitePatch } = updateSettingsSchema.parse(body);
    const updated = updateSiteSettings(sitePatch);
    const updatedOrigins =
      aiAllowedOrigins !== undefined
        ? updateAiAllowedOrigins(aiAllowedOrigins)
        : getAiAllowedOrigins();

    logAudit({
      actorId: auth.user.id,
      action: "admin.settings_update",
      targetType: "site_settings",
      targetId: "global",
      detail: { ...sitePatch, ...(aiAllowedOrigins !== undefined ? { aiAllowedOrigins: updatedOrigins } : {}) },
      ipAddress: getClientIp(request),
    });

    return NextResponse.json({ site: updated, aiAllowedOrigins: updatedOrigins });
  } catch (err) {
    return handleRouteError(err);
  }
}
