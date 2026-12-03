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
import {
  createAiProvider, getUserGenerationJob, getUserProvidersPayload, listAvailableProvidersForUser, listUserGenerationJobs,
  runAiAssist, runAiAssistStream, runGenerationJob, startGenerationJob, updateAiProvider,
} from "../src/lib/ai/service";
import { getImageModelPreset } from "../src/lib/ai/image-model-profiles";
import { parseAssistResultPayload } from "../src/lib/ai/prompt-builder";
import { workbenchReferenceKey } from "../src/lib/ai/workbench-reference";
import { toSafeUser } from "../src/lib/auth";
import { CategoryConflict, changeCategory, listCategories, resolveCategory } from "../src/lib/categories";
import { setPromptTags } from "../src/lib/prompts-service";
import { getDefaultStorageSource } from "../src/lib/storage/service";
import type { AiAssistStreamEvent, WorkbenchAssistContext } from "../src/types/api";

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


it("applies channel-specific image settings, transports references, and saves the applied values", async (t) => {
  const user = createUser("image-profile-user");
  const baseUrl = "https://api.popgo.site/v1";
  const modelId = "gpt-image-2.5-flare";
  const nanoId = "nano-banana-pro";
  const midjourneyId = "Midjourney v8.2";
  const channel = createAiProvider({
    scope: "USER",
    ownerId: user.id,
    input: {
      providerType: "OPENAI_COMPAT", name: "PopGo", capability: "IMAGE", baseUrl,
      apiKey: "fixture", models: [modelId, nanoId, midjourneyId],
    },
  });
  const fallback = createAiProvider({
    scope: "USER",
    ownerId: user.id,
    input: {
      providerType: "OPENAI_COMPAT", name: "Other relay", capability: "IMAGE",
      baseUrl: "https://other.example.test/v1", apiKey: "fixture", models: [modelId],
    },
  });
  const available = listAvailableProvidersForUser(user.id, "IMAGE");
  const gpt = available.find((provider) => provider.id === channel.id)?.imageModelProfiles?.[modelId];
  assert.equal(gpt?.maxReferences, 16);
  assert.equal(available.find((provider) => provider.id === fallback.id)?.imageModelProfiles, undefined);

  const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: "white" } }).png().toBuffer();
  const requests: Array<{ path: string; body: FormData | Record<string, unknown> }> = [];
  t.mock.method(globalThis, "fetch", async (url: URL, options: RequestInit) => {
    requests.push({
      path: url.pathname,
      body: options.body instanceof FormData ? options.body : JSON.parse(String(options.body)),
    });
    return Response.json({ data: [{ b64_json: png.toString("base64") }] });
  });

  const create = (
    model: string,
    settings: { resolution?: string; quality?: string },
    references?: NonNullable<Parameters<typeof runGenerationJob>[0]["input"]["references"]>
  ) => runGenerationJob({ user, input: {
    providerId: channel.id, modelId: model, aspectRatio: "3:4", prompt: "Studio sample",
    imageSettings: settings, references,
  } });

  const first = (await create(modelId, { resolution: "2K", quality: "xhigh" })).job;
  assert.equal(requests[0].path, "/v1/images/generations");
  assert.deepEqual(requests[0].body, {
    model: modelId, prompt: "Studio sample\nTarget aspect ratio: 3:4.", n: 1,
    size: "1728x2304", quality: "xhigh",
  });
  assert.deepEqual(first.imageSettings, { size: "1728x2304", resolution: "2K", quality: "xhigh" });

  const reference = { mediaId: first.outputMedia!.id, roleKey: "subject", roleLabel: "Subject" };
  await create(nanoId, { resolution: "2K" }, [reference, { ...reference, roleKey: "outfit" }]);
  assert.equal(requests[1].path, "/v1/images/edits");
  const form = requests[1].body as FormData;
  assert.equal(form.get("size"), "1792x2400");
  assert.equal(form.get("resolution"), "2K");
  assert.equal(form.get("aspect_ratio"), "3:4");
  assert.equal(form.get("quality"), "medium");
  assert.equal(form.getAll("image").length, 2);

  await create(midjourneyId, { resolution: "2k", quality: "2" }, [reference]);
  const midjourney = requests[2].body as Record<string, unknown>;
  assert.equal(requests[2].path, "/v1/images/generations");
  assert.equal(midjourney.size, "1536x2048");
  assert.match((midjourney.image as string[])[0], /^data:image\/[^;]+;base64,/);

  await assert.rejects(create(midjourneyId, {}, [reference, reference]), { code: "MODEL_REFERENCE_LIMIT" });
  await assert.rejects(create(nanoId, { quality: "max" }), { code: "INVALID_IMAGE_QUALITY" });
  await assert.rejects(create(modelId, { resolution: "8K" }), { code: "INVALID_IMAGE_SIZE_OPTION" });
  assert.equal(requests.length, 3);

  updateAiProvider({
    id: channel.id, ownerId: user.id, scope: "USER",
    input: { imageModelOverrides: {
      [modelId]: { ...getImageModelPreset(baseUrl, modelId)!, defaultResolution: "2K", defaultQuality: "high" },
      [nanoId]: null,
    } },
  });
  const defaultJob = (await runGenerationJob({
    user, input: { providerId: channel.id, modelId, prompt: "Use configured defaults" },
  })).job;
  assert.deepEqual(defaultJob.imageSettings, { size: "2048x2048", resolution: "2K", quality: "high" });
  assert.equal(listAvailableProvidersForUser(user.id, "IMAGE")
    .find((provider) => provider.id === channel.id)?.imageModelProfiles?.[nanoId], undefined);
  assert.deepEqual(listUserGenerationJobs({ userId: user.id }).items
    .find((job) => job.id === first.id)?.imageSettings, first.imageSettings);
});

