import { eq, inArray, sql } from "drizzle-orm";
import { getDb, getSqlite } from "@/db";
import { promptTags, tagAliases, tags } from "@/db/schema";
import { generateId } from "@/lib/crypto";
import type {
  CreateTagRequest,
  TagDTO,
  TagMeta,
  UpdateTagRequest,
} from "@/types/api";

export type TagRow = typeof tags.$inferSelect;

export class TagServiceError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 400, code = "TAG_ERROR") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const TAG_PALETTE = [
  "#8b5cf6",
  "#ec4899",
  "#06b6d4",
  "#f59e0b",
  "#10b981",
  "#6366f1",
  "#f43f5e",
  "#14b8a6",
];

export function pickTagColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return TAG_PALETTE[Math.abs(hash) % TAG_PALETTE.length];
}

export function slugifyTag(name: string): string {
  const trimmed = name.trim().toLowerCase();
  const slug = trimmed
    .replace(/[\s_]+/g, "-")
    .replace(/[^\p{L}\p{N}-]+/gu, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return slug || `tag-${Date.now().toString(36)}`;
}

export function normalizeAliasKey(raw: string): string {
  return raw.trim().toLowerCase();
}

export function parseTagMeta(raw: string | null | undefined): TagMeta {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as TagMeta;
    }
  } catch {
    // ignore malformed meta_json
  }
  return {};
}

export function sanitizeTagMeta(meta: TagMeta | undefined): TagMeta {
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return {};
  const next: TagMeta = {};
  for (const [key, val] of Object.entries(meta)) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
    if (val === undefined) continue;
    if (key === "description") {
      if (typeof val === "string" && val.trim()) {
        next.description = val.trim().slice(0, 300);
      }
      continue;
    }
    if (key === "weight") {
      if (typeof val === "number" && Number.isFinite(val)) {
        next.weight = Math.max(-999, Math.min(999, Math.round(val)));
      }
      continue;
    }
    if (key === "controlled") {
      if (typeof val === "boolean" && val) next.controlled = true;
      continue;
    }
    if (key === "isNsfw") {
      if (typeof val === "boolean" && val) next.isNsfw = true;
      continue;
    }
    next[key] = val;
  }
  return next;
}

export function serializeTagMeta(meta: TagMeta | undefined): string {
  return JSON.stringify(sanitizeTagMeta(meta));
}

function normalizeNamespace(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  const trimmed = raw.trim().slice(0, 32);
  return trimmed ? trimmed : null;
}

