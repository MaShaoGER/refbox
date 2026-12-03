import { NextResponse } from "next/server";
import { z } from "zod";
import { getClientIp, logAudit, requireAdmin } from "@/lib/auth";
import { handleRouteError } from "@/lib/http";
import { syncStorageSourceSidecars } from "@/lib/storage/sidecar-sync";
import { executeTrackedStorageTask } from "@/lib/storage/task-runner";

export const dynamic = "force-dynamic";

const syncSchema = z
  .object({
    paths: z.array(z.string().trim().min(1)).max(20).optional(),
    recursive: z.boolean().optional(),
    onlyWithSidecar: z.boolean().optional(),
    generateThumbs: z.boolean().optional(),
    maxFiles: z.number().int().min(1).max(200).optional(),
    async: z.boolean().optional(),
  })
  .optional();

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const { id } = await context.params;
    let parsed: z.infer<typeof syncSchema>;
    try {
      const text = await request.text();
      parsed = text.trim() ? syncSchema.parse(JSON.parse(text)) : undefined;
    } catch (err) {
      return handleRouteError(err);
    }

    const user = auth.user;
    const ipAddress = getClientIp(request);

    return await executeTrackedStorageTask({
      kind: "STORAGE_SYNC",
      actorId: user.id,
      targetType: "storage_source",
      targetId: id,
      asyncMode: Boolean(parsed?.async),
      initialLog: "已接收存储源同步任务",
      errorCode: "SYNC_FAILED",
      errorPrefix: "同步失败",
      runner: async (onProgress) => {
        const response = await syncStorageSourceSidecars(id, user.id, parsed, onProgress);
        const updatedCount = response.result.updatedCount ?? 0;
        return {
          result: response,
          totalItems: response.result.scannedCount,
          processedItems: response.result.scannedCount,
          succeededItems: response.result.importedCount + updatedCount,
          failedItems: response.result.failedCount,
          summary: {
            scannedCount: response.result.scannedCount,
            importedCount: response.result.importedCount,
            updatedCount,
            skippedCount: response.result.skippedCount,
            failedCount: response.result.failedCount,
          },
          doneLog: `同步完成：扫描 ${response.result.scannedCount} · 新增 ${response.result.importedCount} · 更新 ${updatedCount}`,
        };
      },
      onSuccess: (response) => {
        logAudit({
          actorId: user.id,
          action: "admin.storage.sync",
          targetType: "storage_source",
          targetId: id,
          detail: {
            scannedCount: response.result.scannedCount,
            importedCount: response.result.importedCount,
            updatedCount: response.result.updatedCount ?? 0,
            skippedCount: response.result.skippedCount,
            failedCount: response.result.failedCount,
          },
          ipAddress,
        });
      },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
