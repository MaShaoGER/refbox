import { eq, sql, type SQL } from "drizzle-orm";
import { getDb } from "@/db";
import { prompts, promptTags, tagAliases, tags } from "@/db/schema";

export function buildPromptTagFilter(params: URLSearchParams): SQL | undefined {
  const legacyTag = params.get("tag")?.trim() ?? "";
  const csv = params.get("tags")?.trim();
  const hasExplicitNames = params.has("selectedTag");
  // Explicit selections preserve commas within tag names. Keep the existing CSV and single-tag forms.
  const names = hasExplicitNames ? params.getAll("selectedTag") :
    !csv || csv === legacyTag ? [legacyTag] :
      legacyTag && csv.startsWith(`${legacyTag},`)
        ? [legacyTag, ...csv.slice(legacyTag.length + 1).split(",")]
        : csv.split(",");

  const required = new Map<string, string>();
  for (const name of names) {
    const trimmed = name.trim();
    if (trimmed) required.set(trimmed.toLowerCase(), trimmed);
  }
  if (required.size === 0) return undefined;

  const slugMatch = hasExplicitNames ? sql`` : sql`OR lower(${tags.slug}) = required_tag.key`;
  return sql`NOT EXISTS (
    SELECT 1 FROM json_each(${JSON.stringify(Object.fromEntries(required))}) AS required_tag
    WHERE NOT EXISTS (
      SELECT 1 FROM ${promptTags}
      INNER JOIN ${tags} ON ${tags.id} = ${promptTags.tagId}
      WHERE ${promptTags.promptId} = ${prompts.id}
        AND (${tags.name} = required_tag.value
          OR lower(${tags.name}) = required_tag.key
          OR EXISTS (
            SELECT 1 FROM ${tagAliases}
            WHERE ${tagAliases.tagId} = ${tags.id}
              AND ${tagAliases.aliasKey} = required_tag.key
          )
          ${slugMatch})
    )
  )`;
}

export function countMatchingPromptTags(where: SQL | undefined): Record<string, number> {
  const db = getDb();
  const matches = db.$with("matched_prompts").as(
    db.select({ id: prompts.id }).from(prompts).where(where)
  );
  const rows = db.with(matches)
    .select({ tagId: promptTags.tagId, count: sql<number>`count(*)` })
    .from(matches)
    .innerJoin(promptTags, eq(promptTags.promptId, matches.id))
    .groupBy(promptTags.tagId)
    .all();
  return Object.fromEntries(rows.map(({ tagId, count }) => [tagId, Number(count)]));
}
