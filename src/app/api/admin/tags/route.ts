import { NextResponse } from "next/server";
import { z } from "zod";
import { getClientIp, logAudit, requireAdmin } from "@/lib/auth";
import { handleRouteError, jsonError } from "@/lib/http";
import { createTag, listAdminTags, TagServiceError } from "@/lib/tags-service";
import { TAG_NAMESPACE_PRESETS } from "@/types/api";

export const dynamic = "force-dynamic";

const tagMetaSchema = z
  .object({
    description: z.string().max(300).optional(),
    weight: z.number().finite().min(-999).max(999).optional(),
    controlled: z.boolean().optional(),
    isNsfw: z.boolean().optional(),
  })
  .catchall(z.unknown());

const createTagSchema = z.object({
  name: z.string().trim().min(1, "标签名不能为空").max(40, "标签名最多 40 字"),
  color: z.string().trim().max(32).nullable().optional(),
  namespace: z.string().trim().max(32).nullable().optional(),
  parentId: z.string().trim().max(64).nullable().optional(),
  aliases: z.array(z.string().trim().min(1).max(40)).max(30).optional(),
  meta: tagMetaSchema.optional(),
});

export async function GET(request: Request) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const url = new URL(request.url);
    const q = url.searchParams.get("q") ?? undefined;
    const namespace = url.searchParams.get("namespace") ?? undefined;

    const items = listAdminTags({ q, namespace });
    return NextResponse.json({
      items,
      namespaces: TAG_NAMESPACE_PRESETS,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const body = await request.json();
    const parsed = createTagSchema.parse(body);

    let tag;
    try {
      tag = createTag(parsed);
    } catch (err) {
      if (err instanceof TagServiceError) {
        return jsonError(err.message, err.status, err.code);
      }
      throw err;
    }

    logAudit({
      actorId: auth.user.id,
      action: "admin.tag.create",
      targetType: "tag",
      targetId: tag.id,
      detail: {
        name: tag.name,
        namespace: tag.namespace,
        aliases: tag.aliases,
      },
      ipAddress: getClientIp(request),
    });

    return NextResponse.json({ tag }, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
