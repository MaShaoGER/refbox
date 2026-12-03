import { NextResponse } from "next/server";
import { z } from "zod";
import { getClientIp, logAudit } from "@/lib/auth";
import {
  BatchServiceError,
  createBatchItemFromMediaId,
  createBatchItemFromUpload,
  listBatchItems,
} from "@/lib/batch/service";
import { handleRouteError, jsonError, withOperationLimit } from "@/lib/http";
import { requirePatAuth } from "@/lib/pat";
import { withV1ApiLogging } from "@/lib/runtime-logs";
import { MediaUploadError } from "@/lib/storage/upload";
import type {
  BatchImportItemDTO,
  BatchImportStatus,
  TargetExtractMode,
  Visibility,
} from "@/types/api";

export const dynamic = "force-dynamic";

const VALID_STATUSES = new Set<string>([
  "ALL",
  "PENDING",
  "GENERATING",
  "READY",
  "FAILED",
  "PUBLISHED",
]);
const VALID_VISIBILITIES = new Set<Visibility>([
  "PUBLIC",
  "AUTH_ONLY",
  "PRIVATE",
]);
const VALID_MODES = new Set<TargetExtractMode>(["FULL", "PERSON", "OBJECT"]);

const singleItemSchema = z.object({
  mediaId: z.string().trim().min(1),
  filename: z.string().trim().max(260).optional(),
  relativePath: z.string().trim().max(500).nullable().optional(),
  batchId: z.string().trim().max(80).optional(),
  batchName: z.string().trim().max(120).optional(),
  category: z.string().trim().max(40).optional(),
  visibility: z.enum(["PUBLIC", "AUTH_ONLY", "PRIVATE"]).optional(),
  title: z.string().trim().max(120).optional(),
  promptZh: z.string().max(10000).optional(),
  promptEn: z.string().max(10000).optional(),
  negativePrompt: z.string().max(5000).optional(),
  notes: z.string().max(5000).optional(),
  tags: z.array(z.string().trim()).max(20).optional(),
  isNsfw: z.boolean().optional(),
  extractMode: z.enum(["FULL", "PERSON", "OBJECT"]).optional(),
  skipDuplicate: z.boolean().optional(),
});

const batchPayloadSchema = z.union([
  z.object({
    items: z.array(singleItemSchema).min(1).max(20),
  }),
  singleItemSchema,
]);

export async function GET(request: Request) {
  return withV1ApiLogging(request, () => handleGet(request));
}

export async function POST(request: Request) {
  return withV1ApiLogging(request, () => handlePost(request));
}

async function handleGet(request: Request) {
  try {
    const auth = await requirePatAuth(request, "batch:write");
    if (auth.error) return auth.error;

    const url = new URL(request.url);
    const statusRaw = url.searchParams.get("status") || "ALL";
    const status = (
      VALID_STATUSES.has(statusRaw) ? statusRaw : "ALL"
    ) as BatchImportStatus | "ALL";
    const batchId = url.searchParams.get("batchId") || undefined;
    const q = url.searchParams.get("q") || undefined;
    const page = Math.max(
      1,
      parseInt(url.searchParams.get("page") || "1", 10) || 1
    );
    const pageSize = Math.min(
      200,
      Math.max(1, parseInt(url.searchParams.get("pageSize") || "60", 10) || 60)
    );

    const data = listBatchItems(auth.user, {
      status,
      batchId,
      q,
      page,
      pageSize,
    });
    return NextResponse.json(data);
  } catch (err) {
    return handleRouteError(err);
  }
}

