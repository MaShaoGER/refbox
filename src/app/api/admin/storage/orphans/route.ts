import { NextResponse } from "next/server";
import { z } from "zod";
import { getClientIp, logAudit, requireAdmin } from "@/lib/auth";
import { handleRouteError, withOperationLimit } from "@/lib/http";
import { cleanupOrphanMedia, scanOrphanMedia } from "@/lib/storage/cleanup";

export const dynamic = "force-dynamic";

const cleanupSchema = z.object({
  mediaIds: z.array(z.string().trim().min(1)).max(500).optional(),
});

export async function GET() {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const scan = scanOrphanMedia();
    return NextResponse.json({
      orphanMediaCount: scan.orphanMedia.length,
      orphanThumbCount: scan.orphanThumbFiles.length,
      reclaimableMediaBytes: scan.reclaimableMediaBytes,
      reclaimableThumbBytes: scan.reclaimableThumbBytes,
      items: scan.orphanMedia.slice(0, 100),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const raw = await request.text();
    const body = raw ? cleanupSchema.parse(JSON.parse(raw)) : {};

    return await withOperationLimit("import", async () => {
      const result = await cleanupOrphanMedia(body.mediaIds);
      logAudit({
        actorId: auth.user.id,
        action: "storage.orphan_cleanup",
        targetType: "storage",
        detail: {
          deletedMediaCount: result.deletedMediaCount,
          deletedThumbFilesCount: result.deletedThumbFilesCount,
          reclaimedBytes: result.reclaimedBytes,
        },
        ipAddress: getClientIp(request),
      });
      return NextResponse.json(result);
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
