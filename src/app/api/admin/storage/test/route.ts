import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { handleRouteError } from "@/lib/http";
import { testAdHocStorageConfig } from "@/lib/storage/service";

export const dynamic = "force-dynamic";

const testConfigSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("S3"),
    sourceId: z.string().trim().optional(),
    config: z.object({
      endpoint: z.string().trim().min(1, "请填写 S3 Endpoint"),
      region: z.string().trim().optional(),
      bucket: z.string().trim().min(1, "请填写 Bucket 名称"),
      accessKeyId: z.string().trim().min(1, "请填写 Access Key ID"),
      secretAccessKey: z.string().optional(),
      prefix: z.string().trim().optional(),
      forcePathStyle: z.boolean().optional(),
      publicBaseUrl: z.string().trim().optional(),
    }),
  }),
  z.object({
    type: z.literal("WEBDAV"),
    sourceId: z.string().trim().optional(),
    config: z.object({
      url: z.string().trim().min(1, "请填写 WebDAV 地址"),
      username: z.string().trim().optional(),
      password: z.string().optional(),
      authType: z.enum(["auto", "password", "digest", "none"]).optional(),
      basePath: z.string().trim().optional(),
    }),
  }),
]);

export async function POST(request: Request) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const body = await request.json();
    const parsed = testConfigSchema.parse(body);
    const result = await testAdHocStorageConfig(parsed);

    return NextResponse.json(result);
  } catch (err) {
    return handleRouteError(err);
  }
}
