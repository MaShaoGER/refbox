import { NextResponse } from "next/server";
import { z } from "zod";
import { getClientIp, logAudit, requireAdmin } from "@/lib/auth";
import { handleRouteError, jsonError } from "@/lib/http";
import { mergeTags, TagServiceError } from "@/lib/tags-service";

export const dynamic = "force-dynamic";

const mergeTagsSchema = z.object({
  sourceTagId: z.string().trim().min(1, "请选择源标签"),
  targetTagId: z.string().trim().min(1, "请选择目标主标签"),
  keepAsAlias: z.boolean().optional().default(true),
});

export async function POST(request: Request) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const body = await request.json();
    const parsed = mergeTagsSchema.parse(body);

    let target;
    try {
      target = mergeTags(
        parsed.sourceTagId,
        parsed.targetTagId,
        parsed.keepAsAlias
      );
    } catch (err) {
      if (err instanceof TagServiceError) {
        return jsonError(err.message, err.status, err.code);
      }
      throw err;
    }

    logAudit({
      actorId: auth.user.id,
      action: "admin.tag.merge",
      targetType: "tag",
      targetId: target.id,
      detail: {
        sourceTagId: parsed.sourceTagId,
        targetTagId: parsed.targetTagId,
        keepAsAlias: parsed.keepAsAlias,
      },
      ipAddress: getClientIp(request),
    });

    return NextResponse.json({ tag: target });
  } catch (err) {
    return handleRouteError(err);
  }
}
