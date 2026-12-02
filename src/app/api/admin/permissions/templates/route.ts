import { NextResponse } from "next/server";
import { z } from "zod";
import { getClientIp, logAudit, requireAdmin } from "@/lib/auth";
import { handleRouteError } from "@/lib/http";
import {
  getDefaultUserPermissions,
  getGuestPermissions,
  updateDefaultUserPermissions,
  updateGuestPermissions,
} from "@/lib/settings";

export const dynamic = "force-dynamic";

const permissionsPatchSchema = z.object({
  browsePublic: z.boolean().optional(),
  browseAuthOnly: z.boolean().optional(),
  viewNsfw: z.boolean().optional(),
  createPrivate: z.boolean().optional(),
  publishAuthOnly: z.boolean().optional(),
  publishPublic: z.boolean().optional(),
  batchImport: z.boolean().optional(),
  aiSharedProvider: z.boolean().optional(),
  aiPersonalProvider: z.boolean().optional(),
  aiGenerate: z.boolean().optional(),
  aiAssist: z.boolean().optional(),
  patManage: z.boolean().optional(),
});

const updateTemplatesSchema = z.object({
  guestPermissions: z
    .object({
      browsePublic: z.boolean().optional(),
      viewNsfw: z.boolean().optional(),
    })
    .optional(),
  defaultUserPermissions: permissionsPatchSchema.optional(),
});

export async function PATCH(request: Request) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const body = await request.json();
    const data = updateTemplatesSchema.parse(body);

    const guestPermissions = data.guestPermissions
      ? updateGuestPermissions(data.guestPermissions)
      : getGuestPermissions();
    const defaultUserPermissions = data.defaultUserPermissions
      ? updateDefaultUserPermissions(data.defaultUserPermissions)
      : getDefaultUserPermissions();

    logAudit({
      actorId: auth.user.id,
      action: "admin.permissions_templates_update",
      targetType: "site_settings",
      targetId: "permissions_templates",
      detail: data as Record<string, unknown>,
      ipAddress: getClientIp(request),
    });

    return NextResponse.json({
      guestPermissions,
      defaultUserPermissions,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
