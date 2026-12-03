import { NextResponse } from "next/server";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { prompts, promptTags, tagAliases, tags } from "@/db/schema";
import { resolveCategory } from "@/lib/categories";
import { handleRouteError } from "@/lib/http";
import { requirePatAuth } from "@/lib/pat";
import { withV1ApiLogging } from "@/lib/runtime-logs";
import { buildPromptVisibilityWhere, canViewNsfw } from "@/lib/permissions";
import { getPublicSiteSettings } from "@/lib/settings";
import { filterNsfwTags } from "@/lib/nsfw";
import { buildNsfwExcludeWhere } from "@/lib/nsfw-query";
import { parseTagMeta } from "@/lib/tags-service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return withV1ApiLogging(request, () => handleGet(request));
}

async function handleGet(request: Request) {
  try {
    const auth = await requirePatAuth(request, "prompts:read");
    if (auth.error) return auth.error;

    const site = getPublicSiteSettings();
    const db = getDb();

    const url = new URL(request.url);
    const categoryParam = (url.searchParams.get("category") || "").trim();
    const category = categoryParam && categoryParam !== "ALL" ? categoryParam : null;
    const namespace = (url.searchParams.get("namespace") || "").trim();
    const includeNsfw = url.searchParams.get("includeNsfw") === "1" && canViewNsfw(auth.user, site);

    const conditions = [];
    const visWhere = buildPromptVisibilityWhere(auth.user, site);
    if (visWhere) conditions.push(visWhere);
    if (!includeNsfw) conditions.push(buildNsfwExcludeWhere());
    if (category) conditions.push(eq(prompts.category, resolveCategory(category)));
    if (namespace) conditions.push(eq(tags.namespace, namespace));

    const rows = db
      .select({
        id: tags.id,
        name: tags.name,
        slug: tags.slug,
        color: tags.color,
        namespace: tags.namespace,
        parentId: tags.parentId,
        metaJson: tags.metaJson,
        promptCount: sql<number>`count(distinct ${prompts.id})`,
      })
      .from(tags)
      .innerJoin(promptTags, eq(tags.id, promptTags.tagId))
      .innerJoin(prompts, eq(promptTags.promptId, prompts.id))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .groupBy(tags.id)
      .orderBy(desc(sql`count(distinct ${prompts.id})`), tags.name)
      .all();

    const tagIds = rows.map((r) => r.id);
    const aliasRows =
      tagIds.length > 0
        ? db
            .select({ tagId: tagAliases.tagId, alias: tagAliases.alias })
            .from(tagAliases)
            .where(inArray(tagAliases.tagId, tagIds))
            .all()
        : [];
    const aliasesByTag = new Map<string, string[]>();
    for (const a of aliasRows) {
      const list = aliasesByTag.get(a.tagId) ?? [];
      list.push(a.alias);
      aliasesByTag.set(a.tagId, list);
    }

    const mapped = rows.map((r) => ({
      id: r.id,
      name: r.name,
      slug: r.slug,
      color: r.color ?? null,
      namespace: r.namespace ?? null,
      parentId: r.parentId ?? null,
      aliases: aliasesByTag.get(r.id) ?? [],
      meta: parseTagMeta(r.metaJson),
      promptCount: Number(r.promptCount ?? 0),
    }));

    return NextResponse.json({
      items: includeNsfw ? mapped : filterNsfwTags(mapped),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
