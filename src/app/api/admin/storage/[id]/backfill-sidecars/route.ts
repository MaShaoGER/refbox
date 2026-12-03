import { z } from "zod";
import { getClientIp, logAudit, requireAdmin } from "@/lib/auth";
import { handleRouteError } from "@/lib/http";
import { backfillStorageSidecars } from "@/lib/storage/sidecar-sync";
import { executeTrackedStorageTask } from "@/lib/storage/task-runner";

export const dynamic = "force-dynamic";

const backfillSchema = z.object({
  paths: z.array(z.string().trim().min(1)).max(50).optional(),
  recursive: z.boolean().optional().default(true),
  matchBySha256: z.boolean().optional().default(true),
  crossSource: z.boolean().optional().default(false),
  overwriteExisting: z.boolean().optional().default(false),
  maxFiles: z.number().int().min(1).max(500).optional(),
  mode: z.enum(["preview", "execute"]).default("preview"),
  async: z.boolean().optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const { id } = await context.params;
    const body = await request.json();
    const parsed = backfillSchema.parse(body);

    const user = auth.user;
    const ipAddress = getClientIp(request);

    return await executeTrackedStorageTask({
      kind: "STORAGE_BACKFILL",
      actorId: user.id,
      targetType: "storage_source",
      targetId: id,
      asyncMode: Boolean(parsed.async),
      initialLog: `已发起伴生元数据${parsed.mode === "preview" ? "预览" : "补写"}任务`,
      errorCode: "BACKFILL_FAILED",
      errorPrefix: "补写扫描失败",
      runner: async (onProgress) => {
        const result = await backfillStorageSidecars({
          sourceId: id,
          paths: parsed.paths,
          recursive: parsed.recursive,
          matchBySha256: parsed.matchBySha256,
          crossSource: parsed.crossSource,
          overwriteExisting: parsed.overwriteExisting,
          maxFiles: parsed.maxFiles,
          mode: parsed.mode,
          onProgress,
        });
        return {
          result,
          totalItems: result.scannedCount,
          processedItems: result.scannedCount,
          succeededItems: result.writtenCount + result.upToDateCount,
          failedItems: result.failedCount,
          summary: {
            mode: result.mode,
            scannedCount: result.scannedCount,
            matchedNeedWriteCount: result.matchedNeedWriteCount,
            writtenCount: result.writtenCount,
            upToDateCount: result.upToDateCount,
            unmatchedCount: result.unmatchedCount,
            failedCount: result.failedCount,
            result,
          },
          doneLog: `${result.mode === "preview" ? "预览" : "补写"}完成：扫描 ${result.scannedCount} · 写入 ${result.writtenCount} · 需写 ${result.matchedNeedWriteCount}`,
        };
      },
      onSuccess: (result) => {
        if (parsed.mode === "execute") {
          logAudit({
            actorId: user.id,
            action: "admin.storage.backfill_sidecars",
            targetType: "storage_source",
            targetId: id,
            detail: {
              scannedCount: result.scannedCount,
              writtenCount: result.writtenCount,
              upToDateCount: result.upToDateCount,
              unmatchedCount: result.unmatchedCount,
              failedCount: result.failedCount,
            },
            ipAddress,
          });
        }
      },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
