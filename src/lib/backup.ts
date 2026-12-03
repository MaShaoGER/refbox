import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { asc, desc } from "drizzle-orm";
import { getDb, getSqlite } from "@/db";
import { promptCategories, prompts, tags } from "@/db/schema";
import { generateId } from "@/lib/crypto";
import { hydratePrompts } from "@/lib/prompts-service";
import type { SafeUser } from "@/types/api";

export function formatBackupTimestamp(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
    `-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  );
}

export function createSqliteSnapshotToFile(destPath: string): void {
  const sqlite = getSqlite();
  const resolved = path.resolve(destPath);
  const escaped = resolved.replace(/'/g, "''");
  sqlite.exec(`VACUUM INTO '${escaped}'`);
}

export function createSqliteSnapshotBuffer(): Buffer {
  const tmpFile = path.join(
    os.tmpdir(),
    `refbox-snapshot-${Date.now()}-${generateId().slice(0, 8)}.sqlite`
  );
  try {
    createSqliteSnapshotToFile(tmpFile);
    return fs.readFileSync(tmpFile);
  } finally {
    try {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    } catch {
      // ignore temp cleanup failure
    }
  }
}

export function buildPromptsBackupPayload(viewer: SafeUser | null) {
  const db = getDb();
  const promptRows = db
    .select()
    .from(prompts)
    .orderBy(desc(prompts.createdAt))
    .all();

  const items = [];
  const CHUNK_SIZE = 300;
  for (let i = 0; i < promptRows.length; i += CHUNK_SIZE) {
    items.push(...hydratePrompts(promptRows.slice(i, i + CHUNK_SIZE), viewer));
  }

  const categoryRows = db
    .select()
    .from(promptCategories)
    .orderBy(asc(promptCategories.position))
    .all();

  const tagRows = db
    .select()
    .from(tags)
    .orderBy(asc(tags.name))
    .all();

  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    counts: {
      prompts: items.length,
      categories: categoryRows.length,
      tags: tagRows.length,
    },
    categories: categoryRows,
    tags: tagRows,
    prompts: items,
  };
}
