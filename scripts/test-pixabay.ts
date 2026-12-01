import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, it } from "node:test";
import { eq } from "drizzle-orm";
import { getGlobalDispatcher, MockAgent, setGlobalDispatcher } from "undici";
import { getDb, getSqlite } from "../src/db";
import { pixabaySearchCache, siteSettings } from "../src/db/schema";
import { getPixabayConfig, savePixabayKey, searchPixabay } from "../src/lib/external-artworks/pixabay";
import { getPublicSiteSettings } from "../src/lib/settings";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "refbox-pixabay-test-"));
process.env.REFBOX_DATA_DIR = dataDir;
delete process.env.REFBOX_DB_PATH;
delete process.env.REFBOX_SECRET_KEY;
delete process.env.REFBOX_PIXABAY_API_KEY;

after(() => {
  getSqlite().close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

it("uses the encrypted panel key, redacts credentials, and caches results for 24 hours", async (t) => {
  assert.deepEqual(getPixabayConfig(), { configured: false, source: null });
  await assert.rejects(searchPixabay("街拍", 1), { code: "PIXABAY_NOT_CONFIGURED" });
  process.env.REFBOX_PIXABAY_API_KEY = "fixture-environment-key";
  assert.deepEqual(getPixabayConfig(), { configured: true, source: "ENV" });
  savePixabayKey("fixture-old-key");
  assert.deepEqual(savePixabayKey(" fixture-only-key "), { configured: true, source: "PANEL" });
  assert.throws(() => savePixabayKey(""), { code: "PIXABAY_INVALID_KEY" });
  const setting = getDb().select().from(siteSettings).where(eq(siteSettings.key, "pixabay_api_key_encrypted")).get();
  assert.ok(setting);
  assert.ok(setting.value.startsWith("v1:") && !setting.value.includes("fixture-only-key"));
  assert.equal(JSON.stringify(getPublicSiteSettings()).includes(setting.value), false);
  assert.deepEqual(getPixabayConfig(), { configured: true, source: "PANEL" });

  const original = getGlobalDispatcher();
  const agent = new MockAgent();
  agent.disableNetConnect();
  setGlobalDispatcher(agent);
  t.after(async () => {
    setGlobalDispatcher(original);
    delete process.env.REFBOX_PIXABAY_API_KEY;
    await agent.close();
  });

  const host = agent.get("https://pixabay.com");
  const hit = {
    id: 123,
    tags: "city, portrait",
    user: "Fixture Photographer",
    pageURL: "https://pixabay.com/photos/street-123/",
    previewURL: "https://cdn.pixabay.com/photo/2026/11/30/00/00/street-123_150.jpg",
    webformatURL: "https://pixabay.com/get/fixture_full.jpg",
  };
  const response = {
    totalHits: 21,
    hits: [hit, hit, { ...hit, id: 456, previewURL: "https://other.example/test.jpg" }],
  };
  const mock = (q: string, page: number) => host.intercept({
    method: "GET",
    path: (value) => {
      const url = new URL(value, "https://pixabay.com");
      const params = url.searchParams;
      return url.pathname === "/api/" && params.get("q") === q
        && params.get("key") === "fixture-only-key"
        && params.get("page") === String(page) && params.get("per_page") === "20"
        && params.get("safesearch") === "true" && params.get("image_type") === "photo"
        && params.get("lang") === (q === "街拍" ? "zh" : "en");
    },
  });

  mock("街拍", 1).reply(200, response);
  const expected = { items: [{
    id: hit.id,
    tags: hit.tags,
    creator: hit.user,
    originalUrl: hit.pageURL,
    previewUrl: hit.previewURL,
  }], page: 1, hasNext: true };
  assert.deepEqual(await Promise.all([searchPixabay(" 街拍 ", 1), searchPixabay("街拍", 1)]), [expected, expected]);
  agent.assertNoPendingInterceptors();
  assert.deepEqual(await searchPixabay("街拍", 1), expected);
  const [cached] = getDb().select().from(pixabaySearchCache).all();
  assert.ok(cached.expiresAt >= Date.now() + 24 * 60 * 60 * 1000 - 1_000);
  assert.ok(!cached.responseJson.includes("fixture-only-key") && !cached.responseJson.includes("webformatURL"));

  mock("街拍", 2).reply(200, { totalHits: 21, hits: [hit] });
  assert.deepEqual(await searchPixabay("街拍", 2), { ...expected, page: 2, hasNext: false });
  getSqlite().exec("UPDATE pixabay_search_cache SET expires_at = 0");
  mock("街拍", 1).reply(200, { totalHits: 0, hits: [] });
  assert.deepEqual(await searchPixabay("街拍", 1), { items: [], page: 1, hasNext: false });

  mock("portrait", 1).reply(400, "Invalid API key (fixture-only-key)");
  await assert.rejects(searchPixabay("portrait", 1), (error: Error) =>
    !error.message.includes("fixture-only-key") && /检查服务端 API Key/.test(error.message));
  mock("portrait", 1).reply(429, "Limit exceeded");
  await assert.rejects(searchPixabay("portrait", 1), { code: "PIXABAY_RATE_LIMIT" });
  agent.assertNoPendingInterceptors();
});
