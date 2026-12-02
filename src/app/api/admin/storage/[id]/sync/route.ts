import { NextResponse } from "next/server";
import { z } from "zod";
import { getClientIp, logAudit, requireAdmin } from "@/lib/auth";
import { handleRouteError, jsonError, withOperationLimit } from "@/lib/http";
import { formatStorageError } from "@/lib/storage/path-utils";
import { syncStorageSourceSidecars } from "@/lib/storage/sidecar-sync";

export const dynamic = "force-dynamic";

const syncSchema = z
  .object({
    paths: z.array(z.string().trim().min(1)).max(20).optional(),
    recursive: z.boolean().optional(),
    onlyWithSidecar: z.boolean().optional(),
    generateThumbs: z.boolean().optional(),
    maxFiles: z.number().int().min(1).max(200).optional(),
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
    return await withOperationLimit("import", async () => {
      let response;
      try {
        response = await syncStorageSourceSidecars(id, user.id, parsed);
      } catch (err) {
        if (err instanceof Error && err.message === "NOT_FOUND") {
          return jsonError("存储源不存在", 404, "NOT_FOUND");
        }
        return jsonError(
          `同步失败：${formatStorageError(err)}`,
          400,
          "SYNC_FAILED"
        );
      }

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
        ipAddress: getClientIp(request),
      });

      return NextResponse.json(response);
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
