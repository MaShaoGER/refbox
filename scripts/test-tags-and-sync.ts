import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import sharp from "sharp";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "refbox-tags-sync-test-"));
process.env.REFBOX_DATA_DIR = tmpDir;
process.env.REFBOX_DISABLE_AUTO_SYNC = "1";
delete process.env.REFBOX_DB_PATH;
delete process.env.REFBOX_SECRET_KEY;

import Database from "better-sqlite3";
import { and, eq } from "drizzle-orm";
import { getDb, getSqlite } from "../src/db/index";
import { mediaAssets, prompts, promptTags, tags, users } from "../src/db/schema";
import { toSafeUser } from "../src/lib/auth";
import { generateId, hashPassword } from "../src/lib/crypto";
import { buildNsfwExcludeWhere } from "../src/lib/nsfw-query";
import { ADMIN_ALL_PERMISSIONS } from "../src/lib/permissions";
import { buildPromptTagFilter } from "../src/lib/prompt-tag-filter";
import { hydratePrompts, setPromptTags } from "../src/lib/prompts-service";
import { createStorageSource } from "../src/lib/storage/service";
import {
  getSidecarPath,
  readPromptSidecar,
  syncPromptSidecar,
} from "../src/lib/storage/sidecar";
import {
  backfillStorageSidecars,
  syncStorageSourceSidecars,
} from "../src/lib/storage/sidecar-sync";
import { uploadImageBuffer } from "../src/lib/storage/upload";
import { importFromStorageSource } from "../src/lib/storage/webdav-import";
import {
  createTag,
  listAdminTags,
  mergeTags,
  updateTag,
} from "../src/lib/tags-service";
import type { SafeUser } from "../src/types/api";

async function makePngBuffer(r: number, g: number, b: number): Promise<Buffer> {
  return sharp({
    create: {
      width: 64,
      height: 64,
      channels: 4,
      background: { r, g, b, alpha: 1 },
    },
  })
    .png()
    .toBuffer();
}

async function createTestUser(role: "ADMIN" | "USER", username: string): Promise<SafeUser> {
  const db = getDb();
  const id = generateId();
  const now = Date.now();
  const passwordHash = await hashPassword("TagsSyncStrongPassword!123");
  db.insert(users)
    .values({
      id,
      username,
      email: `${username}@example.test`,
      displayName: username,
      passwordHash,
      role,
      status: "ACTIVE",
      dailyQuota: 0,
      permissionsJson: JSON.stringify(ADMIN_ALL_PERMISSIONS),
      createdAt: now,
      updatedAt: now,
    })
    .run();
  return toSafeUser(db.select().from(users).where(eq(users.id, id)).get()!);
}

function startMockWebDavServer(davRoot: string): Promise<{ url: string; close: () => void }> {
  const xmlEscape = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent((req.url || "/").split("?")[0] || "/");
    const rel = urlPath.replace(/^\/+/, "");
    const target = path.join(davRoot, rel);

    if (req.method === "MKCOL") {
      fs.mkdirSync(target, { recursive: true });
      res.writeHead(201);
      res.end();
      return;
    }
    if (req.method === "PUT") {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, Buffer.concat(chunks));
        res.writeHead(201);
        res.end();
      });
      return;
    }
    if (req.method === "DELETE") {
      if (fs.existsSync(target)) fs.rmSync(target, { recursive: true, force: true });
      res.writeHead(204);
      res.end();
      return;
    }
    if (req.method === "GET" || req.method === "HEAD") {
      if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
        res.writeHead(404);
        res.end();
        return;
      }
      const data = fs.readFileSync(target);
      res.writeHead(200, { "Content-Length": String(data.length) });
      if (req.method === "GET") res.end(data);
      else res.end();
      return;
    }
    if (req.method === "PROPFIND") {
      if (!fs.existsSync(target)) {
        res.writeHead(404);
        res.end();
        return;
      }
      const stat = fs.statSync(target);
      const depth = req.headers.depth ?? "1";
      const entries: Array<{ href: string; isDir: boolean; size: number; mtime: string }> = [
        {
          href: urlPath.endsWith("/") || !stat.isDirectory() ? urlPath : `${urlPath}/`,
          isDir: stat.isDirectory(),
          size: stat.size,
          mtime: stat.mtime.toUTCString(),
        },
      ];
      if (stat.isDirectory() && depth !== "0") {
        for (const child of fs.readdirSync(target, { withFileTypes: true })) {
          const cPath = path.join(target, child.name);
          const cStat = fs.statSync(cPath);
          const baseHref = urlPath.endsWith("/") ? urlPath : `${urlPath}/`;
          entries.push({
            href: `${baseHref}${encodeURIComponent(child.name)}${child.isDirectory() ? "/" : ""}`,
            isDir: child.isDirectory(),
            size: cStat.size,
            mtime: cStat.mtime.toUTCString(),
          });
        }
      }
      const xml = `<?xml version="1.0" encoding="utf-8"?>
<D:multistatus xmlns:D="DAV:">
${entries
  .map(
    (e) => `<D:response>
  <D:href>${xmlEscape(e.href)}</D:href>
  <D:propstat>
    <D:prop>
      <D:getlastmodified>${e.mtime}</D:getlastmodified>
      <D:getcontentlength>${e.size}</D:getcontentlength>
      <D:resourcetype>${e.isDir ? "<D:collection/>" : ""}</D:resourcetype>
    </D:prop>
    <D:status>HTTP/1.1 200 OK</D:status>
  </D:propstat>
</D:response>`
  )
  .join("\n")}
</D:multistatus>`;
      res.writeHead(207, { "Content-Type": "application/xml; charset=utf-8" });
      res.end(xml);
      return;
    }
    res.writeHead(405);
    res.end();
  });

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address() as { port: number };
      resolve({
        url: `http://127.0.0.1:${addr.port}`,
        close: () => server.close(),
      });
    });
  });
}

