import { resolveCategory } from "@/lib/categories";
import { NextResponse } from "next/server";
import { and, asc, desc, eq, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { getDb, getSqlite } from "@/db";
import { generationJobs, prompts } from "@/db/schema";
import { getClientIp, getCurrentUser, logAudit, requireUser } from "@/lib/auth";
import { generateId } from "@/lib/crypto";
import { handleRouteError, jsonError } from "@/lib/http";
import {
  buildPromptVisibilityWhere,
  canPublishWithVisibility,
  canViewNsfw,
  syncMediaVisibility,
} from "@/lib/permissions";
import { buildPromptTagFilter, countMatchingPromptTags } from "@/lib/prompt-tag-filter";
import {
  getPromptByIdHydrated,
  hydratePrompts,
  setPromptTags,
  verifyMediaForPrompt,
} from "@/lib/prompts-service";
import { getPublicSiteSettings } from "@/lib/settings";
import { syncPromptSidecar } from "@/lib/storage/sidecar";
import { buildNsfwExcludeWhere } from "@/lib/nsfw-query";
import {
  VISIBILITIES,
  type Visibility,
} from "@/types/api";

export const dynamic = "force-dynamic";

const createPromptSchema = z.object({
  title: z.string().trim().min(1, "标题不能为空").max(120, "标题最多 120 字"),
  category: z.string().trim().min(1, "分类不能为空").max(40, "分类最多 40 字"),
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
  sourceType: z.enum(["MANUAL", "GENERATED"]).optional(),
  generationJobId: z.string().trim().max(80).nullable().optional(),
  deduplicateGeneration: z.boolean().optional(),
});

export async function GET(request: Request) {
  try {
    const user = await getCurrentUser();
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

    const baseConditions: SQL[] = [];
    const visWhere = buildPromptVisibilityWhere(user, site);
    if (visWhere) baseConditions.push(visWhere);
    const includeNsfw = url.searchParams.get("includeNsfw") === "1" && canViewNsfw(user, site);
    if (!includeNsfw) {
      baseConditions.push(buildNsfwExcludeWhere());
    }

    if (mineParam === "true" || mineParam === "1") {
      if (!user) {
        baseConditions.push(sql`1 = 0`);
      } else {
        baseConditions.push(eq(prompts.authorId, user.id));
      }
    }

    if (
      visibilityParam &&
      (VISIBILITIES as readonly string[]).includes(visibilityParam)
    ) {
      baseConditions.push(eq(prompts.visibility, visibilityParam as Visibility));
    }

    const tagFilter = buildPromptTagFilter(url.searchParams);
    if (tagFilter) baseConditions.push(tagFilter);

    if (q) {
      const pattern = `%${q.toLowerCase()}%`;
      baseConditions.push(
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

    const baseWhere =
      baseConditions.length > 0 ? and(...baseConditions) : undefined;

    // Category counts under current search/visibility/tag/mine scope
    const countRows = db
      .select({
        category: prompts.category,
        count: sql<number>`count(*)`,
      })
      .from(prompts)
      .where(baseWhere)
      .groupBy(prompts.category)
      .all();

    const categoryCounts: Record<string, number> = Object.assign(Object.create(null), {
      ALL: 0,
      POSE: 0,
      OUTFIT: 0,
      SUBJECT: 0,
      EXPRESSION: 0,
      HAIR: 0,
      SCENE: 0,
      FULL: 0,
    });
    for (const r of countRows) {
      const cnt = Number(r.count ?? 0);
      if (r.category !== "ALL") categoryCounts[r.category] = cnt;
      categoryCounts.ALL += cnt;
    }

    const listConditions = [...baseConditions];
    const trimmedCategory = categoryParam.trim();
    if (trimmedCategory && trimmedCategory !== "ALL") {
      listConditions.push(eq(prompts.category, resolveCategory(trimmedCategory)));
    }
    const listWhere =
      listConditions.length > 0 ? and(...listConditions) : undefined;

    const totalRow = db
      .select({ count: sql<number>`count(*)` })
      .from(prompts)
      .where(listWhere)
      .get();
    const total = Number(totalRow?.count ?? 0);
    const totalPages = total === 0 ? 0 : Math.ceil(total / pageSize);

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
      .where(listWhere)
      .orderBy(...orderBy)
      .limit(pageSize)
      .offset((page - 1) * pageSize)
      .all();

    const items = hydratePrompts(rows, user);
    const tagCounts = url.searchParams.get("includeTagCounts") === "1"
      ? countMatchingPromptTags(listWhere)
      : undefined;

    return NextResponse.json({
      items,
      total,
      page,
      pageSize,
      totalPages,
      categoryCounts,
      tagCounts,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireUser();
    if (auth.error) return auth.error;

    const body = await request.json();
    const data = createPromptSchema.parse(body);

    const site = getPublicSiteSettings();
    const visibility: Visibility = data.visibility ?? site.defaultVisibility;
    if (!canPublishWithVisibility(auth.user, visibility)) {
      return jsonError(
        visibility === "PUBLIC"
          ? "当前账号无权直接发布公开参考"
          : visibility === "AUTH_ONLY"
            ? "当前账号无权发布仅登录可见参考"
            : "当前账号无权新建参考",
        403,
        "PERMISSION_DENIED"
      );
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
    const result = getSqlite().transaction(() => {
      if (data.deduplicateGeneration) {
        const jobId = data.generationJobId;
        if (data.sourceType !== "GENERATED" || !jobId || !coverMediaId) {
          return { error: jsonError("缺少生成记录或封面", 400, "INVALID_GENERATION_REF") };
        }
        const existing = db.select({ id: prompts.id }).from(prompts).where(and(
          eq(prompts.authorId, user.id),
          eq(prompts.coverMediaId, coverMediaId),
          eq(prompts.sourceType, "GENERATED"),
          sql`json_extract(CASE WHEN json_valid(${prompts.sourceMeta}) THEN ${prompts.sourceMeta} END, '$.generationJobId') = ${jobId}`
        )).get();
        if (existing) return { existingId: existing.id };
        const job = db.select({ id: generationJobs.id }).from(generationJobs).where(and(
          eq(generationJobs.id, jobId),
          eq(generationJobs.userId, user.id),
          eq(generationJobs.outputMediaId, coverMediaId),
          eq(generationJobs.status, "SUCCEEDED")
        )).get();
        if (!job) return { error: jsonError("无权使用此生成结果", 400, "INVALID_GENERATION_REF") };
      }
      const mediaCheck = verifyMediaForPrompt(allMediaIds, user, visibility);
      if (!mediaCheck.valid) {
        return { error: jsonError(
          "引用的媒体资源不存在或无权使用",
          400,
          "INVALID_MEDIA_REF",
          { missingIds: mediaCheck.missingIds }
        ) };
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
          sourceType: data.sourceType ?? "MANUAL",
          sourceMeta: data.generationJobId
            ? JSON.stringify({ generationJobId: data.generationJobId })
            : null,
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
    if (result?.error) return result.error;
    if (result?.existingId) {
      return NextResponse.json({ item: getPromptByIdHydrated(result.existingId, user) });
    }

    logAudit({
      actorId: auth.user.id,
      action: "prompt.create",
      targetType: "prompt",
      targetId: id,
      detail: { title: data.title, category: data.category, visibility },
      ipAddress: getClientIp(request),
    });

    await syncPromptSidecar(id);

    const item = getPromptByIdHydrated(id, auth.user);
    return NextResponse.json({ item }, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