async function handlePost(request: Request) {
  try {
    const auth = await requirePatAuth(request, "batch:write");
    if (auth.error) return auth.error;

    const contentType = request.headers.get("content-type") || "";
    if (contentType.includes("multipart/form-data")) {
      return await withOperationLimit("upload", async () => {
        const formData = await request.formData();
        const file = formData.get("file");
        if (!(file instanceof File)) {
          return jsonError("请选择要上传的图片文件", 400, "FILE_REQUIRED");
        }

        const str = (key: string): string | undefined => {
          const val = formData.get(key);
          return typeof val === "string" && val.trim() ? val.trim() : undefined;
        };

        const visRaw = str("visibility");
        const visibility: Visibility =
          visRaw && VALID_VISIBILITIES.has(visRaw as Visibility)
            ? (visRaw as Visibility)
            : "PRIVATE";
        const modeRaw = str("extractMode");
        const extractMode: TargetExtractMode =
          modeRaw && VALID_MODES.has(modeRaw as TargetExtractMode)
            ? (modeRaw as TargetExtractMode)
            : "FULL";
        const tagsRaw = str("tags");
        const tags = tagsRaw
          ? tagsRaw
              .split(/[,，\n]/)
              .map((t) => t.trim())
              .filter(Boolean)
          : [];

        const buffer = Buffer.from(await file.arrayBuffer());
        try {
          const res = await createBatchItemFromUpload({
            user: auth.user,
            buffer,
            declaredMime: file.type || null,
            filename: str("filename") || file.name || "image.png",
            relativePath: str("relativePath") || null,
            batchId: str("batchId"),
            batchName: str("batchName"),
            category: str("category"),
            visibility,
            title: str("title"),
            promptZh: str("promptZh"),
            promptEn: str("promptEn"),
            negativePrompt: str("negativePrompt"),
            notes: str("notes"),
            tags,
            isNsfw: str("isNsfw") === "1" || str("isNsfw") === "true",
            extractMode,
            skipDuplicate: str("skipDuplicate") !== "false",
            sourceMeta: { via: "api", patId: auth.pat.id },
          });

          if (res.duplicate) {
            return NextResponse.json(
              { duplicate: true, existing: res.duplicate, item: null },
              { status: 200 }
            );
          }

          logAudit({
            actorId: auth.user.id,
            action: "v1.batch.create",
            targetType: "batch_item",
            targetId: res.item!.id,
            detail: { patId: auth.pat.id, filename: res.item!.originalFilename },
            ipAddress: getClientIp(request),
          });

          return NextResponse.json(
            { duplicate: false, item: res.item },
            { status: 201 }
          );
        } catch (err) {
          if (err instanceof MediaUploadError || err instanceof BatchServiceError) {
            return jsonError(err.message, err.status, err.code);
          }
          throw err;
        }
      });
    }

    const body = await request.json();
    const parsed = batchPayloadSchema.parse(body);
    const list = "items" in parsed ? parsed.items : [parsed];

    const created: BatchImportItemDTO[] = [];
    const duplicates: Array<{
      mediaId: string;
      existing: { kind: "STAGING" | "LIBRARY"; id: string; title: string };
    }> = [];

    try {
      for (const entry of list) {
        const res = createBatchItemFromMediaId({
          user: auth.user,
          mediaId: entry.mediaId,
          filename: entry.filename,
          relativePath: entry.relativePath,
          batchId: entry.batchId,
          batchName: entry.batchName,
          category: entry.category,
          visibility: entry.visibility,
          title: entry.title,
          promptZh: entry.promptZh,
          promptEn: entry.promptEn,
          negativePrompt: entry.negativePrompt,
          notes: entry.notes,
          tags: entry.tags,
          isNsfw: entry.isNsfw,
          extractMode: entry.extractMode,
          skipDuplicate: entry.skipDuplicate,
          sourceMeta: { via: "api", patId: auth.pat.id },
        });
        if (res.duplicate) {
          duplicates.push({ mediaId: entry.mediaId, existing: res.duplicate });
        } else if (res.item) {
          created.push(res.item);
        }
      }
    } catch (err) {
      if (err instanceof BatchServiceError) {
        return jsonError(err.message, err.status, err.code, err.details);
      }
      throw err;
    }

    logAudit({
      actorId: auth.user.id,
      action: "v1.batch.create",
      targetType: "batch_item",
      detail: {
        patId: auth.pat.id,
        createdCount: created.length,
        duplicateCount: duplicates.length,
      },
      ipAddress: getClientIp(request),
    });

    if (!("items" in parsed)) {
      return NextResponse.json(
        {
          duplicate: duplicates.length > 0,
          existing: duplicates[0]?.existing ?? null,
          item: created[0] ?? null,
        },
        { status: created.length > 0 ? 201 : 200 }
      );
    }

    return NextResponse.json(
      {
        createdCount: created.length,
        duplicateCount: duplicates.length,
        items: created,
        duplicates,
      },
      { status: created.length > 0 ? 201 : 200 }
    );
  } catch (err) {
    return handleRouteError(err);
  }
}
