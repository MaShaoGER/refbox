import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, it } from "node:test";
import { and, eq } from "drizzle-orm";
import { GET as listPrompts } from "../src/app/api/v1/prompts/route";
import { getDb, getSqlite } from "../src/db";
import { prompts, tags, users } from "../src/db/schema";
import { toSafeUser } from "../src/lib/auth";
import { createUserPat } from "../src/lib/pat";
import { buildPromptVisibilityWhere } from "../src/lib/permissions";
import { buildPromptTagFilter, countMatchingPromptTags } from "../src/lib/prompt-tag-filter";
import { setPromptTags } from "../src/lib/prompts-service";
import { getQuickTagsConfig, saveQuickTagsConfig } from "../src/lib/quick-tags";
import { updateSiteSettings } from "../src/lib/settings";
import type { SafeUser } from "../src/types/api";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "refbox-tags-test-"));
process.env.REFBOX_DATA_DIR = tmpDir;
delete process.env.REFBOX_DB_PATH;
delete process.env.REFBOX_SECRET_KEY;

let admin: SafeUser;
let reader: SafeUser;

before(() => {
  const db = getDb();
  function createUser(id: string, role: SafeUser["role"]) {
    return toSafeUser(db.insert(users).values({
      id, username: id, displayName: id, role, passwordHash: "fixture",
      createdAt: 1, updatedAt: 1,
    }).returning().get());
  }
  admin = createUser("admin", "ADMIN");
  reader = createUser("reader", "USER");

  db.insert(prompts).values([
    { id: "both", title: "Both", category: "POSE", visibility: "PUBLIC", authorId: admin.id, createdAt: 1, updatedAt: 1 },
    { id: "first-only", title: "One", category: "POSE", visibility: "PUBLIC", authorId: admin.id, createdAt: 2, updatedAt: 2 },
    { id: "hidden", title: "Hidden", category: "HIDDEN", visibility: "PRIVATE", authorId: admin.id, createdAt: 3, updatedAt: 3 },
  ]).run();
  setPromptTags("both", ["站姿", "Bright Light"]);
  setPromptTags("first-only", ["站姿"]);
  setPromptTags("hidden", ["站姿", "Bright Light", "Private Tag"]);
  updateSiteSettings({ allowGuestBrowse: true });
});

after(() => {
  getSqlite().close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

it("saves ordered quick tags and filters private scopes and tags for readers", () => {
  assert.equal(getQuickTagsConfig(admin).updatedAt, null);
  assert.ok(getQuickTagsConfig(admin).scopes.POSE.includes("站姿"));
  const saved = saveQuickTagsConfig({
    ALL: ["Private Tag", "Bright Light", "站姿", "BRIGHT LIGHT"],
    POSE: [],
    HIDDEN: ["Private Tag"],
  });
  assert.ok(saved.updatedAt);
  assert.deepEqual(saved.scopes.ALL, ["Private Tag", "Bright Light", "站姿"]);

  getSqlite().close();
  globalThis.__refboxDbContainer = undefined;
  assert.deepEqual(getQuickTagsConfig(admin), saved);
  for (const viewer of [reader, null]) {
    const { scopes } = getQuickTagsConfig(viewer);
    assert.deepEqual(scopes.ALL, ["Bright Light", "站姿"]);
    assert.deepEqual(scopes.POSE, []);
    assert.ok(!Object.hasOwn(scopes, "HIDDEN"));
  }
  updateSiteSettings({ allowGuestBrowse: false });
  assert.deepEqual(getQuickTagsConfig(null).scopes.ALL, []);
  assert.deepEqual(getQuickTagsConfig(reader).scopes.ALL, ["Bright Light", "站姿"]);

  assert.throws(() => saveQuickTagsConfig({ ALL: ["Unknown Tag"] }), /标签不存在/);
  assert.throws(() => saveQuickTagsConfig({ UNKNOWN_SCOPE: [] }), /分类不存在/);
  assert.deepEqual(getQuickTagsConfig(admin), saved);
});

it("applies all tags before counting and paginating and accepts legacy single-tag queries", async () => {
  const { rawToken } = createUserPat({ userId: reader.id, name: "Tag fixture", scopes: ["prompts:read"] });
  async function fetchPrompts(params: Record<string, string>) {
    const url = new URL("http://localhost/api/v1/prompts");
    url.search = new URLSearchParams({ pageSize: "1", ...params }).toString();
    const res = await listPrompts(new Request(url, { headers: { Authorization: `Bearer ${rawToken}` } }));
    assert.equal(res.status, 200);
    return res.json();
  }

  const matching = await fetchPrompts({ tags: "站姿, BRIGHT-LIGHT,站姿", tag: "站姿" });
  assert.equal(matching.total, 1);
  assert.equal(matching.items[0]?.id, "both");
  const legacy = await fetchPrompts({ tag: "站姿", category: "POSE" });
  assert.equal(legacy.total, 2);
  assert.equal(legacy.items[0]?.id, "first-only");
  assert.equal((await fetchPrompts({ tags: "站姿,unknown" })).total, 0);
});

it("counts co-occurring tags for all matching cards under the active gallery filters", () => {
  setPromptTags("first-only", ["站姿", "Warm, soft"]);
  const idByName = new Map(getDb().select().from(tags).all().map(({ name, id }) => [name, id]));
  const countsFor = (selected: string[], category?: string) => {
    const params = new URLSearchParams(selected.map((tag) => ["selectedTag", tag]));
    return countMatchingPromptTags(and(
      buildPromptVisibilityWhere(reader),
      category ? eq(prompts.category, category) : undefined,
      buildPromptTagFilter(params)
    ));
  };

  const first = countsFor(["站姿"]);
  assert.equal(first[idByName.get("站姿")!], 2);
  assert.equal(first[idByName.get("Bright Light")!], 1);
  assert.equal(first[idByName.get("Warm, soft")!], 1);
  assert.equal(first[idByName.get("Private Tag")!], undefined);
  const both = countsFor(["站姿", "Bright Light"], "POSE");
  assert.equal(both[idByName.get("站姿")!], 1);
  assert.equal(both[idByName.get("Bright Light")!], 1);
  assert.equal(both[idByName.get("Warm, soft")!], undefined);
  assert.equal(countsFor(["站姿", "Warm, soft"], "POSE")[idByName.get("Warm, soft")!], 1);
  assert.deepEqual(countsFor(["站姿", "Bright Light"], "HIDDEN"), {});
});
