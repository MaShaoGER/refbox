import { resolveCategory } from "@/lib/categories";
import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, getSqlite } from "@/db";
import { prompts } from "@/db/schema";
import { getClientIp, logAudit } from "@/lib/auth";
import { handleRouteError, jsonError } from "@/lib/http";
import { requirePatAuth } from "@/lib/pat";
import { withV1ApiLogging } from "@/lib/runtime-logs";
import {
  canEditPrompt,
  canPublishWithVisibility,
  canViewNsfw,
  canViewPrompt,
  syncMediaVisibility,
} from "@/lib/permissions";
import { isPromptRowNsfw } from "@/lib/nsfw-query";
import {
  getPromptByIdHydrated,
  hydratePrompts,
  parseExtraMediaIds,
  setPromptTags,
  verifyMediaForPrompt,
} from "@/lib/prompts-service";
import { getPublicSiteSettings } from "@/lib/settings";
import { deletePromptSidecar, syncPromptSidecar } from "@/lib/storage/sidecar";

export const dynamic = "force-dynamic";

const updateV1PromptSchema = z.object({
  title: z.string().trim().min(1, "标题不能为空").max(120).optional(),
  category: z.string().trim().min(1, "分类不能为空").max(40, "分类最多 40 字").optional(),
  visibility: z.enum(["PUBLIC", "AUTH_ONLY", "PRIVATE"]).optional(),
  promptZh: z.string().max(10000).optional(),
  promptEn: z.string().max(10000).optional(),
  negativePrompt: z.string().max(5000).optional(),
  notes: z.string().max(5000).optional(),
  modelHint: z.string().trim().max(120).nullable().optional(),
  aspectRatio: z.string().trim().max(24).nullable().optional(),
  coverMediaId: z.string().trim().nullable().optional(),
  extraMediaIds: z.array(z.string().trim()).max(12).optional(),
  tags: z.array(z.string().trim()).max(20).optional(),
  isFeatured: z.boolean().optional(),
  isNsfw: z.boolean().optional(),
});

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  return withV1ApiLogging(request, () => handleGet(request, context));
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  return withV1ApiLogging(request, () => handlePatch(request, context));
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  return withV1ApiLogging(request, () => handleDelete(request, context));
}

async function handleGet(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requirePatAuth(request, "prompts:read");
    if (auth.error) return auth.error;

    const { id } = await context.params;
    const db = getDb();
    const row = db.select().from(prompts).where(eq(prompts.id, id)).get();
    if (!row) {
      return jsonError("参考卡片不存在", 404, "NOT_FOUND");
    }

    const site = getPublicSiteSettings();
    if (!canViewPrompt(auth.user, row, site)) {
      return jsonError("无权查看该参考卡片", 403, "FORBIDDEN");
    }
    const allowNsfw = canViewNsfw(auth.user, site);
    const includeNsfw = new URL(request.url).searchParams.get("includeNsfw") === "1" && allowNsfw;
    if (isPromptRowNsfw(row.id, Boolean(row.isNsfw)) && !includeNsfw && !allowNsfw) {
      return jsonError("当前账号无权查看 NSFW 参考内容", 403, "NSFW_HIDDEN");
    }
    if (isPromptRowNsfw(row.id, Boolean(row.isNsfw)) && !includeNsfw) {
      return jsonError("该参考包含 NSFW 内容，请传入 includeNsfw=1 查看", 403, "NSFW_HIDDEN");
    }

    const item = hydratePrompts([row], auth.user)[0];
    return NextResponse.json({ item });
  } catch (err) {
    return handleRouteError(err);
  }
}

