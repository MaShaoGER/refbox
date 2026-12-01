/**
 * Sync tags from local data/refbox.db to remote RefBox instance via PATCH /api/v1/prompts/:id.
 * Sends only `{ tags }` (~150B/req) to minimize bandwidth.
 *
 * Usage:
 *   REFBOX_URL=http://64.81.112.189:3000 REFBOX_TOKEN=... npx tsx scripts/sync-tags-remote.ts
 */
import Database from "better-sqlite3";
import path from "node:path";

const BASE_URL = (process.env.REFBOX_URL || "http://64.81.112.189:3000").replace(/\/$/, "");
const TOKEN = process.env.REFBOX_TOKEN || "";
const CONCURRENCY = Number(process.env.CONCURRENCY || 12);

if (!TOKEN) {
  console.error("Missing REFBOX_TOKEN");
  process.exit(1);
}

interface PromptTagsRow {
  id: string;
  tags_csv: string | null;
}

async function patchTags(id: string, tags: string[], attempt = 1): Promise<"ok" | "not_found" | "err"> {
  try {
    const res = await fetch(`${BASE_URL}/api/v1/prompts/${id}`, {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ tags: tags.slice(0, 20) }),
    });

    if (res.ok) {
      await res.body?.cancel();
      return "ok";
    }
    if (res.status === 404) {
      await res.body?.cancel();
      return "not_found";
    }
    const text = await res.text().catch(() => "");
    if (attempt < 3 && (res.status >= 500 || res.status === 429)) {
      await new Promise((r) => setTimeout(r, 400 * attempt));
      return patchTags(id, tags, attempt + 1);
    }
    console.error(`Failed ${id}: HTTP ${res.status} ${text.slice(0, 120)}`);
    return "err";
  } catch (err) {
    if (attempt < 3) {
      await new Promise((r) => setTimeout(r, 400 * attempt));
      return patchTags(id, tags, attempt + 1);
    }
    console.error(`Error ${id}:`, err instanceof Error ? err.message : err);
    return "err";
  }
}

async function main() {
  const dbPath = path.resolve(process.cwd(), "data/refbox.db");
  const db = new Database(dbPath, { readonly: true });

  const rows = db
    .prepare(
      `SELECT p.id, GROUP_CONCAT(t.name, '\x1f') as tags_csv
       FROM prompts p
       LEFT JOIN prompt_tags pt ON p.id = pt.prompt_id
       LEFT JOIN tags t ON pt.tag_id = t.id
       GROUP BY p.id`
    )
    .all() as PromptTagsRow[];
  db.close();

  const tasks = rows.map((r) => ({
    id: r.id,
    tags: r.tags_csv ? r.tags_csv.split("\x1f").filter(Boolean) : [],
  }));

  console.log(`Syncing tags for ${tasks.length} prompts to ${BASE_URL} (concurrency=${CONCURRENCY})...`);

  let idx = 0;
  let ok = 0;
  let notFound = 0;
  let err = 0;
  const startedAt = Date.now();

  async function worker() {
    while (true) {
      const i = idx++;
      if (i >= tasks.length) break;
      const item = tasks[i];
      const status = await patchTags(item.id, item.tags);
      if (status === "ok") ok++;
      else if (status === "not_found") notFound++;
      else err++;

      const done = ok + notFound + err;
      if (done % 500 === 0 || done === tasks.length) {
        const sec = ((Date.now() - startedAt) / 1000).toFixed(1);
        console.log(`Progress: ${done}/${tasks.length} (ok=${ok}, 404=${notFound}, err=${err}) [${sec}s]`);
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
  console.log(`Done: ok=${ok}, not_found=${notFound}, err=${err}`);
  if (err > 0) process.exit(1);
}

main();
