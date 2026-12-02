import assert from "node:assert/strict";
import fs from "node:fs";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { buffer } from "node:stream/consumers";
import { finished } from "node:stream/promises";
import { after, it } from "node:test";
import sharp from "sharp";
import { eq } from "drizzle-orm";
import { getDb, getSqlite } from "../src/db";
import { generationJobs, mediaAssets, prompts, users } from "../src/db/schema";
import { fetchAiResponse, parseAiProviderUrl } from "../src/lib/ai/outbound";
import {
  createAiProvider,
  deleteUserGenerationJob,
  getUserQuotaSummary,
  runAiAssist,
  runGenerationJob,
} from "../src/lib/ai/service";
import { toSafeUser } from "../src/lib/auth";
import { updateAiAllowedOrigins } from "../src/lib/settings";
import { getUploadsDir } from "../src/lib/paths";
import { syncMediaVisibility } from "../src/lib/permissions";
import { hydratePrompts, verifyMediaForPrompt } from "../src/lib/prompts-service";
import { createDriverFromConfig, openCachedThumbnail, openMedia } from "../src/lib/storage/service";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "refbox-deployment-test-"));
process.env.REFBOX_DATA_DIR = tmpDir;
delete process.env.REFBOX_DB_PATH;
delete process.env.REFBOX_SECRET_KEY;
delete process.env.REFBOX_AI_ALLOWED_ORIGINS;
delete process.env.REFBOX_AI_DAILY_LIMIT;

