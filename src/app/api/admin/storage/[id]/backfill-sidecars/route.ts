import { NextResponse } from "next/server";
import { z } from "zod";
import { getClientIp, logAudit, requireAdmin } from "@/lib/auth";
import { handleRouteError, jsonError, withOperationLimit } from "@/lib/http";
import { formatStorageError } from "@/lib/storage/path-utils";
import { backfillStorageSidecars } from "@/lib/storage/sidecar-sync";

export const dynamic = "force-dynamic";

const backfillSchema = z.object({
  paths: z.array(z.string().trim().min(1)).max(50).optional(),
  recursive: z.boolean().optional().default(true),
  matchBySha256: z.boolean().optional().default(true),
  crossSource: z.boolean().optional().default(false),
  overwriteExisting: z.boolean().optional().default(false),
  maxFiles: z.number().int().min(1).max(500).optional(),
  mode: z.enum(["preview", "execute"]).default("preview"),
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
    return await withOperationLimit("import", async () => {
      let result;
      try {
        result = await backfillStorageSidecars({
          sourceId: id,
          paths: parsed.paths,
          recursive: parsed.recursive,
          matchBySha256: parsed.matchBySha256,
          crossSource: parsed.crossSource,
          overwriteExisting: parsed.overwriteExisting,
          maxFiles: parsed.maxFiles,
          mode: parsed.mode,
        });
      } catch (err) {
        if (err instanceof Error && err.message === "NOT_FOUND") {
          return jsonError("存储源不存在", 404, "NOT_FOUND");
        }
        return jsonError(
          `补写扫描失败：${formatStorageError(err)}`,
          400,
          "BACKFILL_FAILED"
        );
      }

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
          ipAddress: getClientIp(request),
        });
      }

      return NextResponse.json(result);
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