it("starts async generation jobs without timeout signals and surfaces upstream empty-data diagnostics", async (t) => {
  const user = createUser("async-gen-user");
  const other = createUser("async-gen-other");
  const provider = createAiProvider({
    scope: "USER",
    ownerId: user.id,
    input: {
      providerType: "OPENAI_COMPAT",
      name: "Async Channel",
      capability: "IMAGE",
      apiKey: "fixture",
      models: ["gpt-image-1"],
    },
  });

  const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: "white" } }).png().toBuffer();
  let capturedSignal: AbortSignal | undefined;
  let releaseUpstream!: () => void;
  const upstreamGate = new Promise<void>((resolve) => {
    releaseUpstream = resolve;
  });
  let mode: "success" | "empty-error" = "success";

  t.mock.method(globalThis, "fetch", async (_url: URL, options: RequestInit) => {
    capturedSignal = options.signal ?? undefined;
    if (mode === "empty-error") {
      return Response.json({ data: [], error: { message: "upstream queue timeout" } });
    }
    await upstreamGate;
    return Response.json({ data: [{ b64_json: png.toString("base64") }] });
  });

  const queued = await startGenerationJob({
    user,
    input: { providerId: provider.id, modelId: "gpt-image-1", prompt: "Async job test" },
  });
  assert.equal(queued.job.status, "RUNNING");
  assert.equal(capturedSignal, undefined);
  assert.throws(
    () => getUserGenerationJob(other, queued.job.id),
    { code: "NOT_FOUND" }
  );

  releaseUpstream();
  let polled = getUserGenerationJob(user, queued.job.id);
  for (let i = 0; i < 40 && polled.job.status === "RUNNING"; i++) {
    await new Promise((r) => setTimeout(r, 25));
    polled = getUserGenerationJob(user, queued.job.id);
  }
  assert.equal(polled.job.status, "SUCCEEDED");
  assert.ok(polled.job.outputMedia?.id);

  mode = "empty-error";
  await assert.rejects(
    runGenerationJob({
      user,
      input: { providerId: provider.id, modelId: "gpt-image-1", prompt: "Empty diagnostic test" },
    }),
    (err: unknown) => err instanceof Error && err.message.includes("upstream queue timeout")
  );
});

