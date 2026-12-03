import { and, or, sql, type SQL } from "drizzle-orm";
import { prompts } from "@/db/schema";

function buildKeywordClause(token: string): SQL {
  const pattern = `%${token.toLowerCase()}%`;
  const matchesTag = sql`EXISTS (
    SELECT 1 FROM prompt_tags pt
    INNER JOIN tags t ON t.id = pt.tag_id
    WHERE pt.prompt_id = ${prompts.id}
      AND (lower(t.name) LIKE ${pattern} OR lower(t.slug) LIKE ${pattern})
  )`;

  // The trigram index can match terms containing at least three characters.
  if (Array.from(token).length >= 3) {
    const phrase = `"${token.replace(/"/g, '""')}"`;
    return or(
      sql`${prompts.id} IN (
        SELECT p.id FROM prompts_fts f
        INNER JOIN prompts p ON p.rowid = f.rowid
        WHERE prompts_fts MATCH ${phrase}
      )`,
      matchesTag
    )!;
  }

  return or(
    sql`lower(${prompts.title}) LIKE ${pattern}`,
    sql`lower(${prompts.promptZh}) LIKE ${pattern}`,
    sql`lower(${prompts.promptEn}) LIKE ${pattern}`,
    sql`lower(${prompts.notes}) LIKE ${pattern}`,
    sql`lower(coalesce(${prompts.modelHint}, '')) LIKE ${pattern}`,
    matchesTag
  )!;
}

export function buildPromptKeywordWhere(rawQuery: string): SQL | undefined {
  const tokens = rawQuery.trim().split(/\s+/).filter(Boolean);
  return and(...tokens.map(buildKeywordClause));
}
