import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, it } from "node:test";
import sharp from "sharp";
import { getDb, getSqlite } from "../src/db";
import { mediaAssets, prompts, users } from "../src/db/schema";
import { importExternalArtwork, searchExternalArtworks } from "../src/lib/external-artworks/service";
import { getPromptByIdHydrated } from "../src/lib/prompts-service";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "refbox-external-test-"));
process.env.REFBOX_DATA_DIR = dataDir;
delete process.env.REFBOX_DB_PATH;
delete process.env.REFBOX_SECRET_KEY;

after(() => {
  getSqlite().close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

it("requires confirmed CC0, compensates failed writes, and skips an already imported artwork", async (t) => {
  const db = getDb();
  db.insert(users).values({
    id: "curator",
    username: "curator",
    displayName: "Curator",
    passwordHash: "fixture",
    role: "ADMIN",
    createdAt: 1,
    updatedAt: 1,
  }).run();

  const imageUrl = "https://openaccess-cdn.clevelandart.org/1918.552/1918.552_web.jpg";
  const artwork = {
    id: 1,
    title: "Bridal robe",
    creators: [{ description: "Fixture creator" }],
    share_license_status: "CC0",
    url: "https://clevelandart.org/art/1918.552",
    images: { web: { url: imageUrl } },
  };
  const jpeg = await sharp({ create: { width: 8, height: 8, channels: 3, background: "red" } }).jpeg().toBuffer();
  const requests = t.mock.method(globalThis, "fetch", async (input: string | URL) => {
    const url = new URL(input);
    if (url.href === imageUrl) {
      return new Response(new Uint8Array(jpeg), { headers: { "content-type": "image/jpeg" } });
    }
    if (url.pathname === "/api/artworks/") {
      assert.equal(url.searchParams.get("cc0"), "1");
      assert.equal(url.searchParams.get("has_image"), "1");
      return Response.json({
        data: [artwork,
          { ...artwork, id: 2, share_license_status: "Copyrighted" },
          { ...artwork, id: 3, images: { web: { url: "https://example.com/art_web.jpg" } } },
        ],
        info: { total: 3 },
      });
    }
    const id = Number(url.pathname.split("/").at(-1));
    return Response.json({ data: { ...artwork, id, share_license_status: id === 1 ? "CC0" : "Other" } });
  });

  const params = { artworkId: 1, actorId: "curator", category: "OUTFIT", storageSourceId: "local" };
  const initial = await searchExternalArtworks("robe", 1);
  assert.deepEqual(initial.items.map(({ id, importedPromptId }) => [id, importedPromptId]), [[1, null]]);
  await assert.rejects(importExternalArtwork({ ...params, artworkId: 2 }), { code: "ARTWORK_UNAVAILABLE" });
  assert.equal(requests.mock.callCount(), 2);
  assert.equal(db.select().from(mediaAssets).all().length, 0);

  const storageFolder = path.join(dataDir, "uploads", "external", "cleveland");
  getSqlite().exec(`
    CREATE TRIGGER fail_artwork BEFORE INSERT ON prompts
    WHEN new.source_type = 'EXTERNAL_IMPORT'
    BEGIN SELECT RAISE(ABORT, 'test rollback'); END
  `);
  try {
    await assert.rejects(importExternalArtwork(params), /test rollback/);
  } finally {
    getSqlite().exec("DROP TRIGGER fail_artwork");
  }
  assert.equal(db.select().from(mediaAssets).all().length, 0);
  assert.deepEqual(fs.readdirSync(storageFolder), []);

  const saved = await importExternalArtwork(params);
  assert.equal(saved.status, "IMPORTED");
  const [media] = db.select().from(mediaAssets).all();
  assert.equal(media.visibility, "PRIVATE");
  assert.ok(media.thumbPath);
  const card = getPromptByIdHydrated(saved.promptId, null);
  assert.equal(card?.visibility, "PRIVATE");
  assert.equal(card?.coverMedia, null);
  assert.equal(card?.externalCredit?.license, "CC0");
  assert.equal(card?.externalCredit?.originalUrl, artwork.url);

  const requestCount = requests.mock.callCount();
  assert.deepEqual(await importExternalArtwork(params), { promptId: saved.promptId, status: "EXISTS" });
  assert.equal(requests.mock.callCount(), requestCount);
  assert.equal((await searchExternalArtworks("robe", 1)).items[0]?.importedPromptId, saved.promptId);
  assert.equal(db.select().from(prompts).all().length, 1);
  assert.equal(fs.readdirSync(storageFolder).length, 1);
});
