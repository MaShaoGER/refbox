import { NextResponse } from "next/server";
import { desc, eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { promptTags, tags } from "@/db/schema";
import { listCategories } from "@/lib/categories";
import { handleRouteError } from "@/lib/http";
import { requirePatAuth } from "@/lib/pat";
import { getQuickTagsConfig } from "@/lib/quick-tags";
import { withV1ApiLogging } from "@/lib/runtime-logs";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return withV1ApiLogging(request, async () => {
    try {
      const auth = await requirePatAuth(request, "prompts:read");
      if (auth.error) return auth.error;

      const categories = listCategories();
      const quickTags = getQuickTagsConfig(auth.user).scopes;
      const db = getDb();
      const popularTags = db
        .select({
          id: tags.id,
          name: tags.name,
          slug: tags.slug,
          color: tags.color,
          promptCount: sql<number>`count(${promptTags.promptId})`,
        })
        .from(tags)
        .leftJoin(promptTags, eq(promptTags.tagId, tags.id))
        .groupBy(tags.id)
        .orderBy(desc(sql`count(${promptTags.promptId})`), tags.name)
        .limit(60)
        .all()
        .map((t) => ({
          ...t,
          promptCount: Number(t.promptCount ?? 0),
        }));

      return NextResponse.json({
        categories,
        popularTags,
        quickTags,
      });
    } catch (err) {
      return handleRouteError(err);
    }
  });
}
