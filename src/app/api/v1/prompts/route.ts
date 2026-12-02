import { resolveCategory } from "@/lib/categories";
import { NextResponse } from "next/server";
import { and, asc, desc, eq, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { getDb, getSqlite } from "@/db";
import { prompts } from "@/db/schema";
import { getClientIp, logAudit } from "@/lib/auth";
import { generateId } from "@/lib/crypto";
import { handleRouteError, jsonError } from "@/lib/http";
import { requirePatAuth } from "@/lib/pat";
import {
  buildPromptVisibilityWhere,
  canPublishWithVisibility,
  canViewNsfw,
  syncMediaVisibility,
} from "@/lib/permissions";
import { buildNsfwExcludeWhere } from "@/lib/nsfw-query";
import { buildPromptTagFilter } from "@/lib/prompt-tag-filter";
import {
  getPromptByIdHydrated,
  hydratePrompts,
  setPromptTags,
  verifyMediaForPrompt,
} from "@/lib/prompts-service";
import { getPublicSiteSettings } from "@/lib/settings";
import { syncPromptSidecar } from "@/lib/storage/sidecar";
import {
  VISIBILITIES,
  type Visibility,
} from "@/types/api";

export const dynamic = "force-dynamic";

const createV1PromptSchema = z.object({
  title: z.string().trim().min(1, "标题不能为空").max(120, "标题最多 120 字"),
  category: z.string().trim().min(1, "分类不能为空").max(40, "分类最多 40 字").default("FULL"),
  visibility: z.enum(["PUBLIC", "AUTH_ONLY", "PRIVATE"]).optional(),
  promptZh: z.string().max(10000).optional().default(""),
  promptEn: z.string().max(10000).optional().default(""),
  negativePrompt: z.string().max(5000).optional().default(""),
  notes: z.string().max(5000).optional().default(""),
  modelHint: z.string().trim().max(120).nullable().optional(),
  aspectRatio: z.string().trim().max(24).nullable().optional(),
  coverMediaId: z.string().trim().nullable().optional(),
  extraMediaIds: z.array(z.string().trim()).max(12).optional().default([]),
  tags: z.array(z.string().trim()).max(20).optional().default([]),
  isFeatured: z.boolean().optional(),
  isNsfw: z.boolean().optional(),
});

export async function GET(request: Request) {
  try {
    const auth = await requirePatAuth(request, "prompts:read");
    if (auth.error) return auth.error;

    const site = getPublicSiteSettings();
    const db = getDb();

    const url = new URL(request.url);
    const q = (url.searchParams.get("q") || "").trim();
    const categoryParam = url.searchParams.get("category") || "ALL";
    const visibilityParam = url.searchParams.get("visibility") || "";
    const mineParam = url.searchParams.get("mine");
    const sortParam = url.searchParams.get("sort") || "latest";
    const page = Math.max(1, parseInt(url.searchParams.get("page") || "1", 10) || 1);
    const pageSize = Math.min(
      120,
      Math.max(1, parseInt(url.searchParams.get("pageSize") || "24", 10) || 24)
    );

    const conditions: SQL[] = [];
    const visWhere = buildPromptVisibilityWhere(auth.user, site);
    if (visWhere) conditions.push(visWhere);
    const includeNsfw = url.searchParams.get("includeNsfw") === "1" && canViewNsfw(auth.user, site);
    const nsfwOnly = url.searchParams.get("nsfwOnly") === "1" && canViewNsfw(auth.user, site);
    if (nsfwOnly) {
      conditions.push(eq(prompts.isNsfw, true));
    } else if (!includeNsfw) {
      conditions.push(buildNsfwExcludeWhere());
    }

    if (mineParam === "true" || mineParam === "1") {
      conditions.push(eq(prompts.authorId, auth.user.id));
    }

    if (
      visibilityParam &&
      (VISIBILITIES as readonly string[]).includes(visibilityParam)
    ) {
      conditions.push(eq(prompts.visibility, visibilityParam as Visibility));
    }

    const trimmedCategory = categoryParam.trim();
    if (trimmedCategory && trimmedCategory !== "ALL") {
      conditions.push(eq(prompts.category, resolveCategory(trimmedCategory)));
    }

    const tagFilter = buildPromptTagFilter(url.searchParams);
    if (tagFilter) conditions.push(tagFilter);

    if (q) {
      const pattern = `%${q.toLowerCase()}%`;
      conditions.push(
        or(
          sql`lower(${prompts.title}) LIKE ${pattern}`,
          sql`lower(${prompts.promptZh}) LIKE ${pattern}`,
          sql`lower(${prompts.promptEn}) LIKE ${pattern}`,
          sql`lower(${prompts.notes}) LIKE ${pattern}`,
          sql`lower(coalesce(${prompts.modelHint}, '')) LIKE ${pattern}`,
          sql`EXISTS (
            SELECT 1 FROM prompt_tags pt
            INNER JOIN tags t ON t.id = pt.tag_id
            WHERE pt.prompt_id = ${prompts.id}
              AND (lower(t.name) LIKE ${pattern} OR lower(t.slug) LIKE ${pattern})
          )`
        )!
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const totalRow = db
      .select({ count: sql<number>`count(*)` })
      .from(prompts)
      .where(whereClause)
      .get();
    const total = Number(totalRow?.count ?? 0);

    const orderBy =
      sortParam === "popular"
        ? [desc(prompts.copyCount), desc(prompts.createdAt)]
        : sortParam === "featured"
          ? [desc(prompts.isFeatured), desc(prompts.createdAt)]
          : sortParam === "oldest"
            ? [asc(prompts.createdAt)]
            : [desc(prompts.createdAt)];

    const rows = db
      .select()
      .from(prompts)
      .where(whereClause)
      .orderBy(...orderBy)
      .limit(pageSize)
      .offset((page - 1) * pageSize)
      .all();

    const items = hydratePrompts(rows, auth.user);

    return NextResponse.json({
      items,
      total,
      page,
      pageSize,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requirePatAuth(request, "prompts:write");
    if (auth.error) return auth.error;

    const body = await request.json();
    const data = createV1PromptSchema.parse(body);

    const site = getPublicSiteSettings();
    const visibility: Visibility = data.visibility ?? site.defaultVisibility;
    if (!canPublishWithVisibility(auth.user, visibility)) {
      return jsonError("当前账号无权以此可见性发布参考卡片", 403, "PERMISSION_DENIED");
    }

    const coverMediaId = data.coverMediaId || null;
    const extraMediaIds = Array.from(
      new Set((data.extraMediaIds || []).filter((id) => id && id !== coverMediaId))
    );
    const allMediaIds = [
      ...(coverMediaId ? [coverMediaId] : []),
      ...extraMediaIds,
    ];

    const db = getDb();
    const id = generateId();
    const now = Date.now();
    const isFeatured =
      auth.user.role === "ADMIN" ? Boolean(data.isFeatured) : false;

    const user = auth.user;
    const validationError = getSqlite().transaction(() => {
      const mediaCheck = verifyMediaForPrompt(allMediaIds, user, visibility);
      if (!mediaCheck.valid) {
        return jsonError(
          "引用的媒体资源不存在或无权使用",
          400,
          "INVALID_MEDIA_REF",
          { missingIds: mediaCheck.missingIds }
        );
      }

      db.insert(prompts)
        .values({
          id,
          title: data.title,
          category: resolveCategory(data.category),
          visibility,
          promptZh: data.promptZh ?? "",
          promptEn: data.promptEn ?? "",
          negativePrompt: data.negativePrompt ?? "",
          notes: data.notes ?? "",
          modelHint: data.modelHint || null,
          aspectRatio: data.aspectRatio || null,
          coverMediaId,
          extraMediaIds: JSON.stringify(extraMediaIds),
          sourceType: "API",
          sourceMeta: JSON.stringify({ patId: auth.pat.id }),
          authorId: auth.user.id,
          isFeatured,
          isNsfw: Boolean(data.isNsfw),
          copyCount: 0,
          createdAt: now,
          updatedAt: now,
        })
        .run();

      setPromptTags(id, data.tags ?? []);
      syncMediaVisibility(allMediaIds, user);
      return null;
    }).immediate();
    if (validationError) return validationError;

    logAudit({
      actorId: auth.user.id,
      action: "v1.prompt.create",
      targetType: "prompt",
      targetId: id,
      detail: {
        title: data.title,
        category: data.category,
        visibility,
        patId: auth.pat.id,
      },
      ipAddress: getClientIp(request),
    });

    await syncPromptSidecar(id);

    const item = getPromptByIdHydrated(id, auth.user);
    return NextResponse.json({ item }, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
