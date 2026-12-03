import { NextResponse } from "next/server";
import { z } from "zod";
import { getClientIp, logAudit, requireAdmin } from "@/lib/auth";
import { handleRouteError } from "@/lib/http";
import { cleanupOrphanMedia, scanOrphanMedia } from "@/lib/storage/cleanup";
import { executeTrackedStorageTask } from "@/lib/storage/task-runner";

export const dynamic = "force-dynamic";

const cleanupSchema = z.object({
  mediaIds: z.array(z.string().trim().min(1)).max(500).optional(),
  async: z.boolean().optional(),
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
    const ipAddress = getClientIp(request);

    return await executeTrackedStorageTask({
      kind: "STORAGE_ORPHANS",
      actorId: auth.user.id,
      targetType: "storage",
      asyncMode: Boolean(body.async),
      initialLog: "已发起孤立媒体与缩略图清理任务",
      errorCode: "CLEANUP_FAILED",
      errorPrefix: "清理失败",
      runner: async (onProgress) => {
        const result = await cleanupOrphanMedia(body.mediaIds, onProgress);
        return {
          result,
          summary: {
            deletedMediaCount: result.deletedMediaCount,
            deletedThumbFilesCount: result.deletedThumbFilesCount,
            reclaimedBytes: result.reclaimedBytes,
            errors: result.errors,
            result,
          },
          doneLog: `清理完成：删除媒体 ${result.deletedMediaCount} 个，缩略图 ${result.deletedThumbFilesCount} 个`,
        };
      },
      onSuccess: (result) => {
        logAudit({
          actorId: auth.user.id,
          action: "storage.orphan_cleanup",
          targetType: "storage",
          detail: {
            deletedMediaCount: result.deletedMediaCount,
            deletedThumbFilesCount: result.deletedThumbFilesCount,
            reclaimedBytes: result.reclaimedBytes,
          },
          ipAddress,
        });
      },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
