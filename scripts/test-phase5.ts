import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, it } from "node:test";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { getDb, getSqlite } from "../src/db";
import { generationJobs, mediaAssets, prompts, users } from "../src/db/schema";
import { getGenerationHistoryGroup, listGenerationHistory } from "../src/lib/ai/history";
import { createAiProvider, runAiAssist, runGenerationJob } from "../src/lib/ai/service";
import { toSafeUser } from "../src/lib/auth";
import { CategoryConflict, changeCategory, listCategories, resolveCategory } from "../src/lib/categories";
import { setPromptTags } from "../src/lib/prompts-service";
import { getDefaultStorageSource } from "../src/lib/storage/service";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "refbox-phase5-"));
process.env.REFBOX_DATA_DIR = dataDir;
delete process.env.REFBOX_DB_PATH;
delete process.env.REFBOX_SECRET_KEY;

after(() => {
  getSqlite().close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

function createUser(id: string) {
  return toSafeUser(getDb().insert(users).values({
    id, username: id, displayName: id, passwordHash: "test-fixture",
    createdAt: 1, updatedAt: 1,
  }).returning().get());
}

it("moves existing category assignments atomically and keeps legacy keys usable", () => {
  const user = createUser("category-user");
  const db = getDb();
  db.insert(prompts).values([
    { id: "old-pose", title: "Old pose", category: "POSE", authorId: user.id, createdAt: 1, updatedAt: 1 },
    { id: "private-category", title: "Private clue", category: "private-clue", visibility: "PRIVATE", authorId: user.id, createdAt: 1, updatedAt: 1 },
  ]).run();
  changeCategory({ action: "create", key: "Lighting", label: "光影", color: "#aaffcc" });
  changeCategory({ action: "move", key: "Lighting", direction: -1 });
  assert.equal(listCategories().some(({ key }) => key === "private-clue"), false);
  assert.equal(listCategories(false, ["private-clue"]).some(({ key }) => key === "private-clue"), true);
  changeCategory({ action: "edit", source: "POSE", key: "Body Pose", label: "体态", color: "#00aacc" });
  assert.equal(resolveCategory("POSE"), "Body Pose");
  assert.equal(db.select().from(prompts).where(eq(prompts.id, "old-pose")).get()?.category, "Body Pose");
  assert.throws(() => changeCategory({ action: "merge", sources: ["Body Pose", "missing"], target: "Lighting" }), CategoryConflict);
  assert.equal(resolveCategory("Body Pose"), "Body Pose");
  changeCategory({ action: "merge", sources: ["Body Pose", "EXPRESSION"], target: "Lighting" });
  assert.equal(resolveCategory("POSE"), "Lighting");
  assert.equal(resolveCategory("EXPRESSION"), "Lighting");
  assert.equal(db.select().from(prompts).where(eq(prompts.id, "old-pose")).get()?.category, "Lighting");
  assert.equal(listCategories().some(({ key }) => key === "POSE"), false);
  assert.equal(listCategories().find(({ key }) => key === "Lighting")?.color, "#aaffcc");
});

it("combines an idea with image input and groups subsequent runs by the owner's source image", async (t) => {
  const user = createUser("history-user");
  const other = createUser("history-other");
  for (const [owner, capability, model] of [
    [user, "IMAGE", "gpt-image-1"],
    [user, "CHAT", "gpt-4o-mini"],
    [other, "IMAGE", "gpt-image-1"],
  ] as const) {
    createAiProvider({
      scope: "USER", ownerId: owner.id,
      input: { providerType: "OPENAI_COMPAT", name: capability, capability, apiKey: "fixture", models: [model] },
    });
  }
  const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: "white" } }).png().toBuffer();
  let assistRequests = 0;
  t.mock.method(globalThis, "fetch", async (url: URL, options: RequestInit) => {
    if (url.pathname.endsWith("/chat/completions") && JSON.parse(String(options.body)).model === "gpt-4o-mini") {
      assistRequests++;
      const payload = JSON.parse(String(options.body));
      const content = payload.messages.find((message: { role: string }) => message.role === "user").content;
      assert.match(content[0].text, /blue lighting/i);
      assert.match(content[1].image_url.url, /^data:image\/png;base64,/);
      return Response.json({ choices: [{ message: { content: JSON.stringify({
        title: "冷色光", category: "SCENE", promptZh: "冷色光线", promptEn: "blue lighting",
        negativePrompt: "lowres", tags: ["冷光"],
      }) } }] });
    }
    const prompt = options.body instanceof FormData
      ? String(options.body.get("prompt"))
      : String(options.body);
    if (prompt.includes("fail this turn")) return Response.json({ error: { message: "Fixture error" } }, { status: 500 });
    return Response.json({ data: [{ b64_json: png.toString("base64") }] });
  });
  const first = (await runGenerationJob({ user, input: { prompt: "Initial concept" } })).job;
  const assetId = first.outputMedia!.id;
  const prepared = await runAiAssist({ user, input: { action: "prepare", prompt: "blue lighting", mediaId: assetId } });
  assert.equal(prepared.promptZh, "冷色光线");
  assert.equal(prepared.category, "SCENE");
  assert.deepEqual(prepared.tags, ["冷光"]);
  const source = [{ mediaId: assetId, roleKey: "source", roleLabel: "基准原图" }];
  const second = (await runGenerationJob({ user, input: { prompt: prepared.promptEn, references: source } })).job;
  await assert.rejects(runGenerationJob({ user, input: { prompt: "fail this turn", references: source } }), { code: "GENERATION_FAILED" });
  assert.equal(assistRequests, 1);

  // A different account may use a public image as reference, but starts a separate group.
  getDb().update(mediaAssets).set({ visibility: "PUBLIC" }).where(eq(mediaAssets.id, assetId)).run();
  const foreign = (await runGenerationJob({ user: other, input: { prompt: "A different user's turn", references: source } })).job;
  assert.equal(listGenerationHistory(other.id, { page: 1 }).items[0]?.id, foreign.id);
  assert.equal(getGenerationHistoryGroup(other.id, first.id, 1), null);

  const addSaved = (id: string, authorId: string, coverMediaId: string) => getDb().insert(prompts).values({
    id, authorId, title: id, coverMediaId, sourceType: "GENERATED",
    sourceMeta: JSON.stringify({ generationJobId: second.id }), createdAt: 1, updatedAt: 1,
  }).run();
  addSaved("matching", user.id, second.outputMedia!.id);
  setPromptTags("matching", ["冷光"]);
  addSaved("foreign-tag", other.id, second.outputMedia!.id);
  setPromptTags("foreign-tag", ["仅外部"]);
  addSaved("wrong-output", user.id, assetId);
  setPromptTags("wrong-output", ["封面不符"]);
  const history = listGenerationHistory(user.id, { page: 1 });
  assert.equal(history.total, 1);
  assert.equal(history.items[0]?.cover.id, second.id);
  assert.equal(history.items[0]?.roundCount, 3);
  assert.deepEqual(history.tags.map(({ name }) => name), ["冷光"]);
  assert.equal(listGenerationHistory(user.id, { page: 1, tag: history.tags[0]?.id, from: first.createdAt }).total, 1);
  assert.equal(listGenerationHistory(user.id, { page: 1, until: first.createdAt }).total, 0);
  assert.equal(listGenerationHistory(user.id, { page: 1, tag: "unknown" }).total, 0);
  assert.deepEqual(getGenerationHistoryGroup(user.id, first.id, 1)?.items.map(({ status }) => status), [
    "SUCCEEDED", "SUCCEEDED", "FAILED",
  ]);
});

