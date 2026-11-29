import { NextResponse } from "next/server";
import { and, desc, eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { prompts, promptTags, tags } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { handleRouteError } from "@/lib/http";
import { buildPromptVisibilityWhere } from "@/lib/permissions";
import { getPublicSiteSettings } from "@/lib/settings";
import { PROMPT_CATEGORIES, type PromptCategory } from "@/types/api";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const user = await getCurrentUser();
    const site = getPublicSiteSettings();
    const db = getDb();

    const url = new URL(request.url);
    const categoryParam = url.searchParams.get("category");
    const category =
      categoryParam &&
      (PROMPT_CATEGORIES as readonly string[]).includes(categoryParam)
        ? (categoryParam as PromptCategory)
        : null;

    const conditions = [];
    const visWhere = buildPromptVisibilityWhere(user, site);
    if (visWhere) conditions.push(visWhere);
    if (category) conditions.push(eq(prompts.category, category));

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

    return NextResponse.json({
      items: rows.map((r) => ({
        id: r.id,
        name: r.name,
        slug: r.slug,
        color: r.color ?? null,
        promptCount: Number(r.promptCount ?? 0),
      })),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
