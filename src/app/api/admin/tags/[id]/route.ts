import { NextResponse } from "next/server";
import { z } from "zod";
import { getClientIp, logAudit, requireAdmin } from "@/lib/auth";
import { handleRouteError, jsonError } from "@/lib/http";
import { deleteTag, TagServiceError, updateTag } from "@/lib/tags-service";

export const dynamic = "force-dynamic";

const tagMetaSchema = z
  .object({
    description: z.string().max(300).optional(),
    weight: z.number().finite().min(-999).max(999).optional(),
    controlled: z.boolean().optional(),
    isNsfw: z.boolean().optional(),
  })
  .catchall(z.unknown());

const updateTagSchema = z.object({
  name: z.string().trim().min(1, "标签名不能为空").max(40, "标签名最多 40 字").optional(),
  color: z.string().trim().max(32).nullable().optional(),
  namespace: z.string().trim().max(32).nullable().optional(),
  parentId: z.string().trim().max(64).nullable().optional(),
  aliases: z.array(z.string().trim().min(1).max(40)).max(30).optional(),
  meta: tagMetaSchema.optional(),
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
    const parsed = updateTagSchema.parse(body);

    let tag;
    try {
      tag = updateTag(id, parsed);
    } catch (err) {
      if (err instanceof TagServiceError) {
        return jsonError(err.message, err.status, err.code);
      }
      throw err;
    }

    logAudit({
      actorId: auth.user.id,
      action: "admin.tag.update",
      targetType: "tag",
      targetId: tag.id,
      detail: {
        name: tag.name,
        namespace: tag.namespace,
        aliases: tag.aliases,
      },
      ipAddress: getClientIp(request),
    });

    return NextResponse.json({ tag });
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
      deletedName = deleteTag(id).deletedName;
    } catch (err) {
      if (err instanceof TagServiceError) {
        return jsonError(err.message, err.status, err.code);
      }
      throw err;
    }

    logAudit({
      actorId: auth.user.id,
      action: "admin.tag.delete",
      targetType: "tag",
      targetId: id,
      detail: { name: deletedName },
      ipAddress: getClientIp(request),
    });

    return NextResponse.json({ deleted: true, id });
  } catch (err) {
    return handleRouteError(err);
  }
}