async function handlePatch(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requirePatAuth(request, "prompts:write");
    if (auth.error) return auth.error;

    const { id } = await context.params;
    const db = getDb();
    const body = await request.json();
    const data = updateV1PromptSchema.parse(body);

    const user = auth.user;
    const result = getSqlite().transaction(() => {
      const existing = db.select().from(prompts).where(eq(prompts.id, id)).get();
      if (!existing) {
        return jsonError("参考卡片不存在", 404, "NOT_FOUND");
      }

      if (!canEditPrompt(user, existing)) {
        return jsonError("仅创建者或管理员可编辑此卡片", 403, "FORBIDDEN");
      }

      const oldMediaIds = [
        ...(existing.coverMediaId ? [existing.coverMediaId] : []),
        ...parseExtraMediaIds(existing.extraMediaIds),
      ];

      const nextCoverMediaId =
        data.coverMediaId !== undefined
          ? data.coverMediaId || null
          : existing.coverMediaId;
      const nextExtraMediaIds =
        data.extraMediaIds !== undefined
          ? Array.from(
              new Set(
                data.extraMediaIds.filter((mid) => mid && mid !== nextCoverMediaId)
              )
            )
          : parseExtraMediaIds(existing.extraMediaIds);

      const nextMediaIds = [
        ...(nextCoverMediaId ? [nextCoverMediaId] : []),
        ...nextExtraMediaIds,
      ];

      const nextVisibility = data.visibility ?? existing.visibility;
      if (nextVisibility !== existing.visibility && !canPublishWithVisibility(user, nextVisibility)) {
        return jsonError("当前账号无权将卡片设为该可见性", 403, "PERMISSION_DENIED");
      }
      if (nextVisibility !== existing.visibility || data.coverMediaId !== undefined || data.extraMediaIds !== undefined) {
        const check = verifyMediaForPrompt(nextMediaIds, user, nextVisibility);
        if (!check.valid) {
          return jsonError("引用的媒体资源不存在或无权使用", 400, "INVALID_MEDIA_REF");
        }
      }

      const updates: Partial<typeof prompts.$inferInsert> = {
        updatedAt: Date.now(),
      };

      if (data.title !== undefined) updates.title = data.title;
      if (data.category !== undefined) updates.category = resolveCategory(data.category);
      if (data.visibility !== undefined) updates.visibility = data.visibility;
      if (data.promptZh !== undefined) updates.promptZh = data.promptZh;
      if (data.promptEn !== undefined) updates.promptEn = data.promptEn;
      if (data.negativePrompt !== undefined)
        updates.negativePrompt = data.negativePrompt;
      if (data.notes !== undefined) updates.notes = data.notes;
      if (data.modelHint !== undefined) updates.modelHint = data.modelHint || null;
      if (data.aspectRatio !== undefined)
        updates.aspectRatio = data.aspectRatio || null;
      if (data.coverMediaId !== undefined) updates.coverMediaId = nextCoverMediaId;
      if (data.extraMediaIds !== undefined) {
        updates.extraMediaIds = JSON.stringify(nextExtraMediaIds);
      }
      if (data.isFeatured !== undefined && user.role === "ADMIN") {
        updates.isFeatured = data.isFeatured;
      }
      if (data.isNsfw !== undefined) {
        updates.isNsfw = data.isNsfw;
      }

      db.update(prompts).set(updates).where(eq(prompts.id, id)).run();

      if (data.tags !== undefined) {
        setPromptTags(id, data.tags);
      }

      if (nextVisibility !== existing.visibility || data.coverMediaId !== undefined || data.extraMediaIds !== undefined) {
        syncMediaVisibility([...oldMediaIds, ...nextMediaIds], user);
      }
      return { nextVisibility };
    }).immediate();
    if (result instanceof NextResponse) return result;
    const { nextVisibility } = result;

    logAudit({
      actorId: auth.user.id,
      action: "v1.prompt.update",
      targetType: "prompt",
      targetId: id,
      detail: { visibility: nextVisibility, patId: auth.pat.id },
      ipAddress: getClientIp(request),
    });

    await syncPromptSidecar(id);

    const item = getPromptByIdHydrated(id, auth.user);
    return NextResponse.json({ item });
  } catch (err) {
    return handleRouteError(err);
  }
}

async function handleDelete(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requirePatAuth(request, "prompts:write");
    if (auth.error) return auth.error;

    const { id } = await context.params;
    const db = getDb();
    const user = auth.user;
    const existing = getSqlite().transaction(() => {
      const existing = db.select().from(prompts).where(eq(prompts.id, id)).get();
      if (!existing) {
        return jsonError("参考卡片不存在", 404, "NOT_FOUND");
      }

      if (!canEditPrompt(user, existing)) {
        return jsonError("仅创建者或管理员可删除此卡片", 403, "FORBIDDEN");
      }

      db.delete(prompts).where(eq(prompts.id, id)).run();
      syncMediaVisibility([
        ...(existing.coverMediaId ? [existing.coverMediaId] : []),
        ...parseExtraMediaIds(existing.extraMediaIds),
      ], user);
      return existing;
    }).immediate();
    if (existing instanceof NextResponse) return existing;

    logAudit({
      actorId: auth.user.id,
      action: "v1.prompt.delete",
      targetType: "prompt",
      targetId: id,
      detail: { title: existing.title, patId: auth.pat.id },
      ipAddress: getClientIp(request),
    });

    await deletePromptSidecar(existing.coverMediaId, id);

    return NextResponse.json({ ok: true, id });
  } catch (err) {
    return handleRouteError(err);
  }
}
