import { z } from "zod";
import { getClientIp, logAudit, requireAdmin } from "@/lib/auth";
import { handleRouteError } from "@/lib/http";
import { executeTrackedStorageTask } from "@/lib/storage/task-runner";
import { importFromStorageSource } from "@/lib/storage/webdav-import";

export const dynamic = "force-dynamic";

const importSchema = z.object({
  paths: z
    .array(z.string().trim().min(1))
    .min(1, "请至少勾选一个文件或目录")
    .max(200, "单次最多勾选 200 个条目"),
  recursive: z.boolean().optional().default(true),
  category: z.string().trim().min(1, "分类不能为空").max(40, "分类最多 40 字").default("FULL"),
  visibility: z.enum(["PUBLIC", "AUTH_ONLY", "PRIVATE"]).default("PRIVATE"),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional().default([]),
  skipExisting: z.boolean().optional().default(true),
  generateThumbs: z.boolean().optional().default(true),
  autoTagWithAi: z.boolean().optional().default(false),
  restoreSidecar: z.boolean().optional().default(true),
  onlyWithSidecar: z.boolean().optional().default(false),
  maxFiles: z.number().int().min(1).max(200).optional(),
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
    const parsed = importSchema.parse(body);

    const user = auth.user;
    const ipAddress = getClientIp(request);

    return await executeTrackedStorageTask({
      kind: "STORAGE_IMPORT",
      actorId: user.id,
      targetType: "storage_source",
      targetId: id,
      asyncMode: Boolean(parsed.async),
      initialLog: `已发起批量导入（${parsed.paths.length} 个路径）`,
      errorCode: "IMPORT_FAILED",
      errorPrefix: "批量导入失败",
      runner: async (onProgress) => {
        const result = await importFromStorageSource({
          sourceId: id,
          paths: parsed.paths,
          recursive: parsed.recursive,
          category: parsed.category,
          visibility: parsed.visibility,
          tags: parsed.tags,
          skipExisting: parsed.skipExisting,
          generateThumbs: parsed.generateThumbs,
          autoTagWithAi: parsed.autoTagWithAi,
          restoreSidecar: parsed.restoreSidecar,
          onlyWithSidecar: parsed.onlyWithSidecar,
          maxFiles: parsed.maxFiles,
          actorUserId: user.id,
          onProgress,
        });
        const updatedCount = result.updatedCount ?? 0;
        return {
          result,
          totalItems: result.scannedCount,
          processedItems: result.scannedCount,
          succeededItems: result.importedCount + updatedCount,
          failedItems: result.failedCount,
          summary: {
            scannedCount: result.scannedCount,
            importedCount: result.importedCount,
            updatedCount,
            skippedCount: result.skippedCount,
            failedCount: result.failedCount,
            result,
          },
          doneLog: `导入完成：扫描 ${result.scannedCount} · 新增 ${result.importedCount} · 跳过 ${result.skippedCount}`,
        };
      },
      onSuccess: (result) => {
        logAudit({
          actorId: user.id,
          action: "admin.storage.import",
          targetType: "storage_source",
          targetId: id,
          detail: {
            scannedCount: result.scannedCount,
            importedCount: result.importedCount,
            skippedCount: result.skippedCount,
            failedCount: result.failedCount,
            category: parsed.category,
            visibility: parsed.visibility,
            tags: parsed.tags,
          },
          ipAddress,
        });
      },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