after(() => {
  getSqlite().close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function createUser(id: string, dailyQuota = 0) {
  const time = Date.now();
  return toSafeUser(getDb().insert(users).values({
    id,
    username: id,
    displayName: id,
    passwordHash: "test-fixture",
    dailyQuota,
    createdAt: time,
    updatedAt: time,
  }).returning().get());
}

it("checks provider origins and bounds AI responses", async (t) => {
  assert.equal(parseAiProviderUrl("https://api.openai.com/v1").origin, "https://api.openai.com");
  assert.equal(parseAiProviderUrl("https://relay.example.test/v1").origin, "https://relay.example.test");
  assert.throws(() => parseAiProviderUrl("http://api.openai.com/v1"));
  assert.throws(() => parseAiProviderUrl("https://127.0.0.1/v1"));
  assert.throws(() => parseAiProviderUrl("https://relay.example.test/v1?foo=bar"));

  // Strict whitelist mode via admin site setting
  updateAiAllowedOrigins(["https://site-allowed.example.test"]);
  try {
    assert.equal(
      parseAiProviderUrl("https://site-allowed.example.test/v1").origin,
      "https://site-allowed.example.test"
    );
    assert.throws(() => parseAiProviderUrl("https://unauthorized.example.test/v1"), /出站白名单/);
  } finally {
    updateAiAllowedOrigins([]);
  }

  process.env.REFBOX_AI_ALLOWED_ORIGINS = "https://provider.example.test";
  try {
    assert.equal(
      parseAiProviderUrl("https://provider.example.test/v1").origin,
      "https://provider.example.test"
    );
    assert.throws(() => parseAiProviderUrl("https://provider.example.test:8443/v1"));
    const mock = t.mock.method(globalThis, "fetch", async () =>
      new Response("fixture", { headers: { "Content-Length": String(25 * 1024 * 1024) } })
    );
    const streamUrl = "https://provider.example.test/v1beta/models/gemini:streamGenerateContent?alt=sse";
    await assert.rejects(fetchAiResponse(streamUrl, {}), /大小限制/);
    assert.equal(String(mock.mock.calls[0]?.arguments[0]), streamUrl);
    assert.equal(mock.mock.calls[0]?.arguments[1]?.redirect, "error");
  } finally {
    delete process.env.REFBOX_AI_ALLOWED_ORIGINS;
  }
});

it("keeps media permissions under the owner's control", () => {
  const owner = createUser("media-owner");
  const other = createUser("media-reader");
  const db = getDb();
  const time = Date.now();
  const media = db.insert(mediaAssets).values({
    id: "media-test",
    storageSourceId: "local",
    remotePath: "fixture.png",
    mimeType: "image/png",
    sizeBytes: 10,
    visibility: "AUTH_ONLY",
    ownerId: owner.id,
    createdAt: time,
  }).returning().get();
  assert.equal(verifyMediaForPrompt([media.id], other, "AUTH_ONLY").valid, true);
  assert.equal(verifyMediaForPrompt([media.id], other, "PUBLIC").valid, false);
  assert.equal(verifyMediaForPrompt([media.id], owner, "PUBLIC").valid, true);

  const shared = db.insert(prompts).values({
    id: "shared-fixture",
    title: "Shared",
    coverMediaId: media.id,
    visibility: "AUTH_ONLY",
    authorId: other.id,
    createdAt: time,
    updatedAt: time,
  }).returning().get();
  syncMediaVisibility([media.id], other);
  assert.equal(hydratePrompts([shared], other)[0]?.coverMediaId, media.id);

  db.insert(prompts).values({
    id: "owner-fixture",
    title: "Private",
    coverMediaId: media.id,
    visibility: "PRIVATE",
    authorId: owner.id,
    createdAt: time,
    updatedAt: time,
  }).run();
  syncMediaVisibility([media.id], owner);
  assert.equal(hydratePrompts([shared], other)[0]?.coverMediaId, null);
  assert.equal(hydratePrompts([shared], owner)[0]?.coverMediaId, media.id);
});

it("streams local originals and cached or rebuilt thumbnails and closes aborted reads", async () => {
  const fixture = await sharp({
    create: { width: 32, height: 32, channels: 3, background: "white" },
  }).png().toBuffer();
  const asset = getDb().insert(mediaAssets).values({
    id: "stream-fixture",
    storageSourceId: "local",
    remotePath: "stream-fixture.png",
    thumbPath: "cached-fixture.webp",
    mimeType: "image/png",
    sizeBytes: fixture.length,
    createdAt: Date.now(),
  }).returning().get();
  fs.writeFileSync(path.join(getUploadsDir(), asset.remotePath), fixture);

  const original = await openMedia(asset, "original");
  assert.equal(original.sizeBytes, fixture.length);
  assert.equal(original.contentType, "image/png");
  assert.deepEqual(await buffer(original.stream), fixture);

  assert.equal(await openCachedThumbnail(asset), null);
  const rebuilt = await openMedia(asset, "thumb");
  const thumbBytes = await buffer(rebuilt.stream);
  assert.equal((await sharp(thumbBytes).metadata()).format, "webp");
  const cached = await openCachedThumbnail(asset);
  assert.ok(cached);
  assert.deepEqual(await buffer(cached.stream), thumbBytes);

  const controller = new AbortController();
  const cancelled = await openMedia(asset, "original", controller.signal);
  const completion = finished(cancelled.stream, { cleanup: true });
  controller.abort();
  await assert.rejects(completion, { code: "ABORT_ERR" });
  assert.equal(cancelled.stream.closed, true);

  fs.unlinkSync(path.join(getUploadsDir(), asset.remotePath));
  await assert.rejects(openMedia(asset, "original"), { code: "ENOENT" });
});

it("opens S3 and WebDAV downloads before the upstream finishes sending", async () => {
  const first = Buffer.from("first ");
  const last = Buffer.from("chunk");
  const contents = Buffer.concat([first, last]);
  let finishUpstream = () => {};
  const server = createServer((_request, response) => {
    response.writeHead(200, { "Content-Type": "image/png", "Content-Length": contents.length });
    response.write(first);
    finishUpstream = () => response.end(last);
  });
  try {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const origin = `http://127.0.0.1:${address.port}`;
    const drivers = [
      await createDriverFromConfig("S3", {
        endpoint: origin, region: "us-east-1", bucket: "fixture", accessKeyId: "fixture",
        secretAccessKey: "fixture", prefix: "", forcePathStyle: true, publicBaseUrl: "",
      }),
      await createDriverFromConfig("WEBDAV", {
        url: origin, username: "", password: "", authType: "none", basePath: "/",
      }),
    ];
    for (const driver of drivers) {
      const payload = await driver.openObject("fixture.png", AbortSignal.timeout(3_000));
      assert.equal(payload.contentType, "image/png");
      assert.equal(payload.sizeBytes, contents.length);
      finishUpstream();
      assert.deepEqual(await buffer(payload.stream), contents);
    }
  } finally {
    server.close();
    server.closeAllConnections();
  }
});

it("charges shared AI attempts across actions and keeps usage after history deletion", async (t) => {
  const user = createUser("quota-user", 1);
  createAiProvider({
    scope: "GLOBAL",
    ownerId: null,
    input: {
      name: "Fixture",
      providerType: "OPENAI_COMPAT",
      capability: "BOTH",
      apiKey: "test-fixture",
      models: ["gpt-image-1", "gpt-4o-mini"],
    },
  });
  const image = await sharp({
    create: { width: 8, height: 8, channels: 3, background: "white" },
  }).png().toBuffer();
  const mock = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ data: [{ b64_json: image.toString("base64") }] })
  );
  const results = await Promise.allSettled([
    runGenerationJob({ user, input: { prompt: "Test image one" } }),
    runGenerationJob({ user, input: { prompt: "Test image two" } }),
  ]);
  const completed = results.find((result) => result.status === "fulfilled");
  const blocked = results.find((result) => result.status === "rejected");
  assert.equal(mock.mock.callCount(), 1);
  assert.equal(blocked?.reason.code, "QUOTA_EXCEEDED");
  assert.ok(completed);
  deleteUserGenerationJob(user, completed.value.job.id);
  await assert.rejects(
    runAiAssist({ user, input: { action: "translate", prompt: "Test" } }),
    { code: "QUOTA_EXCEEDED" }
  );
  assert.deepEqual(getUserQuotaSummary(user), { dailyQuota: 1, usedToday: 1, remainingToday: 0 });
  const newcomer = createUser("default-quota");
  assert.equal(getUserQuotaSummary(newcomer).dailyQuota, 20);
  process.env.REFBOX_AI_DAILY_LIMIT = "1";
  try {
    getDb().delete(users).where(eq(users.id, user.id)).run();
    await assert.rejects(
      runAiAssist({ user: newcomer, input: { action: "translate", prompt: "Test" } }),
      { code: "SITE_AI_QUOTA_EXCEEDED" }
    );
  } finally {
    delete process.env.REFBOX_AI_DAILY_LIMIT;
  }
});

it("carries existing shared generation use forward on database upgrade", () => {
  const user = createUser("legacy-quota");
  const db = getDb();
  for (const scope of ["GLOBAL", "USER"]) {
    db.insert(generationJobs).values({
      id: `legacy-${scope}`,
      userId: user.id,
      modelId: "fixture-model",
      prompt: "Legacy",
      paramsJson: JSON.stringify({ providerScope: scope }),
      status: "SUCCEEDED",
      createdAt: Date.now(),
    }).run();
  }
  getSqlite().exec("DROP TABLE ai_usage; PRAGMA user_version = 2");
  globalThis.__refboxDbContainer!.schemaVersion = 2;
  assert.equal(getUserQuotaSummary(user).usedToday, 1);

  getDb().delete(generationJobs).where(eq(generationJobs.userId, user.id)).run();
  assert.equal(getUserQuotaSummary(user).usedToday, 1);
});
