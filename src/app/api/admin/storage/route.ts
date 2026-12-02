import { NextResponse } from "next/server";
import { z } from "zod";
import { getClientIp, logAudit, requireAdmin } from "@/lib/auth";
import { handleRouteError, jsonError } from "@/lib/http";
import {
  createStorageSource,
  listStorageSources,
} from "@/lib/storage/service";

export const dynamic = "force-dynamic";

const s3ConfigSchema = z.object({
  endpoint: z.string().trim().min(1, "请填写 S3 Endpoint"),
  region: z.string().trim().optional(),
  bucket: z.string().trim().min(1, "请填写 Bucket 名称"),
  accessKeyId: z.string().trim().min(1, "请填写 Access Key ID"),
  secretAccessKey: z.string().trim().min(1, "请填写 Secret Access Key"),
  prefix: z.string().trim().optional(),
  forcePathStyle: z.boolean().optional(),
  publicBaseUrl: z.string().trim().optional(),
});

const webdavConfigSchema = z.object({
  url: z.string().trim().min(1, "请填写 WebDAV 地址"),
  username: z.string().trim().optional(),
  password: z.string().optional(),
  authType: z.enum(["auto", "password", "digest", "none"]).optional(),
  basePath: z.string().trim().optional(),
});

const syncConfigSchema = z.object({
  onlyTaggedSidecars: z.boolean().optional(),
  autoSyncEnabled: z.boolean().optional(),
  syncPaths: z.array(z.string().trim().min(1)).max(20).optional(),
  recursive: z.boolean().optional(),
  intervalMinutes: z.number().int().min(5).max(10080).optional(),
});

const createStorageSchema = z.discriminatedUnion("type", [
  z.object({
    name: z.string().trim().min(1, "请填写存储源名称").max(80),
    type: z.literal("S3"),
    config: s3ConfigSchema,
    isDefault: z.boolean().optional(),
    isEnabled: z.boolean().optional(),
    syncConfig: syncConfigSchema.optional(),
  }),
  z.object({
    name: z.string().trim().min(1, "请填写存储源名称").max(80),
    type: z.literal("WEBDAV"),
    config: webdavConfigSchema,
    isDefault: z.boolean().optional(),
    isEnabled: z.boolean().optional(),
    syncConfig: syncConfigSchema.optional(),
  }),
]);

export async function GET() {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const items = listStorageSources();
    return NextResponse.json({ items });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const body = await request.json();
    const parsed = createStorageSchema.parse(body);

    let source;
    try {
      source = createStorageSource(parsed);
    } catch (err) {
      return jsonError(
        err instanceof Error ? err.message : "创建存储源失败",
        400,
        "INVALID_STORAGE_CONFIG"
      );
    }

    logAudit({
      actorId: auth.user.id,
      action: "admin.storage.create",
      targetType: "storage_source",
      targetId: source.id,
      detail: {
        name: source.name,
        type: source.type,
        isDefault: source.isDefault,
      },
      ipAddress: getClientIp(request),
    });

    return NextResponse.json({ source }, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
