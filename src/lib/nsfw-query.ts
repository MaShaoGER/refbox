import { and, eq, inArray, sql, type SQL } from "drizzle-orm";
import { getDb } from "@/db";
import { prompts, promptTags, tags } from "@/db/schema";
import { NSFW_TAG_KEYWORDS } from "./nsfw";

const NSFW_TAG_SQL_LIST = sql.join(
  NSFW_TAG_KEYWORDS.map((kw) => sql`${kw}`),
  sql`, `
);

export function buildNsfwExcludeWhere(): SQL {
  return and(
    eq(prompts.isNsfw, false),
    sql`NOT EXISTS (
      SELECT 1 FROM prompt_tags pt
      INNER JOIN tags t ON t.id = pt.tag_id
      WHERE pt.prompt_id = ${prompts.id}
        AND lower(trim(t.name)) IN (${NSFW_TAG_SQL_LIST})
    )`
  )!;
}

export function isPromptRowNsfw(promptId: string, isNsfwFlag: boolean): boolean {
  if (isNsfwFlag) return true;
  const db = getDb();
  const row = db
    .select({ id: tags.id })
    .from(promptTags)
    .innerJoin(tags, eq(tags.id, promptTags.tagId))
    .where(
      and(
        eq(promptTags.promptId, promptId),
        inArray(sql`lower(trim(${tags.name}))`, [...NSFW_TAG_KEYWORDS])
      )
    )
    .get();
  return Boolean(row);
}
