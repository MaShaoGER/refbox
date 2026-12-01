import { NextResponse } from "next/server";
import { and, desc, eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { prompts, promptTags, tags } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { resolveCategory } from "@/lib/categories";
import { handleRouteError } from "@/lib/http";
import { buildPromptVisibilityWhere } from "@/lib/permissions";
import { getPublicSiteSettings } from "@/lib/settings";
import { filterNsfwTags } from "@/lib/nsfw";
import { buildNsfwExcludeWhere } from "@/lib/nsfw-query";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const user = await getCurrentUser();
    const site = getPublicSiteSettings();
    const db = getDb();

    const url = new URL(request.url);
    const categoryParam = (url.searchParams.get("category") || "").trim();
    const category = categoryParam && categoryParam !== "ALL" ? categoryParam : null;
    const includeNsfw = url.searchParams.get("includeNsfw") === "1";

    const conditions = [];
    const visWhere = buildPromptVisibilityWhere(user, site);
    if (visWhere) conditions.push(visWhere);
    if (!includeNsfw) conditions.push(buildNsfwExcludeWhere());
    if (category) conditions.push(eq(prompts.category, resolveCategory(category)));

    const rows = db
      .select({
        id: tags.id,
        name: tags.name,
        slug: tags.slug,
        color: tags.color,
        promptCount: sql<number>`count(distinct ${prompts.id})`,
      })
      .from(tags)
      .innerJoin(promptTags, eq(tags.id, promptTags.tagId))
      .innerJoin(prompts, eq(promptTags.promptId, prompts.id))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .groupBy(tags.id)
      .orderBy(desc(sql`count(distinct ${prompts.id})`), tags.name)
      .all();

    const mapped = rows.map((r) => ({
      id: r.id,
      name: r.name,
      slug: r.slug,
      color: r.color ?? null,
      promptCount: Number(r.promptCount ?? 0),
    }));

    return NextResponse.json({
      items: includeNsfw ? mapped : filterNsfwTags(mapped),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