it("grounds workbench chat in owned rounds and only attaches an explicitly selected image", async (t) => {
  const owner = createUser("workbench-chat-owner");
  const other = createUser("workbench-chat-other");
  const db = getDb();
  for (const [capability, models] of [
    ["IMAGE", ["gpt-image-1"]],
    ["CHAT", ["gpt-4o-mini"]],
  ] as const) {
    createAiProvider({
      scope: "USER", ownerId: owner.id,
      input: { name: capability, providerType: "OPENAI_COMPAT", capability, apiKey: "fixture", models: [...models] },
    });
  }
  const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: "black" } }).png().toBuffer();
  type SentContent = string | [{ text: string }, { image_url: { url: string } }];
  interface SentContext {
    focusedRecord?: { round?: number; scope: string };
    editTarget?: { round?: number; scope: string };
    imageForInspection?: { round: number };
    details: Array<{
      round: number; prompt: string; modelId: string; aspectRatio: string; negativePrompt: string;
      references: Array<{ label: string; key?: string }>;
    }>;
    index: Array<{ scope: string; round?: number }>;
    unavailableRounds: number[];
    recentMessages: WorkbenchAssistContext["messages"];
  }
  const requests: Array<{ content: SentContent; workbench: SentContext }> = [];
  t.mock.method(globalThis, "fetch", async (url: URL, options: RequestInit) => {
    if (!url.pathname.endsWith("/chat/completions")) {
      return Response.json({ data: [{ b64_json: png.toString("base64") }] });
    }
    const { messages } = JSON.parse(String(options.body));
    const content: SentContent = messages[1].content;
    const { currentMessage, workbench } = JSON.parse(typeof content === "string" ? content : content[0].text) as { currentMessage: string; workbench: SentContext };
    requests.push({ content, workbench });
    const key = workbench.details.find((detail: { round: number }) => detail.round === 2)?.references[0]?.key;
    const result = currentMessage.includes("实际")
      ? { insight: workbench.details.find((detail) => detail.round === 2)?.prompt, promptZh: "", promptEn: "" }
      : { insight: "保留构图，使用第二轮的人物参考。", promptZh: "改成夜景", promptEn: "Change to nighttime", referenceKeys: currentMessage === "保留手动选择的引用" ? [] : ["unknown", key] };
    return Response.json({ choices: [{ message: { content: JSON.stringify(result) } }] });
  });

  const first = (await runGenerationJob({ user: owner, input: { prompt: "Original composition" } })).job;
  const reference = first.outputMedia!;
  const second = (await runGenerationJob({ user: owner, input: {
    continuationJobId: first.id, prompt: "实际存储的第二轮提示词", negativePrompt: "lowres", aspectRatio: "3:4",
    references: [{ mediaId: reference.id, roleKey: "subject", roleLabel: "人物", label: "白色外套" }],
  } })).job;
  const third = (await runGenerationJob({ user: owner, input: { continuationJobId: second.id, prompt: "Index only" } })).job;
  const historical = (await runGenerationJob({ user: owner, input: {
    startNewSeries: true, prompt: "History outside current series",
    references: [{ mediaId: reference.id, roleKey: "source", roleLabel: "基准原图" }],
  } })).job;
  assert.equal(second.groupId, first.groupId);
  assert.equal(third.groupId, first.groupId);
  assert.notEqual(historical.groupId, first.groupId);
  db.update(generationJobs).set({ createdAt: 5 }).where(eq(generationJobs.id, historical.id)).run();
  db.update(generationJobs).set({ createdAt: 10 }).where(eq(generationJobs.id, first.id)).run();
  db.update(generationJobs).set({ createdAt: 20 }).where(eq(generationJobs.id, second.id)).run();
  db.update(generationJobs).set({ createdAt: 30 }).where(eq(generationJobs.id, third.id)).run();
  db.insert(generationJobs).values({
    id: "foreign-chat-round", userId: other.id, createdAt: 15, status: "SUCCEEDED",
    modelId: "private-model", prompt: "foreign prompt must stay private",
  }).run();

  const context = {
    currentSeriesJobId: first.id, activeJobId: first.id, jobIds: [first.id, third.id, historical.id, "foreign-chat-round"],
    readJobIds: ["foreign-chat-round"], messages: [{ role: "user" as const, text: "保留构图" }],
  };
  const query = async (prompt: string, overrides: Partial<WorkbenchAssistContext> = {}) => {
    const events: AiAssistStreamEvent[] = [];
    await runAiAssistStream({
      user: owner, input: { action: "enhance", prompt, workbench: { ...context, ...overrides } },
      onEvent: (event) => events.push(event),
    });
    const result = events.find((event) => event.type === "result");
    assert.ok(result);
    return result.data;
  };

  const factual = await query("第二轮实际提交了什么？");
  assert.equal(factual.insight, second.prompt);
  assert.equal(factual.promptZh, "");
  assert.equal(factual.workbenchReferences, undefined);
  assert.equal(typeof requests[0]!.content, "string");
  assert.equal(requests[0]!.workbench.focusedRecord?.round, 1);
  assert.deepEqual(requests[0]!.workbench.index.map(({ scope, round }) => [scope, round]), [["history", undefined], ["current", 3]]);
  assert.deepEqual(requests[0]!.workbench.details.map((entry: { round: number }) => entry.round), [1, 2]);
  assert.equal(requests[0]!.workbench.details[1].modelId, second.modelId);
  assert.equal(requests[0]!.workbench.details[1].aspectRatio, "3:4");
  assert.equal(requests[0]!.workbench.details[1].negativePrompt, "lowres");
  assert.equal(requests[0]!.workbench.details[1].references[0].label, "白色外套");
  assert.equal(requests[0]!.workbench.recentMessages[0].text, "保留构图");

  const draft = await query("沿用第２轮的人物参考，把背景换成夜景", {
    editTargetJobId: first.id, image: { jobId: second.id, mediaId: reference.id },
  });
  assert.equal(requests[1]!.workbench.editTarget?.round, 1);
  const imageRequest = requests[1]!.content;
  assert.ok(Array.isArray(imageRequest));
  assert.match(imageRequest[1].image_url.url, /^data:image\/png;base64,/);
  assert.equal(requests[1]!.workbench.imageForInspection?.round, 2);
  assert.deepEqual(draft.workbenchReferences?.map(({ mediaId, roleKey }) => [mediaId, roleKey]), [[reference.id, "subject"]]);

  const manual = await query("保留手动选择的引用", {
    activeJobId: second.id, referenceKeys: [workbenchReferenceKey(second.id, second.references[0]!)],
  });
  assert.equal(manual.workbenchReferences?.[0]?.mediaId, reference.id);
  assert.equal(typeof requests[2]!.content, "string");

  await assert.rejects(query("看图", { image: { jobId: first.id, mediaId: second.outputMedia!.id } }), { code: "INVALID_WORKBENCH_IMAGE" });
  await assert.rejects(query("改图", { editTargetJobId: "foreign-chat-round" }), { code: "INVALID_WORKBENCH_TARGET" });
  await assert.rejects(query("沿用参考", { referenceKeys: ["unverified"] }), { code: "INVALID_WORKBENCH_REFERENCE" });
  await query("第四轮", { activeJobId: historical.id });
  assert.deepEqual(requests[3]!.workbench.unavailableRounds, [4]);
  assert.equal(requests[3]!.workbench.focusedRecord?.scope, "history");
  assert.equal(requests[3]!.workbench.focusedRecord?.round, undefined);
  assert.equal(requests.length, 4);
  assert.equal(listUserGenerationJobs({ userId: owner.id, groupId: first.groupId }).total, 3);
  assert.deepEqual(listUserGenerationJobs({ userId: owner.id, excludeGroupId: first.groupId }).items.map(({ id }) => id), [historical.id]);
  await assert.rejects(runGenerationJob({ user: owner, input: { continuationJobId: "foreign-chat-round", prompt: "test" } }), { code: "GENERATION_SERIES_NOT_FOUND" });
});

