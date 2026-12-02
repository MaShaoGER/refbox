import { NextResponse } from "next/server";
import { getClientIp, logAudit, requireUser } from "@/lib/auth";
import { handleRouteError, jsonError, withOperationLimit } from "@/lib/http";
import { hasPermission } from "@/lib/permissions";
import { getPublicSiteSettings } from "@/lib/settings";
import {
  MediaUploadError,
  uploadImageBuffer,
} from "@/lib/storage/upload";
import type { Visibility } from "@/types/api";

export const dynamic = "force-dynamic";

const VALID_VISIBILITIES = new Set<Visibility>([
  "PUBLIC",
  "AUTH_ONLY",
  "PRIVATE",
]);

export async function POST(request: Request) {
  try {
    const auth = await requireUser();
    if (auth.error) return auth.error;

    const user = auth.user;
    if (
      !hasPermission(user, "createPrivate") &&
      !hasPermission(user, "batchImport") &&
      !hasPermission(user, "aiGenerate")
    ) {
      return jsonError("当前账号无权上传媒体文件", 403, "PERMISSION_DENIED");
    }

    return await withOperationLimit("upload", async () => {
      const formData = await request.formData();
      const file = formData.get("file");
      if (!(file instanceof File)) {
        return jsonError("请选择要上传的图片文件", 400, "FILE_REQUIRED");
      }

      const visibilityRaw = formData.get("visibility");
      const site = getPublicSiteSettings();
      const visibility: Visibility =
        typeof visibilityRaw === "string" &&
        VALID_VISIBILITIES.has(visibilityRaw as Visibility)
          ? (visibilityRaw as Visibility)
          : site.defaultVisibility;

      const requestedSourceId = formData.get("storageSourceId");
      const buffer = Buffer.from(await file.arrayBuffer());

      try {
        const result = await uploadImageBuffer({
          user,
          buffer,
          declaredMime: file.type || null,
          visibility,
          requestedSourceId:
            typeof requestedSourceId === "string" ? requestedSourceId : null,
        });

        logAudit({
          actorId: user.id,
          action: "media.upload",
          targetType: "media",
          targetId: result.asset.id,
          detail: {
            mimeType: result.asset.mimeType,
            sizeBytes: result.asset.sizeBytes,
            visibility,
            storageSourceId: result.storageSource.id,
            storageSourceType: result.storageSource.type,
          },
          ipAddress: getClientIp(request),
        });

        return NextResponse.json({ asset: result.asset }, { status: 201 });
      } catch (err) {
        if (err instanceof MediaUploadError) {
          return jsonError(err.message, err.status, err.code);
        }
        throw err;
      }
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