it("backfills edit groups when upgrading a pre-grouping SQLite database", () => {
  const owner = createUser("legacy-owner");
  const other = createUser("legacy-viewer");
  const db = getDb();
  db.insert(mediaAssets).values({
    id: "legacy-output", storageSourceId: getDefaultStorageSource().id, ownerId: owner.id,
    remotePath: "legacy.png", mimeType: "image/png", sizeBytes: 100, createdAt: 1,
  }).run();
  db.insert(generationJobs).values([
    { id: "legacy-root", userId: owner.id, modelId: "fixture", prompt: "base", outputMediaId: "legacy-output", status: "SUCCEEDED", createdAt: 1 },
    { id: "legacy-child", userId: owner.id, modelId: "fixture", prompt: "edit", sourceMediaId: "legacy-output", status: "FAILED", createdAt: 3 },
    { id: "legacy-foreign", userId: other.id, modelId: "fixture", prompt: "another owner", sourceMediaId: "legacy-output", status: "FAILED", createdAt: 4 },
  ]).run();
  getSqlite().exec(`
    DROP INDEX idx_jobs_owner_group_created;
    ALTER TABLE generation_jobs DROP COLUMN group_id;
    PRAGMA user_version = 4;
  `);
  globalThis.__refboxDbContainer!.schemaVersion = 4;
  const groups = listGenerationHistory(owner.id, { page: 1 });
  assert.equal(groups.items[0]?.id, "legacy-root");
  assert.equal(groups.items[0]?.roundCount, 2);
  assert.equal(groups.items[0]?.cover.id, "legacy-root");
  assert.equal(listGenerationHistory(other.id, { page: 1 }).items[0]?.id, "legacy-foreign");
});