function normalizeAliasList(rawAliases: string[] | undefined, canonicalName: string): string[] {
  if (!rawAliases || rawAliases.length === 0) return [];
  const canonicalKey = normalizeAliasKey(canonicalName);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of rawAliases) {
    const trimmed = item.trim().replace(/^#+/, "");
    if (!trimmed || trimmed.length > 40) continue;
    const key = normalizeAliasKey(trimmed);
    if (key === canonicalKey || seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
    if (out.length >= 30) break;
  }
  return out;
}

function ensureUniqueSlug(name: string, excludeTagId?: string): string {
  const db = getDb();
  const base = slugifyTag(name);
  let candidate = base;
  let counter = 2;
  while (true) {
    const existing = db.select({ id: tags.id }).from(tags).where(eq(tags.slug, candidate)).get();
    if (!existing || existing.id === excludeTagId) {
      return candidate;
    }
    candidate = `${base}-${counter}`;
    counter += 1;
  }
}

export function resolveCanonicalTagRow(rawName: string): TagRow | null {
  const trimmed = rawName.trim().replace(/^#+/, "");
  if (!trimmed) return null;

  const db = getDb();
  const exact = db.select().from(tags).where(eq(tags.name, trimmed)).get();
  if (exact) return exact;

  const lower = normalizeAliasKey(trimmed);
  const caseInsensitive = db
    .select()
    .from(tags)
    .where(sql`lower(${tags.name}) = ${lower}`)
    .get();
  if (caseInsensitive) return caseInsensitive;

  const aliasMatch = db
    .select({ tag: tags })
    .from(tagAliases)
    .innerJoin(tags, eq(tagAliases.tagId, tags.id))
    .where(eq(tagAliases.aliasKey, lower))
    .get();
  if (aliasMatch) return aliasMatch.tag;

  const slug = slugifyTag(trimmed);
  const bySlug = db.select().from(tags).where(eq(tags.slug, slug)).get();
  return bySlug ?? null;
}

export function resolveCanonicalTagNames(rawNames: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of rawNames) {
    const trimmed = raw.trim().replace(/^#+/, "");
    if (!trimmed || trimmed.length > 40) continue;
    const canonical = resolveCanonicalTagRow(trimmed);
    const name = canonical ? canonical.name : trimmed;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(name);
    if (result.length >= 20) break;
  }
  return result;
}

function getAliasesMap(tagIds?: string[]): Map<string, string[]> {
  const db = getDb();
  const rows =
    tagIds && tagIds.length > 0
      ? db
          .select({ tagId: tagAliases.tagId, alias: tagAliases.alias })
          .from(tagAliases)
          .where(inArray(tagAliases.tagId, tagIds))
          .all()
      : db
          .select({ tagId: tagAliases.tagId, alias: tagAliases.alias })
          .from(tagAliases)
          .all();

  const map = new Map<string, string[]>();
  for (const row of rows) {
    const list = map.get(row.tagId) ?? [];
    list.push(row.alias);
    map.set(row.tagId, list);
  }
  return map;
}

export function hydrateTagDTO(
  row: TagRow,
  aliases: string[],
  promptCount?: number,
  parentName?: string | null
): TagDTO {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    color: row.color ?? null,
    namespace: row.namespace ?? null,
    parentId: row.parentId ?? null,
    parentName: parentName ?? null,
    aliases,
    meta: parseTagMeta(row.metaJson),
    ...(promptCount !== undefined ? { promptCount } : {}),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt ?? null,
  };
}

export function listAdminTags(filter?: {
  q?: string;
  namespace?: string;
}): TagDTO[] {
  const db = getDb();
  const rows = db.select().from(tags).all();
  const nameById = new Map(rows.map((r) => [r.id, r.name]));
  const aliasesMap = getAliasesMap();

  const countRows = db
    .select({
      tagId: promptTags.tagId,
      count: sql<number>`count(*)`,
    })
    .from(promptTags)
    .groupBy(promptTags.tagId)
    .all();
  const countMap = new Map(countRows.map((c) => [c.tagId, Number(c.count ?? 0)]));

  const q = filter?.q?.trim().toLowerCase() ?? "";
  const nsFilter = filter?.namespace?.trim() ?? "";

  return rows
    .filter((r) => {
      if (nsFilter === "__NONE__") {
        if (r.namespace) return false;
      } else if (nsFilter && nsFilter !== "ALL") {
        if (r.namespace !== nsFilter) return false;
      }
      if (q) {
        const aliases = aliasesMap.get(r.id) ?? [];
        const meta = parseTagMeta(r.metaJson);
        const hay = [
          r.name,
          r.slug,
          r.namespace ?? "",
          meta.description ?? "",
          ...aliases,
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .map((r) =>
      hydrateTagDTO(
        r,
        aliasesMap.get(r.id) ?? [],
        countMap.get(r.id) ?? 0,
        r.parentId ? (nameById.get(r.parentId) ?? null) : null
      )
    )
    .sort((a, b) => {
      const wA = a.meta?.weight ?? 0;
      const wB = b.meta?.weight ?? 0;
      if (wB !== wA) return wB - wA;
      const cA = a.promptCount ?? 0;
      const cB = b.promptCount ?? 0;
      if (cB !== cA) return cB - cA;
      return a.name.localeCompare(b.name, "zh-CN");
    });
}

function validateParentNoCycle(tagId: string | null, parentId: string | null): void {
  if (!parentId) return;
  if (tagId && parentId === tagId) {
    throw new TagServiceError("不能将标签设为自己的父级", 400, "TAG_PARENT_CYCLE");
  }
  const db = getDb();
  const visited = new Set<string>(tagId ? [tagId] : []);
  let cursor: string | null = parentId;
  while (cursor) {
    if (visited.has(cursor)) {
      throw new TagServiceError("父级标签存在循环引用", 400, "TAG_PARENT_CYCLE");
    }
    visited.add(cursor);
    const parent = db
      .select({ id: tags.id, parentId: tags.parentId })
      .from(tags)
      .where(eq(tags.id, cursor))
      .get();
    if (!parent) {
      throw new TagServiceError("指定的父级标签不存在", 404, "PARENT_NOT_FOUND");
    }
    cursor = parent.parentId ?? null;
  }
}

function assertAliasesAvailable(
  aliases: string[],
  ownerTagId: string | null
): void {
  if (aliases.length === 0) return;
  const db = getDb();
  const keys = aliases.map(normalizeAliasKey);

  const existingTags = db.select({ id: tags.id, name: tags.name }).from(tags).all();
  for (const t of existingTags) {
    if (t.id !== ownerTagId && keys.includes(normalizeAliasKey(t.name))) {
      throw new TagServiceError(
        `别名与已有主标签「${t.name}」冲突`,
        409,
        "ALIAS_CONFLICT"
      );
    }
  }

  const existingAliases = db
    .select({ aliasKey: tagAliases.aliasKey, alias: tagAliases.alias, tagId: tagAliases.tagId })
    .from(tagAliases)
    .where(inArray(tagAliases.aliasKey, keys))
    .all();
  for (const a of existingAliases) {
    if (a.tagId !== ownerTagId) {
      throw new TagServiceError(
        `别名「${a.alias}」已被其他标签占用`,
        409,
        "ALIAS_CONFLICT"
      );
    }
  }
}

export function createTag(input: CreateTagRequest): TagDTO {
  const name = input.name.trim().replace(/^#+/, "");
  if (!name || name.length > 40) {
    throw new TagServiceError("标签名称长度需在 1–40 个字符之间", 400, "INVALID_TAG_NAME");
  }

  const db = getDb();
  const nameKey = normalizeAliasKey(name);
  const dupName = db
    .select({ id: tags.id, name: tags.name })
    .from(tags)
    .where(sql`lower(${tags.name}) = ${nameKey}`)
    .get();
  if (dupName) {
    throw new TagServiceError(`标签「${dupName.name}」已存在`, 409, "TAG_EXISTS");
  }

  const dupAlias = db
    .select({ tagId: tagAliases.tagId, alias: tagAliases.alias })
    .from(tagAliases)
    .where(eq(tagAliases.aliasKey, nameKey))
    .get();
  if (dupAlias) {
    throw new TagServiceError(
      `「${name}」已被设为其他标签的别名`,
      409,
      "TAG_ALIAS_EXISTS"
    );
  }

  const parentId = input.parentId?.trim() || null;
  validateParentNoCycle(null, parentId);

  const aliases = normalizeAliasList(input.aliases, name);
  assertAliasesAvailable(aliases, null);

  const namespace = normalizeNamespace(input.namespace);
  const color = input.color?.trim() || pickTagColor(name);
  const metaJson = serializeTagMeta(input.meta);
  const id = generateId();
  const slug = ensureUniqueSlug(name);
  const now = Date.now();

  getSqlite()
    .transaction(() => {
      db.insert(tags)
        .values({
          id,
          name,
          slug,
          color,
          namespace,
          parentId,
          metaJson,
          createdAt: now,
          updatedAt: now,
        })
        .run();

      for (const alias of aliases) {
        db.insert(tagAliases)
          .values({
            aliasKey: normalizeAliasKey(alias),
            alias,
            tagId: id,
            createdAt: now,
          })
          .run();
      }
    })
    .immediate();

  const row = db.select().from(tags).where(eq(tags.id, id)).get()!;
  const parentName = parentId
    ? (db.select({ name: tags.name }).from(tags).where(eq(tags.id, parentId)).get()?.name ?? null)
    : null;
  return hydrateTagDTO(row, aliases, 0, parentName);
}

export function updateTag(id: string, input: UpdateTagRequest): TagDTO {
  const db = getDb();
  const existing = db.select().from(tags).where(eq(tags.id, id)).get();
  if (!existing) {
    throw new TagServiceError("标签不存在", 404, "NOT_FOUND");
  }

  const nextName =
    input.name !== undefined ? input.name.trim().replace(/^#+/, "") : existing.name;
  if (!nextName || nextName.length > 40) {
    throw new TagServiceError("标签名称长度需在 1–40 个字符之间", 400, "INVALID_TAG_NAME");
  }

  const nextNameKey = normalizeAliasKey(nextName);
  if (nextNameKey !== normalizeAliasKey(existing.name)) {
    const dupName = db
      .select({ id: tags.id, name: tags.name })
      .from(tags)
      .where(sql`lower(${tags.name}) = ${nextNameKey}`)
      .get();
    if (dupName && dupName.id !== id) {
      throw new TagServiceError(`标签「${dupName.name}」已存在`, 409, "TAG_EXISTS");
    }

    const dupAlias = db
      .select({ tagId: tagAliases.tagId })
      .from(tagAliases)
      .where(eq(tagAliases.aliasKey, nextNameKey))
      .get();
    if (dupAlias && dupAlias.tagId !== id) {
      throw new TagServiceError(
        `「${nextName}」已被设为其他标签的别名`,
        409,
        "TAG_ALIAS_EXISTS"
      );
    }
  }

  const nextParentId =
    input.parentId !== undefined ? (input.parentId?.trim() || null) : existing.parentId;
  validateParentNoCycle(id, nextParentId);

  const currentAliases =
    input.aliases !== undefined
      ? normalizeAliasList(input.aliases, nextName)
      : (getAliasesMap([id]).get(id) ?? []).filter(
          (a) => normalizeAliasKey(a) !== nextNameKey
        );
  assertAliasesAvailable(currentAliases, id);

  const nextNamespace =
    input.namespace !== undefined
      ? normalizeNamespace(input.namespace)
      : existing.namespace;
  const nextColor =
    input.color !== undefined ? (input.color?.trim() || null) : existing.color;
  const nextMetaJson =
    input.meta !== undefined ? serializeTagMeta(input.meta) : existing.metaJson;
  const nextSlug =
    nextName !== existing.name ? ensureUniqueSlug(nextName, id) : existing.slug;
  const now = Date.now();

  getSqlite()
    .transaction(() => {
      db.update(tags)
        .set({
          name: nextName,
          slug: nextSlug,
          color: nextColor,
          namespace: nextNamespace,
          parentId: nextParentId,
          metaJson: nextMetaJson,
          updatedAt: now,
        })
        .where(eq(tags.id, id))
        .run();

      if (input.aliases !== undefined || nextNameKey !== normalizeAliasKey(existing.name)) {
        db.delete(tagAliases).where(eq(tagAliases.tagId, id)).run();
        for (const alias of currentAliases) {
          db.insert(tagAliases)
            .values({
              aliasKey: normalizeAliasKey(alias),
              alias,
              tagId: id,
              createdAt: now,
            })
            .run();
        }
      }
    })
    .immediate();

  const updated = db.select().from(tags).where(eq(tags.id, id)).get()!;
  const countRow = db
    .select({ count: sql<number>`count(*)` })
    .from(promptTags)
    .where(eq(promptTags.tagId, id))
    .get();
  const parentName = nextParentId
    ? (db.select({ name: tags.name }).from(tags).where(eq(tags.id, nextParentId)).get()?.name ?? null)
    : null;
  return hydrateTagDTO(
    updated,
    currentAliases,
    Number(countRow?.count ?? 0),
    parentName
  );
}

export function mergeTags(
  sourceTagId: string,
  targetTagId: string,
  keepAsAlias = true
): TagDTO {
  if (sourceTagId === targetTagId) {
    throw new TagServiceError("源标签与目标标签不能相同", 400, "INVALID_MERGE");
  }

  const db = getDb();
  const sqlite = getSqlite();

  sqlite
    .transaction(() => {
      const source = db.select().from(tags).where(eq(tags.id, sourceTagId)).get();
      const target = db.select().from(tags).where(eq(tags.id, targetTagId)).get();
      if (!source || !target) {
        throw new TagServiceError("源标签或目标标签不存在", 404, "NOT_FOUND");
      }

      const now = Date.now();

      // Move prompt associations without violating primary key
      sqlite
        .prepare(
          `INSERT OR IGNORE INTO prompt_tags (prompt_id, tag_id)
           SELECT prompt_id, ? FROM prompt_tags WHERE tag_id = ?`
        )
        .run(targetTagId, sourceTagId);
      db.delete(promptTags).where(eq(promptTags.tagId, sourceTagId)).run();

      // Re-parent children of source to target (avoiding self-reference)
      sqlite
        .prepare(`UPDATE tags SET parent_id = ?, updated_at = ? WHERE parent_id = ? AND id != ?`)
        .run(targetTagId, now, sourceTagId, targetTagId);
      if (target.parentId === sourceTagId) {
        sqlite
          .prepare(`UPDATE tags SET parent_id = NULL, updated_at = ? WHERE id = ?`)
          .run(now, targetTagId);
      }

      // Move aliases from source to target (removing any alias matching target's own name)
      const targetNameKey = normalizeAliasKey(target.name);
      sqlite
        .prepare(`DELETE FROM tag_aliases WHERE tag_id = ? AND alias_key = ?`)
        .run(sourceTagId, targetNameKey);
      sqlite
        .prepare(`UPDATE tag_aliases SET tag_id = ? WHERE tag_id = ?`)
        .run(targetTagId, sourceTagId);

      // Delete source tag before optionally recording its name as alias
      db.delete(tags).where(eq(tags.id, sourceTagId)).run();

      if (keepAsAlias && normalizeAliasKey(source.name) !== targetNameKey) {
        db.insert(tagAliases)
          .values({
            aliasKey: normalizeAliasKey(source.name),
            alias: source.name,
            tagId: targetTagId,
            createdAt: now,
          })
          .onConflictDoNothing()
          .run();
      }
    })
    .immediate();

  const updatedTarget = db.select().from(tags).where(eq(tags.id, targetTagId)).get()!;
  const aliases = getAliasesMap([targetTagId]).get(targetTagId) ?? [];
  const countRow = db
    .select({ count: sql<number>`count(*)` })
    .from(promptTags)
    .where(eq(promptTags.tagId, targetTagId))
    .get();
  const parentName = updatedTarget.parentId
    ? (db.select({ name: tags.name }).from(tags).where(eq(tags.id, updatedTarget.parentId)).get()?.name ?? null)
    : null;
  return hydrateTagDTO(
    updatedTarget,
    aliases,
    Number(countRow?.count ?? 0),
    parentName
  );
}

export function deleteTag(id: string): { deletedName: string } {
  const db = getDb();
  const existing = db.select().from(tags).where(eq(tags.id, id)).get();
  if (!existing) {
    throw new TagServiceError("标签不存在", 404, "NOT_FOUND");
  }
  getSqlite()
    .transaction(() => {
      db.update(tags)
        .set({ parentId: null })
        .where(eq(tags.parentId, id))
        .run();
      db.delete(tags).where(eq(tags.id, id)).run();
    })
    .immediate();
  return { deletedName: existing.name };
}

export interface SidecarTagDetail {
  name: string;
  namespace?: string | null;
  aliases?: string[];
  meta?: TagMeta;
}

export function getTagsDetailsByNames(names: string[]): SidecarTagDetail[] {
  if (names.length === 0) return [];
  const db = getDb();
  const rows = db.select().from(tags).where(inArray(tags.name, names)).all();
  if (rows.length === 0) return [];
  const aliasesMap = getAliasesMap(rows.map((r) => r.id));

  return rows
    .map((r) => {
      const aliases = aliasesMap.get(r.id) ?? [];
      const meta = parseTagMeta(r.metaJson);
      const hasMeta = Object.keys(meta).length > 0;
      if (!r.namespace && aliases.length === 0 && !hasMeta) return null;
      return {
        name: r.name,
        ...(r.namespace ? { namespace: r.namespace } : {}),
        ...(aliases.length > 0 ? { aliases } : {}),
        ...(hasMeta ? { meta } : {}),
      } satisfies SidecarTagDetail;
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);
}

export function applySidecarTagDetails(details: SidecarTagDetail[] | undefined): void {
  if (!details || details.length === 0) return;
  const db = getDb();
  const now = Date.now();

  for (const detail of details) {
    const trimmed = detail.name.trim();
    if (!trimmed) continue;
    const row = resolveCanonicalTagRow(trimmed);
    if (!row) continue;

    const currentMeta = parseTagMeta(row.metaJson);
    const incomingMeta = sanitizeTagMeta(detail.meta);
    const mergedMeta: TagMeta = { ...incomingMeta, ...currentMeta };
    const nextNamespace = row.namespace || normalizeNamespace(detail.namespace);

    if (
      nextNamespace !== row.namespace ||
      JSON.stringify(mergedMeta) !== JSON.stringify(currentMeta)
    ) {
      db.update(tags)
        .set({
          namespace: nextNamespace,
          metaJson: JSON.stringify(mergedMeta),
          updatedAt: now,
        })
        .where(eq(tags.id, row.id))
        .run();
    }

    if (detail.aliases && detail.aliases.length > 0) {
      const normalizedAliases = normalizeAliasList(detail.aliases, row.name);
      for (const alias of normalizedAliases) {
        const key = normalizeAliasKey(alias);
        const nameConflict = db
          .select({ id: tags.id })
          .from(tags)
          .where(sql`lower(${tags.name}) = ${key}`)
          .get();
        if (nameConflict) continue;
        db.insert(tagAliases)
          .values({
            aliasKey: key,
            alias,
            tagId: row.id,
            createdAt: now,
          })
          .onConflictDoNothing()
          .run();
      }
    }
  }
}
