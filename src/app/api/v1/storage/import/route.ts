import { NextResponse } from "next/server";
import { z } from "zod";
import { getClientIp, logAudit } from "@/lib/auth";
import { handleRouteError, jsonError, withOperationLimit } from "@/lib/http";
import { requirePatAuth } from "@/lib/pat";
import {
  completeBackgroundTask,
  createBackgroundTask,
  failBackgroundTask,
  updateBackgroundTaskProgress,
  withV1ApiLogging,
} from "@/lib/runtime-logs";
import { formatStorageError } from "@/lib/storage/path-utils";
import { importFromStorageSource } from "@/lib/storage/webdav-import";

export const dynamic = "force-dynamic";

const v1ImportSchema = z.object({
  storageSourceId: z.string().trim().min(1, "请指定 storageSourceId"),
  paths: z
    .array(z.string().trim().min(1))
    .min(1, "请至少指定一个文件或目录路径")
    .max(200, "单次最多导入 200 个条目"),
  recursive: z.boolean().optional().default(true),
  category: z.string().trim().min(1, "分类不能为空").max(40, "分类最多 40 字").default("FULL"),
  visibility: z.enum(["PUBLIC", "AUTH_ONLY", "PRIVATE"]).default("PRIVATE"),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional().default([]),
  skipExisting: z.boolean().optional().default(true),
  generateThumbs: z.boolean().optional().default(true),
  autoCaption: z.boolean().optional(),
  autoTagWithAi: z.boolean().optional(),
  restoreSidecar: z.boolean().optional().default(true),
  onlyWithSidecar: z.boolean().optional().default(false),
  maxFiles: z.number().int().min(1).max(200).optional(),
});

export async function POST(request: Request) {
  return withV1ApiLogging(request, async () => {
    try {
      const auth = await requirePatAuth(request, "storage:import");
      if (auth.error) return auth.error;

      if (auth.user.role !== "ADMIN") {
        return jsonError(
          "仅管理员可通过 API 触发存储源批量导入",
          403,
          "FORBIDDEN"
        );
      }

      const body = await request.json();
      const parsed = v1ImportSchema.parse(body);
      const autoTagWithAi = Boolean(parsed.autoCaption ?? parsed.autoTagWithAi ?? false);

      const user = auth.user;
      const pat = auth.pat;
      return await withOperationLimit("import", async () => {
        const task = createBackgroundTask({
          kind: "STORAGE_IMPORT",
          stage: "RUNNING",
          actorId: user.id,
          targetType: "storage_source",
          targetId: parsed.storageSourceId,
          initialLog: `API 导入（PAT: ${pat.name}，${parsed.paths.length} 个路径）`,
        });

        let result;
        try {
          result = await importFromStorageSource({
            sourceId: parsed.storageSourceId,
            paths: parsed.paths,
            recursive: parsed.recursive,
            category: parsed.category,
            visibility: parsed.visibility,
            tags: parsed.tags,
            skipExisting: parsed.skipExisting,
            generateThumbs: parsed.generateThumbs,
            autoTagWithAi,
            restoreSidecar: parsed.restoreSidecar,
            onlyWithSidecar: parsed.onlyWithSidecar,
            maxFiles: parsed.maxFiles,
            actorUserId: user.id,
            onProgress: (evt) => {
              updateBackgroundTaskProgress(task.id, {
                stage: evt.stage,
                ...(evt.total !== undefined ? { totalItems: evt.total } : {}),
                ...(evt.processed !== undefined ? { processedItems: evt.processed } : {}),
                ...(evt.succeeded !== undefined ? { succeededItems: evt.succeeded } : {}),
                ...(evt.failed !== undefined ? { failedItems: evt.failed } : {}),
                ...(evt.currentItem !== undefined ? { currentItem: evt.currentItem } : {}),
                ...(evt.log ? { log: { message: evt.log, stage: evt.stage } } : {}),
              });
            },
          });
        } catch (err) {
          if (err instanceof Error && err.message === "NOT_FOUND") {
            failBackgroundTask(task.id, {
              errorStage: "LOOKUP",
              errorMessage: "存储源不存在",
            });
            return jsonError("存储源不存在", 404, "NOT_FOUND");
          }
          const msg = `批量导入失败：${formatStorageError(err)}`;
          failBackgroundTask(task.id, {
            errorStage: "IMPORT",
            errorMessage: msg,
          });
          return jsonError(msg, 400, "IMPORT_FAILED");
        }

        const updatedCount = result.updatedCount ?? 0;
        completeBackgroundTask(task.id, {
          stage: "DONE",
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
          },
          log: `导入完成：新增 ${result.importedCount} · 跳过 ${result.skippedCount}`,
        });

        logAudit({
          actorId: user.id,
          action: "v1.storage.import",
          targetType: "storage_source",
          targetId: parsed.storageSourceId,
          detail: {
            scannedCount: result.scannedCount,
            importedCount: result.importedCount,
            skippedCount: result.skippedCount,
            failedCount: result.failedCount,
            patId: pat.id,
            taskId: task.id,
          },
          ipAddress: getClientIp(request),
        });

        return NextResponse.json({ result, taskId: task.id });
      });
    } catch (err) {
      return handleRouteError(err);
    }
  });
}
