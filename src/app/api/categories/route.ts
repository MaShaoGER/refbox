import { NextResponse } from "next/server";
import { and } from "drizzle-orm";
import { getDb } from "@/db";
import { prompts } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { buildPromptVisibilityWhere, canViewNsfw } from "@/lib/permissions";
import { listCategories } from "@/lib/categories";
import { handleRouteError } from "@/lib/http";
import { buildNsfwExcludeWhere } from "@/lib/nsfw-query";
import { getPublicSiteSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await getCurrentUser();
    const site = getPublicSiteSettings();
    const visWhere = buildPromptVisibilityWhere(user, site);
    const conditions = [];
    if (visWhere) conditions.push(visWhere);
    if (!canViewNsfw(user, site)) {
      conditions.push(buildNsfwExcludeWhere());
    }
    const visible = getDb()
      .selectDistinct({ key: prompts.category })
      .from(prompts)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(prompts.category)
      .all();
    return NextResponse.json({ items: listCategories(false, visible.map(({ key }) => key)) }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
