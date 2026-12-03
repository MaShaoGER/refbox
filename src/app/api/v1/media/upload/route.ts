import { NextResponse } from "next/server";
import { getClientIp, logAudit } from "@/lib/auth";
import { handleRouteError, jsonError, withOperationLimit } from "@/lib/http";
import { requirePatAuth } from "@/lib/pat";
import { withV1ApiLogging } from "@/lib/runtime-logs";
import { MediaUploadError, uploadImageBuffer } from "@/lib/storage/upload";
import type { Visibility } from "@/types/api";

export const dynamic = "force-dynamic";

const VALID_VISIBILITIES = new Set<Visibility>([
  "PUBLIC",
  "AUTH_ONLY",
  "PRIVATE",
]);

export async function POST(request: Request) {
  return withV1ApiLogging(request, async () => {
    try {
      const auth = await requirePatAuth(request, "media:write");
      if (auth.error) return auth.error;

      return await withOperationLimit("upload", async () => {
        const formData = await request.formData();
        const file = formData.get("file");
        if (!(file instanceof File)) {
          return jsonError("请选择要上传的图片文件", 400, "FILE_REQUIRED");
        }

        const visRaw = formData.get("visibility");
        const visibility: Visibility =
          typeof visRaw === "string" &&
          VALID_VISIBILITIES.has(visRaw as Visibility)
            ? (visRaw as Visibility)
            : "PRIVATE";

        const requestedSourceId = formData.get("storageSourceId");
        const deduplicateRaw = formData.get("deduplicate");
        const deduplicateForUser =
          typeof deduplicateRaw === "string" ? deduplicateRaw !== "false" : true;

        const buffer = Buffer.from(await file.arrayBuffer());
        try {
          const result = await uploadImageBuffer({
            user: auth.user,
            buffer,
            declaredMime: file.type || null,
            visibility,
            requestedSourceId:
              typeof requestedSourceId === "string" ? requestedSourceId : null,
            deduplicateForUser,
          });

          logAudit({
            actorId: auth.user.id,
            action: "v1.media.upload",
            targetType: "media",
            targetId: result.asset.id,
            detail: {
              mimeType: result.asset.mimeType,
              sizeBytes: result.asset.sizeBytes,
              visibility: result.asset.visibility,
              deduplicated: result.deduplicated,
              patId: auth.pat.id,
            },
            ipAddress: getClientIp(request),
          });

          return NextResponse.json(
            {
              asset: result.asset,
              sha256: result.sha256,
              deduplicated: result.deduplicated,
            },
            { status: result.deduplicated ? 200 : 201 }
          );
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
  });
}
