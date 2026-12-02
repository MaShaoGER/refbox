import { NextResponse } from "next/server";
import { z } from "zod";
import { getClientIp, logAudit, requireAdmin } from "@/lib/auth";
import { handleRouteError, jsonError } from "@/lib/http";
import {
  deleteStorageSource,
  updateStorageSource,
} from "@/lib/storage/service";
import type {
  S3StorageConfigInput,
  WebDavStorageConfigInput,
} from "@/types/api";

export const dynamic = "force-dynamic";

const syncConfigSchema = z.object({
  onlyTaggedSidecars: z.boolean().optional(),
  autoSyncEnabled: z.boolean().optional(),
  syncPaths: z.array(z.string().trim().min(1)).max(20).optional(),
  recursive: z.boolean().optional(),
  intervalMinutes: z.number().int().min(5).max(10080).optional(),
});

const updateStorageSchema = z.object({
  name: z.string().trim().min(1, "存储源名称不能为空").max(80).optional(),
  config: z.record(z.string(), z.unknown()).optional(),
  isDefault: z.boolean().optional(),
  isEnabled: z.boolean().optional(),
  syncConfig: syncConfigSchema.optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const { id } = await context.params;
    const body = await request.json();
    const parsed = updateStorageSchema.parse(body);

    let source;
    try {
      source = updateStorageSource(id, {
        name: parsed.name,
        config: parsed.config as
          | S3StorageConfigInput
          | WebDavStorageConfigInput
          | undefined,
        isDefault: parsed.isDefault,
        isEnabled: parsed.isEnabled,
        syncConfig: parsed.syncConfig,
      });
    } catch (err) {
      if (err instanceof Error && err.message === "NOT_FOUND") {
        return jsonError("存储源不存在", 404, "NOT_FOUND");
      }
      return jsonError(
        err instanceof Error ? err.message : "更新存储源失败",
        400,
        "UPDATE_FAILED"
      );
    }

    logAudit({
      actorId: auth.user.id,
      action: "admin.storage.update",
      targetType: "storage_source",
      targetId: source.id,
      detail: {
        name: source.name,
        isDefault: source.isDefault,
        isEnabled: source.isEnabled,
        updatedConfig: parsed.config !== undefined,
      },
      ipAddress: getClientIp(request),
    });

    return NextResponse.json({ source });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const { id } = await context.params;

    let deletedName: string;
    try {
      const res = deleteStorageSource(id);
      deletedName = res.deletedName;
    } catch (err) {
      if (err instanceof Error && err.message === "NOT_FOUND") {
        return jsonError("存储源不存在", 404, "NOT_FOUND");
      }
      const message = err instanceof Error ? err.message : "删除存储源失败";
      const status = message.includes("仍关联") ? 409 : 400;
      return jsonError(message, status, status === 409 ? "SOURCE_IN_USE" : "DELETE_FAILED");
    }

    logAudit({
      actorId: auth.user.id,
      action: "admin.storage.delete",
      targetType: "storage_source",
      targetId: id,
      detail: { name: deletedName },
      ipAddress: getClientIp(request),
    });

    return NextResponse.json({ deleted: true, id });
  } catch (err) {
    return handleRouteError(err);
  }
}
