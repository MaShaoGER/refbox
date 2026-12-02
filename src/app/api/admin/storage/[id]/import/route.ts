import { NextResponse } from "next/server";
import { z } from "zod";
import { getClientIp, logAudit, requireAdmin } from "@/lib/auth";
import { handleRouteError, jsonError, withOperationLimit } from "@/lib/http";
import { formatStorageError } from "@/lib/storage/path-utils";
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
    return await withOperationLimit("import", async () => {
      let result;
      try {
        result = await importFromStorageSource({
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
        });
      } catch (err) {
        if (err instanceof Error && err.message === "NOT_FOUND") {
          return jsonError("存储源不存在", 404, "NOT_FOUND");
        }
        return jsonError(
          `批量导入失败：${formatStorageError(err)}`,
          400,
          "IMPORT_FAILED"
        );
      }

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
        ipAddress: getClientIp(request),
      });

      return NextResponse.json(result);
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
