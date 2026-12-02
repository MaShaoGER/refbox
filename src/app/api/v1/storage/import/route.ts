import { NextResponse } from "next/server";
import { z } from "zod";
import { getClientIp, logAudit } from "@/lib/auth";
import { handleRouteError, jsonError, withOperationLimit } from "@/lib/http";
import { requirePatAuth } from "@/lib/pat";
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
        action: "v1.storage.import",
        targetType: "storage_source",
        targetId: parsed.storageSourceId,
        detail: {
          scannedCount: result.scannedCount,
          importedCount: result.importedCount,
          skippedCount: result.skippedCount,
          failedCount: result.failedCount,
          patId: pat.id,
        },
        ipAddress: getClientIp(request),
      });

      return NextResponse.json({ result });
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