after(() => {
  try {
    getSqlite().close();
  } catch {
    // ignore
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe("Todo 6 & 7: Extensible Tag System, Sidecar Backfill & Auto-Sync", () => {
  it("supports tag namespaces, parent hierarchy, alias normalization, tag merge, and NSFW meta", async () => {
    const admin = await createTestUser("ADMIN", "t6_admin");
    const db = getDb();

    const lightingParent = createTag({
      name: "自然光效",
      namespace: "lighting",
      meta: { description: "所有自然光线总类", weight: 5, controlled: true },
    });
    const rimLight = createTag({
      name: "逆光",
      namespace: "lighting",
      parentId: lightingParent.id,
      aliases: ["backlighting", "Rim Light", "轮廓光"],
      meta: { description: "背面勾边光", weight: 10, controlled: true },
    });

    assert.equal(rimLight.namespace, "lighting");
    assert.equal(rimLight.parentId, lightingParent.id);
    assert.equal(rimLight.parentName, "自然光效");
    assert.deepEqual(rimLight.aliases, ["backlighting", "Rim Light", "轮廓光"]);
    assert.equal(rimLight.meta?.controlled, true);

    // Cycle detection on parentId
    assert.throws(
      () => updateTag(lightingParent.id, { parentId: rimLight.id }),
      /循环引用/
    );

    // Create prompts using aliases -> must normalize to canonical tag "逆光"
    const p1 = generateId();
    const p2 = generateId();
    const now = Date.now();
    db.insert(prompts)
      .values([
        {
          id: p1,
          title: "Alias Normalize Card",
          category: "POSE",
          visibility: "PUBLIC",
          authorId: admin.id,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: p2,
          title: "Merge Candidate Card",
          category: "POSE",
          visibility: "PUBLIC",
          authorId: admin.id,
          createdAt: now + 1,
          updatedAt: now + 1,
        },
      ])
      .run();

    setPromptTags(p1, ["backlighting", "轮廓光"]);
    const hydratedP1 = hydratePrompts(
      [db.select().from(prompts).where(eq(prompts.id, p1)).get()!],
      admin
    )[0]!;
    assert.deepEqual(
      hydratedP1.tags.map((t) => t.name),
      ["逆光"]
    );
    assert.equal(hydratedP1.tags[0]?.namespace, "lighting");

    // Query filter by alias must find p1
    const aliasFilter = buildPromptTagFilter(new URLSearchParams({ selectedTag: "rim light" }));
    const foundByAlias = db
      .select({ id: prompts.id })
      .from(prompts)
      .where(aliasFilter)
      .all();
    assert.deepEqual(
      foundByAlias.map((r) => r.id),
      [p1]
    );

    // Merge another tag into canonical tag and preserve old name as alias
    const oldTag = createTag({ name: "背光拍摄", namespace: "lighting" });
    setPromptTags(p2, ["背光拍摄"]);
    const merged = mergeTags(oldTag.id, rimLight.id, true);
    assert.ok(merged.aliases?.includes("背光拍摄"));
    assert.equal(merged.promptCount, 2);

    const p2Links = db
      .select({ tagId: promptTags.tagId })
      .from(promptTags)
      .where(eq(promptTags.promptId, p2))
      .all();
    assert.deepEqual(
      p2Links.map((l) => l.tagId),
      [rimLight.id]
    );

    // NSFW tag metadata should exclude linked prompt when NSFW is off
    const nsfwTag = createTag({
      name: "敏感构图测试",
      namespace: "composition",
      meta: { isNsfw: true },
    });
    const pNsfw = generateId();
    db.insert(prompts)
      .values({
        id: pNsfw,
        title: "Hidden By Tag Meta",
        category: "POSE",
        visibility: "PUBLIC",
        isNsfw: false,
        authorId: admin.id,
        createdAt: now + 2,
        updatedAt: now + 2,
      })
      .run();
    setPromptTags(pNsfw, [nsfwTag.name]);

    const safeIds = db
      .select({ id: prompts.id })
      .from(prompts)
      .where(and(buildNsfwExcludeWhere(), eq(prompts.id, pNsfw)))
      .all();
    assert.equal(safeIds.length, 0);

    const listedLighting = listAdminTags({ namespace: "lighting" });
    assert.ok(listedLighting.some((t) => t.name === "逆光"));
  });

  it("backfills .refbox.json sidecars by SHA-256 and syncs only tagged files", async () => {
    const admin = await createTestUser("ADMIN", "t7_admin");
    const davRoot = fs.mkdtempSync(path.join(tmpDir, "dav-sync-"));
    const dav = await startMockWebDavServer(davRoot);

    try {
      const db = getDb();
      const matchedBuf = await makePngBuffer(44, 155, 220);
      const strayBuf = await makePngBuffer(220, 88, 44);

      // 1. Existing prompt stored in local storage (simulating historical DB library)
      const localUpload = await uploadImageBuffer({
        user: admin,
        buffer: matchedBuf,
        declaredMime: "image/png",
        visibility: "PUBLIC",
      });
      const histPromptId = generateId();
      const now = Date.now();
      db.insert(prompts)
        .values({
          id: histPromptId,
          title: "历史库匹配卡片",
          category: "OUTFIT",
          visibility: "PUBLIC",
          promptZh: "蓝色羊绒大衣，质感写实",
          promptEn: "blue cashmere coat, realistic texture",
          coverMediaId: localUpload.asset.id,
          authorId: admin.id,
          createdAt: now,
          updatedAt: now,
        })
        .run();
      setPromptTags(histPromptId, ["逆光"]);

      // 2. Put the same image (no sidecar yet) + an untagged stray image onto WebDAV
      fs.mkdirSync(path.join(davRoot, "archive"), { recursive: true });
      fs.writeFileSync(path.join(davRoot, "archive/coat.png"), matchedBuf);
      fs.writeFileSync(path.join(davRoot, "archive/stray.png"), strayBuf);

      const sourceDto = createStorageSource({
        name: "Sync Test DAV",
        type: "WEBDAV",
        config: {
          url: dav.url,
          username: "",
          password: "",
          authType: "none",
          basePath: "/",
        },
        syncConfig: {
          onlyTaggedSidecars: true,
          autoSyncEnabled: true,
          syncPaths: ["/archive"],
          recursive: true,
          intervalMinutes: 15,
        },
      });
      assert.equal(sourceDto.syncConfig.onlyTaggedSidecars, true);
      assert.equal(sourceDto.syncConfig.intervalMinutes, 15);

      // 3. Preview backfill -> 1 matched need write, 1 unmatched stray, no sidecar written yet
      const previewRes = await backfillStorageSidecars({
        sourceId: sourceDto.id,
        paths: ["/archive"],
        recursive: true,
        matchBySha256: true,
        crossSource: true,
        mode: "preview",
      });
      assert.equal(previewRes.scannedCount, 2);
      assert.equal(previewRes.matchedNeedWriteCount, 1);
      assert.equal(previewRes.unmatchedCount, 1);
      assert.equal(
        fs.existsSync(path.join(davRoot, getSidecarPath("archive/coat.png"))),
        false
      );

      // 4. Execute backfill -> writes sidecar for matched image only
      const execRes = await backfillStorageSidecars({
        sourceId: sourceDto.id,
        paths: ["/archive"],
        recursive: true,
        matchBySha256: true,
        crossSource: true,
        mode: "execute",
      });
      assert.equal(execRes.writtenCount, 1);
      assert.equal(execRes.unmatchedCount, 1);
      assert.equal(
        fs.existsSync(path.join(davRoot, getSidecarPath("archive/coat.png"))),
        true
      );
      assert.equal(
        fs.existsSync(path.join(davRoot, getSidecarPath("archive/stray.png"))),
        false
      );

      // Verify sidecar contains tagDetails
      const writtenSidecar = JSON.parse(
        fs.readFileSync(path.join(davRoot, getSidecarPath("archive/coat.png")), "utf8")
      ) as { title: string; tagDetails?: Array<{ name: string; namespace?: string }> };
      assert.equal(writtenSidecar.title, "历史库匹配卡片");
      assert.ok(writtenSidecar.tagDetails?.some((d) => d.name === "逆光" && d.namespace === "lighting"));

      // Re-run preview -> should now report upToDateCount === 1
      const previewAfter = await backfillStorageSidecars({
        sourceId: sourceDto.id,
        paths: ["/archive"],
        recursive: true,
        matchBySha256: true,
        crossSource: true,
        mode: "preview",
      });
      assert.equal(previewAfter.upToDateCount, 1);
      assert.equal(previewAfter.matchedNeedWriteCount, 0);

      // 5. Simulate fresh instance DB wipe (also wipe tag metadata to test sidecar tagDetails restore)
      db.delete(prompts).where(eq(prompts.id, histPromptId)).run();
      db.delete(mediaAssets).where(eq(mediaAssets.id, localUpload.asset.id)).run();
      db.delete(tags).where(eq(tags.name, "逆光")).run();

      // Run syncStorageSourceSidecars with onlyTaggedSidecars=true -> imports coat.png, skips stray.png
      const syncRes = await syncStorageSourceSidecars(sourceDto.id, admin.id);
      assert.equal(syncRes.result.scannedCount, 2);
      assert.equal(syncRes.result.importedCount, 1);
      assert.equal(syncRes.result.restoredCount, 1);
      assert.equal(syncRes.result.skippedCount, 1);
      assert.equal(syncRes.source.lastSyncStatus, "OK");
      assert.ok(syncRes.source.lastSyncedAt);

      const importedId = syncRes.result.imported[0]!.promptId!;
      const importedPrompt = db
        .select()
        .from(prompts)
        .where(eq(prompts.id, importedId))
        .get()!;
      assert.equal(importedPrompt.title, "历史库匹配卡片");
      const restoredTag = db.select().from(tags).where(eq(tags.name, "逆光")).get()!;
      assert.equal(restoredTag.namespace, "lighting");

      // 6. Bump remote sidecar updatedAt and re-sync -> incremental update
      const sidecarFile = path.join(davRoot, getSidecarPath("archive/coat.png"));
      const sidecarObj = JSON.parse(fs.readFileSync(sidecarFile, "utf8")) as {
        title: string;
        updatedAt: number;
      };
      sidecarObj.title = "自动同步更新后标题";
      sidecarObj.updatedAt = importedPrompt.updatedAt + 10_000;
      fs.writeFileSync(sidecarFile, JSON.stringify(sidecarObj, null, 2));

      const mergeSyncRes = await syncStorageSourceSidecars(sourceDto.id, admin.id);
      assert.equal(mergeSyncRes.result.updatedCount, 1);
      const updatedPrompt = db
        .select()
        .from(prompts)
        .where(eq(prompts.id, importedId))
        .get()!;
      assert.equal(updatedPrompt.title, "自动同步更新后标题");

      // Also verify direct importFromStorageSource with onlyWithSidecar: true
      const directOnlyRes = await importFromStorageSource({
        sourceId: sourceDto.id,
        paths: ["/archive"],
        recursive: true,
        category: "FULL",
        visibility: "PRIVATE",
        tags: [],
        skipExisting: true,
        generateThumbs: false,
        autoTagWithAi: false,
        onlyWithSidecar: true,
        actorUserId: admin.id,
      });
      assert.equal(directOnlyRes.importedCount, 0);
      assert.equal(directOnlyRes.skippedCount, 2);

      // Verify syncPromptSidecar still works cleanly
      await syncPromptSidecar(importedId);
      const { WebDavStorageDriver } = await import("../src/lib/storage/webdav-driver");
      const drv = new WebDavStorageDriver({
        url: dav.url,
        username: "",
        password: "",
        authType: "none",
        basePath: "/",
      });
      const verifiedRead = await readPromptSidecar(drv, "archive/coat.png");
      assert.equal(verifiedRead?.title, "自动同步更新后标题");
    } finally {
      dav.close();
    }
  });

  it("skips unsaved generated/ AI outputs during sync and root import while keeping saved sidecars and explicit imports", async () => {
    const admin = await createTestUser("ADMIN", "t7_gen_admin");
    const davRoot = fs.mkdtempSync(path.join(tmpDir, "dav-gen-skip-"));
    const dav = await startMockWebDavServer(davRoot);

    try {
      const draftBuf = await makePngBuffer(11, 22, 33);
      const savedBuf = await makePngBuffer(44, 55, 66);
      const normalBuf = await makePngBuffer(77, 88, 99);

      fs.mkdirSync(path.join(davRoot, "generated/2026/12"), { recursive: true });
      fs.mkdirSync(path.join(davRoot, "2026/12"), { recursive: true });
      fs.writeFileSync(path.join(davRoot, "generated/2026/12/draft.png"), draftBuf);
      fs.writeFileSync(path.join(davRoot, "generated/2026/12/saved.png"), savedBuf);
      fs.writeFileSync(
        path.join(davRoot, "generated/2026/12/saved.png.refbox.json"),
        JSON.stringify({
          schemaVersion: 1,
          promptId: "saved-gen-prompt",
          title: "已入库生图作品",
          category: "FULL",
          visibility: "PRIVATE",
          promptZh: "已保存的生图提示词",
          promptEn: "saved generated prompt",
          negativePrompt: "",
          notes: "",
          modelHint: null,
          aspectRatio: "1:1",
          tags: [],
          isNsfw: false,
          isFeatured: false,
          sourceType: "GENERATED",
          cover: {
            remotePath: "generated/2026/12/saved.png",
            sha256: null,
            mimeType: "image/png",
          },
          extraMedia: [],
          createdAt: 1700000000000,
          updatedAt: 1700000000000,
        })
      );
      fs.writeFileSync(path.join(davRoot, "2026/12/normal-ref.png"), normalBuf);

      const sourceDto = createStorageSource({
        name: "Gen Skip Test DAV",
        type: "WEBDAV",
        config: {
          url: dav.url,
          username: "",
          password: "",
          authType: "none",
          basePath: "/",
        },
        syncConfig: {
          onlyTaggedSidecars: false,
          autoSyncEnabled: false,
          syncPaths: ["/"],
          recursive: true,
          intervalMinutes: 60,
        },
      });

      // 1. One-click sync with onlyTaggedSidecars=false, syncPaths=["/"]:
      //    imports saved.png and normal-ref.png, skips unsaved generated/2026/12/draft.png
      const syncRes = await syncStorageSourceSidecars(sourceDto.id, admin.id);
      const syncedPaths = syncRes.result.imported.map((i) => i.remotePath).sort();
      assert.deepEqual(syncedPaths, [
        "2026/12/normal-ref.png",
        "generated/2026/12/saved.png",
      ]);
      assert.equal(syncRes.result.importedCount, 2);

      // 2. Direct root importFromStorageSource with paths: ["/"] also skips draft.png
      const rootImportRes = await importFromStorageSource({
        sourceId: sourceDto.id,
        paths: ["/"],
        recursive: true,
        category: "FULL",
        visibility: "PRIVATE",
        tags: [],
        skipExisting: true,
        generateThumbs: false,
        autoTagWithAi: false,
        actorUserId: admin.id,
      });
      assert.equal(rootImportRes.importedCount, 0);
      assert.ok(
        !rootImportRes.imported.some(
          (i) => i.remotePath === "generated/2026/12/draft.png"
        )
      );

      // 3. Explicit import targeting generated/2026/12/draft.png imports it
      const explicitRes = await importFromStorageSource({
        sourceId: sourceDto.id,
        paths: ["generated/2026/12/draft.png"],
        recursive: false,
        category: "FULL",
        visibility: "PRIVATE",
        tags: [],
        skipExisting: true,
        generateThumbs: false,
        autoTagWithAi: false,
        actorUserId: admin.id,
      });
      assert.equal(explicitRes.importedCount, 1);
      assert.equal(
        explicitRes.imported[0]?.remotePath,
        "generated/2026/12/draft.png"
      );
    } finally {
      dav.close();
    }
  });

  it("upgrades an existing v10 SQLite database without failing on BOOTSTRAP_SQL indexes", () => {
    const legacyDbPath = path.join(tmpDir, "legacy-v10.db");
    const raw = new Database(legacyDbPath);
    raw.exec(`
      CREATE TABLE users (
        id TEXT PRIMARY KEY NOT NULL,
        username TEXT NOT NULL UNIQUE,
        email TEXT UNIQUE,
        display_name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'USER',
        status TEXT NOT NULL DEFAULT 'ACTIVE',
        daily_quota INTEGER NOT NULL DEFAULT 0,
        permissions_json TEXT,
        avatar_url TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        last_login_at INTEGER
      );
      CREATE TABLE storage_sources (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        type TEXT NOT NULL,
        config_encrypted TEXT NOT NULL,
        is_default INTEGER NOT NULL DEFAULT 0,
        is_enabled INTEGER NOT NULL DEFAULT 1,
        last_tested_at INTEGER,
        last_test_status TEXT,
        last_test_message TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE tags (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL UNIQUE,
        slug TEXT NOT NULL UNIQUE,
        color TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE ai_providers (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        provider_type TEXT NOT NULL,
        base_url TEXT,
        api_key_encrypted TEXT NOT NULL,
        models_json TEXT NOT NULL DEFAULT '[]',
        default_model TEXT,
        capability TEXT NOT NULL DEFAULT 'BOTH',
        scope TEXT NOT NULL DEFAULT 'GLOBAL',
        owner_id TEXT,
        is_default INTEGER NOT NULL DEFAULT 0,
        is_enabled INTEGER NOT NULL DEFAULT 1,
        last_tested_at INTEGER,
        last_test_status TEXT,
        last_test_message TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE generation_jobs (
        id TEXT PRIMARY KEY NOT NULL,
        user_id TEXT NOT NULL,
        provider_id TEXT,
        group_id TEXT,
        model_id TEXT NOT NULL,
        mode TEXT NOT NULL DEFAULT 'COMPOSE',
        prompt TEXT NOT NULL,
        negative_prompt TEXT NOT NULL DEFAULT '',
        aspect_ratio TEXT,
        subject_media_id TEXT,
        pose_media_id TEXT,
        outfit_media_id TEXT,
        source_media_id TEXT,
        output_media_id TEXT,
        status TEXT NOT NULL DEFAULT 'PENDING',
        error_message TEXT,
        params_json TEXT,
        duration_ms INTEGER,
        created_at INTEGER NOT NULL,
        completed_at INTEGER
      );
      CREATE TABLE prompts (
        id TEXT PRIMARY KEY NOT NULL,
        title TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'FULL',
        visibility TEXT NOT NULL DEFAULT 'PUBLIC',
        prompt_zh TEXT NOT NULL DEFAULT '',
        prompt_en TEXT NOT NULL DEFAULT '',
        negative_prompt TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        model_hint TEXT,
        aspect_ratio TEXT,
        cover_media_id TEXT,
        extra_media_ids TEXT NOT NULL DEFAULT '[]',
        source_type TEXT NOT NULL DEFAULT 'MANUAL',
        source_meta TEXT,
        external_source_key TEXT,
        author_id TEXT NOT NULL,
        is_featured INTEGER NOT NULL DEFAULT 0,
        is_nsfw INTEGER NOT NULL DEFAULT 0,
        copy_count INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      INSERT INTO tags (id, name, slug, created_at) VALUES ('t1', 'legacy-tag', 'legacy-tag', 1);
      PRAGMA user_version = 10;
    `);
    raw.close();

    getSqlite().close();
    globalThis.__refboxDbContainer = undefined;
    process.env.REFBOX_DB_PATH = legacyDbPath;

    const upgradedDb = getDb();
    const migratedTag = upgradedDb
      .select({
        id: tags.id,
        name: tags.name,
        namespace: tags.namespace,
        metaJson: tags.metaJson,
      })
      .from(tags)
      .where(eq(tags.id, "t1"))
      .get();
    assert.equal(migratedTag?.name, "legacy-tag");
    assert.equal(migratedTag?.namespace, null);
    assert.equal(migratedTag?.metaJson, "{}");

    const sourceCols = getSqlite()
      .prepare("PRAGMA table_info(storage_sources)")
      .all() as Array<{ name: string }>;
    assert.ok(sourceCols.some((c) => c.name === "sync_config_json"));
    assert.ok(
      Number(getSqlite().pragma("user_version", { simple: true })) >= 12
    );

    delete process.env.REFBOX_DB_PATH;
    getSqlite().close();
    globalThis.__refboxDbContainer = undefined;
  });
});
