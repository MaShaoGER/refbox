import { and, eq, or, inArray, sql, type SQL } from "drizzle-orm";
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
        AND (
          lower(trim(t.name)) IN (${NSFW_TAG_SQL_LIST})
          OR (json_valid(t.meta_json) AND json_extract(t.meta_json, '$.isNsfw') = 1)
        )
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
        or(
          inArray(sql`lower(trim(${tags.name}))`, [...NSFW_TAG_KEYWORDS]),
          sql`(json_valid(${tags.metaJson}) AND json_extract(${tags.metaJson}, '$.isNsfw') = 1)`
        )
      )
    )
    .get();
  return Boolean(row);
}