it("migrates an open v11 database on hot reload without losing its personal channels", () => {
  const owner = createUser("hot-reload-owner");
  const provider = createAiProvider({
    ownerId: owner.id, scope: "USER",
    input: {
      name: "Existing image provider", providerType: "OPENAI_COMPAT", capability: "IMAGE",
      apiKey: "fixture", models: ["gpt-image-1"],
    },
  });
  const sqlite = getSqlite();
  sqlite.exec("ALTER TABLE ai_providers DROP COLUMN image_model_overrides_json; PRAGMA user_version = 11;");
  assert.ok(globalThis.__refboxDbContainer);
  globalThis.__refboxDbContainer.schemaVersion = 11;

  const result = getUserProvidersPayload(owner, "IMAGE");
  assert.equal(getSqlite(), sqlite);
  assert.ok(Number(sqlite.pragma("user_version", { simple: true })) >= 12);
  assert.deepEqual(result.personal.map(({ id }) => id), [provider.id]);
  assert.deepEqual(result.available.map(({ id }) => id), [provider.id]);
  assert.equal(result.personal[0]?.hasApiKey, true);
});

it("parses and sanitizes workbench fragmentPatches only when workbenchContext is present", () => {
  const payload = JSON.stringify({
    insight: "已优化主体与服装片段提示词",
    promptZh: "霓虹雨夜街头人像",
    promptEn: "Neon rainy street portrait",
    fragmentPatches: [
      {
        uid: "frag-1",
        roleKey: "subject",
        roleLabel: "人物主体",
        detailZh: "  保留面部特征，神情冷峻  ",
        detailEn: "  Preserve facial features with calm expression  ",
      },
      {
        roleKey: "outfit",
        detail: "黑色机能风冲锋衣",
      },
      {
        roleKey: "",
        detailZh: "应被忽略的空标识补丁",
      },
      {
        uid: "frag-empty",
        roleKey: "pose",
        detailZh: "   ",
      },
    ],
  });

  const workbenchParsed = parseAssistResultPayload(
    payload,
    { workbenchContext: "{}" },
    "gpt-4o-mini"
  );
  assert.equal(workbenchParsed.fragmentPatches?.length, 2);
  assert.deepEqual(workbenchParsed.fragmentPatches?.[0], {
    uid: "frag-1",
    roleKey: "subject",
    roleLabel: "人物主体",
    detailZh: "保留面部特征，神情冷峻",
    detailEn: "Preserve facial features with calm expression",
  });
  assert.deepEqual(workbenchParsed.fragmentPatches?.[1], {
    roleKey: "outfit",
    detailZh: "黑色机能风冲锋衣",
  });

  const nonWorkbenchParsed = parseAssistResultPayload(payload, {}, "gpt-4o-mini");
  assert.equal(nonWorkbenchParsed.fragmentPatches, undefined);
});
