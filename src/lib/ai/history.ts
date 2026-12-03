import { z } from "zod";
import { inArray } from "drizzle-orm";
import { getDb, getSqlite } from "@/db";
import { mediaAssets } from "@/db/schema";
import { toMediaAssetDTO } from "@/lib/prompts-service";
import type {
  GenerationHistoryDetail,
  GenerationHistoryResponse,
  GenerationHistoryTurn,
} from "@/types/api";

const pageSchema = z.coerce.number().int().min(1).max(1_000_000).default(1);
const timestamp = z.coerce.number().int().min(0).max(8_640_000_000_000_000).optional();

export const generationHistoryQuery = z.object({
  page: pageSchema,
  from: timestamp,
  until: timestamp,
  tag: z.string().trim().min(1).max(80).optional(),
}).refine(({ from, until }) =>
  from === undefined || until === undefined || from < until, "开始日期不能晚于结束日期"
);

export const historyDetailQuery = z.object({ page: pageSchema });

type HistoryQuery = z.infer<typeof generationHistoryQuery>;
type TurnRow = Omit<GenerationHistoryTurn, "outputMedia" | "candidatesCount"> & {
  outputMediaId: string | null;
  candidatesJson: string | null;
};
type GroupRow = TurnRow & { groupId: string; roundCount: number; updatedAt: number };

const TURN_FIELDS = `
  j.id, j.prompt, j.negative_prompt AS negativePrompt, j.model_id AS modelId,
  j.parent_job_id AS parentJobId, j.candidates_json AS candidatesJson,
  j.output_media_id AS outputMediaId, j.status, j.error_message AS errorMessage,
  j.created_at AS createdAt, j.completed_at AS completedAt
`;

const SAVED_GENERATION = `
  p.author_id = j.user_id AND p.cover_media_id = j.output_media_id
  AND p.source_type = 'GENERATED'
  AND json_extract(CASE WHEN json_valid(p.source_meta) THEN p.source_meta END, '$.generationJobId') = j.id
`;

function countCandidates(raw: string | null): number {
  if (!raw) return 0;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.length : 0;
  } catch {
    return 0;
  }
}

function historyTurns(rows: TurnRow[]): GenerationHistoryTurn[] {
  const ids = [...new Set(rows.flatMap(({ outputMediaId }) => outputMediaId ? [outputMediaId] : []))];
  const assets = ids.length ? getDb().select().from(mediaAssets).where(inArray(mediaAssets.id, ids)).all() : [];
  const mediaById = new Map(assets.map((item) => [item.id, toMediaAssetDTO(item)]));
  return rows.map((row) => ({
    id: row.id,
    parentJobId: row.parentJobId ?? null,
    candidatesCount: countCandidates(row.candidatesJson),
    prompt: row.prompt,
    negativePrompt: row.negativePrompt,
    modelId: row.modelId,
    status: row.status,
    errorMessage: row.errorMessage,
    createdAt: row.createdAt,
    completedAt: row.completedAt,
    outputMedia: row.outputMediaId ? mediaById.get(row.outputMediaId) ?? null : null,
  }));
}

export function listGenerationHistory(userId: string, query: HistoryQuery): GenerationHistoryResponse {
  const sqlite = getSqlite();
  const pageSize = 18;
  const conditions = ["j.user_id = @userId"];
  const params: Record<string, string | number> = { userId };
  if (query.from !== undefined) {
    conditions.push("j.created_at >= @from");
    params.from = query.from;
  }
  if (query.until !== undefined) {
    conditions.push("j.created_at < @until");
    params.until = query.until;
  }
  if (query.tag) {
    conditions.push(`EXISTS (
      SELECT 1 FROM prompts AS p JOIN prompt_tags AS pt ON pt.prompt_id = p.id
      WHERE ${SAVED_GENERATION} AND pt.tag_id = @tag
    )`);
    params.tag = query.tag;
  }

  const matching = `
    WITH matching AS (
      SELECT DISTINCT coalesce(j.group_id, j.id) AS id
      FROM generation_jobs AS j WHERE ${conditions.join(" AND ")}
    )
  `;

  return sqlite.transaction(() => {
    const { count: total } = sqlite.prepare(`${matching} SELECT count(*) AS count FROM matching`)
      .get(params) as { count: number };
    const rows = sqlite.prepare(`
      ${matching}, groups AS (
        SELECT matching.id, count(*) AS roundCount, max(j.created_at) AS updatedAt
        FROM matching JOIN generation_jobs AS j
          ON j.user_id = @userId AND coalesce(j.group_id, j.id) = matching.id
        GROUP BY matching.id
        ORDER BY updatedAt DESC, matching.id DESC
        LIMIT @limit OFFSET @offset
      )
      SELECT groups.id AS groupId, groups.roundCount, groups.updatedAt, ${TURN_FIELDS}
      FROM groups JOIN generation_jobs AS j ON j.id = COALESCE(
        (
          SELECT candidate.id FROM generation_jobs AS candidate
          WHERE candidate.user_id = @userId AND coalesce(candidate.group_id, candidate.id) = groups.id
            AND candidate.status = 'SUCCEEDED' AND candidate.output_media_id IS NOT NULL
          ORDER BY candidate.created_at DESC, candidate.id DESC LIMIT 1
        ), (
          SELECT candidate.id FROM generation_jobs AS candidate
          WHERE candidate.user_id = @userId AND coalesce(candidate.group_id, candidate.id) = groups.id
          ORDER BY candidate.created_at DESC, candidate.id DESC LIMIT 1
        )
      )
      ORDER BY groups.updatedAt DESC, groups.id DESC
    `).all({ ...params, limit: pageSize, offset: (query.page - 1) * pageSize }) as GroupRow[];
    const tags = sqlite.prepare(`
      SELECT DISTINCT t.id, t.name
      FROM generation_jobs AS j JOIN prompts AS p ON ${SAVED_GENERATION}
      JOIN prompt_tags AS pt ON pt.prompt_id = p.id JOIN tags AS t ON t.id = pt.tag_id
      WHERE j.user_id = ? ORDER BY t.name
    `).all(userId) as GenerationHistoryResponse["tags"];
    const covers = historyTurns(rows);

    return {
      items: rows.map(({ groupId, roundCount, updatedAt }, i) => ({
        id: groupId, roundCount, updatedAt, cover: covers[i],
      })),
      tags,
      total,
      totalPages: Math.ceil(total / pageSize),
    };
  })();
}

export function getGenerationHistoryGroup(userId: string, id: string, page: number): GenerationHistoryDetail | null {
  const sqlite = getSqlite();
  const pageSize = 16;
  const where = "j.user_id = ? AND coalesce(j.group_id, j.id) = ?";
  return sqlite.transaction(() => {
    const { count: total } = sqlite.prepare(`SELECT count(*) AS count FROM generation_jobs AS j WHERE ${where}`)
      .get(userId, id) as { count: number };
    if (!total) return null;
    const rows = sqlite.prepare(`
      SELECT ${TURN_FIELDS} FROM generation_jobs AS j WHERE ${where}
      ORDER BY j.created_at ASC, j.id ASC LIMIT ? OFFSET ?
    `).all(userId, id, pageSize, (page - 1) * pageSize) as TurnRow[];
    return { items: historyTurns(rows), pageSize, total, totalPages: Math.ceil(total / pageSize) };
  })();
}
