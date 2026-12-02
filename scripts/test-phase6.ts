import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import sharp from "sharp";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "refbox-phase6-test-"));
process.env.REFBOX_DATA_DIR = tmpDir;
delete process.env.REFBOX_DB_PATH;
delete process.env.REFBOX_SECRET_KEY;

import { eq } from "drizzle-orm";
import { getDb, getSqlite } from "../src/db/index";
import {
  mediaAssets,
  prompts,
  storageSources,
  users,
} from "../src/db/schema";
import { toSafeUser } from "../src/lib/auth";
import { generateId, hashPassword } from "../src/lib/crypto";
import { createUserPat } from "../src/lib/pat";
import {
  ADMIN_ALL_PERMISSIONS,
  syncMediaVisibility,
} from "../src/lib/permissions";
import {
  bulkUpdateBatchItems,
  createBatchItemFromUpload,
  deleteBatchItems,
  listBatchItems,
  publishBatchItems,
  updateBatchItem,
} from "../src/lib/batch/service";
import { scanOrphanMedia } from "../src/lib/storage/cleanup";
import {
  getSidecarPath,
  readPromptSidecar,
  syncPromptSidecar,
} from "../src/lib/storage/sidecar";
import { uploadImageBuffer } from "../src/lib/storage/upload";
import { importFromStorageSource } from "../src/lib/storage/webdav-import";
import { createStorageSource } from "../src/lib/storage/service";
import { GET as mediaGet } from "../src/app/api/media/[id]/route";
import { resolvePublicOrigin } from "../src/lib/openapi";
import { POST as v1MediaUploadPost } from "../src/app/api/v1/media/upload/route";
import { GET as v1CategoriesGet } from "../src/app/api/v1/categories/route";
import {
  GET as v1BatchGet,
  POST as v1BatchPost,
} from "../src/app/api/v1/batch/items/route";
import {
  GET as v1PromptsGet,
  POST as v1PromptsPost,
} from "../src/app/api/v1/prompts/route";
import { PATCH as v1PromptPatch } from "../src/app/api/v1/prompts/[id]/route";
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
  const passwordHash = await hashPassword("Phase6StrongPassword!123");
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
  const row = db.select().from(users).where(eq(users.id, id)).get()!;
  return toSafeUser(row);
}

after(() => {
  try {
    getSqlite().close();
  } catch {
    // ignore
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe("Phase 6: Staging Queue, Orphan Cleanup, v1 APIs, OpenAPI & Sidecar Restore", () => {
  it("syncMediaVisibility handles cover and extra media without full scan", async () => {
    const admin = await createTestUser("ADMIN", "p6_admin_vis");
    const buf1 = await makePngBuffer(200, 10, 10);
    const buf2 = await makePngBuffer(10, 200, 10);
    const up1 = await uploadImageBuffer({
      user: admin,
      buffer: buf1,
      declaredMime: "image/png",
      visibility: "PRIVATE",
    });
    const up2 = await uploadImageBuffer({
      user: admin,
      buffer: buf2,
      declaredMime: "image/png",
      visibility: "PRIVATE",
    });

    const db = getDb();
    const promptId = generateId();
    const now = Date.now();
    db.insert(prompts)
      .values({
        id: promptId,
        title: "Vis Test",
        category: "POSE",
        visibility: "PUBLIC",
        coverMediaId: up1.asset.id,
        extraMediaIds: JSON.stringify([up2.asset.id]),
        authorId: admin.id,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    syncMediaVisibility([up1.asset.id, up2.asset.id], admin);
    const m1 = db
      .select()
      .from(mediaAssets)
      .where(eq(mediaAssets.id, up1.asset.id))
      .get()!;
    const m2 = db
      .select()
      .from(mediaAssets)
      .where(eq(mediaAssets.id, up2.asset.id))
      .get()!;
    assert.equal(m1.visibility, "PUBLIC");
    assert.equal(m2.visibility, "PUBLIC");

    db.delete(prompts).where(eq(prompts.id, promptId)).run();
    syncMediaVisibility([up1.asset.id, up2.asset.id], admin);
    const m1After = db
      .select()
      .from(mediaAssets)
      .where(eq(mediaAssets.id, up1.asset.id))
      .get()!;
    assert.equal(m1After.visibility, "PRIVATE");
  });

  it("batch staging isolates drafts, deduplicates sha256, cleans orphans, and publishes cleanly", async () => {
    const user = await createTestUser("USER", "p6_batch_user");
    const bufA = await makePngBuffer(30, 80, 210);
    const bufB = await makePngBuffer(210, 160, 20);

    const createdA = await createBatchItemFromUpload({
      user,
      buffer: bufA,
      declaredMime: "image/png",
      filename: "pose-a.png",
      category: "POSE",
      visibility: "PUBLIC",
      tags: ["站姿"],
    });
    assert.ok(createdA.item);
    assert.equal(createdA.duplicate, null);
    assert.equal(createdA.item.status, "PENDING");
    assert.equal(createdA.item.media?.visibility, "PRIVATE");

    // Duplicate upload should be detected before creating another asset
    const dupA = await createBatchItemFromUpload({
      user,
      buffer: bufA,
      declaredMime: "image/png",
      filename: "pose-a-dup.png",
    });
    assert.equal(dupA.item, null);
    assert.equal(dupA.duplicate?.kind, "STAGING");

    const createdB = await createBatchItemFromUpload({
      user,
      buffer: bufB,
      declaredMime: "image/png",
      filename: "discard-b.png",
    });
    assert.ok(createdB.item);

    // Edit A and bulk-update A
    const editedA = updateBatchItem(user, createdA.item.id, {
      title: "精选站姿草稿",
      promptZh: "侧身站姿，自然光",
      promptEn: "standing pose, natural light",
    });
    assert.equal(editedA.status, "READY");

    bulkUpdateBatchItems(user, {
      ids: [createdA.item.id],
      addTags: ["棚拍"],
      isNsfw: false,
    });

    // Delete B -> media asset + thumb should be cleaned up immediately
    const delRes = await deleteBatchItems(user, [createdB.item.id]);
    assert.equal(delRes.deletedIds.length, 1);
    assert.equal(delRes.cleanedMediaCount, 1);
    assert.equal(
      getDb()
        .select()
        .from(mediaAssets)
        .where(eq(mediaAssets.id, createdB.item.mediaId))
        .get(),
      undefined
    );

    // Publish A -> enters prompts & syncs media visibility
    const pubRes = await publishBatchItems(user, [createdA.item.id]);
    assert.equal(pubRes.publishedPromptIds.length, 1);
    const promptId = pubRes.publishedPromptIds[0]!;
    const publishedPrompt = getDb()
      .select()
      .from(prompts)
      .where(eq(prompts.id, promptId))
      .get()!;
    assert.equal(publishedPrompt.title, "精选站姿草稿");
    assert.equal(publishedPrompt.visibility, "PUBLIC");

    const coverAfter = getDb()
      .select()
      .from(mediaAssets)
      .where(eq(mediaAssets.id, createdA.item.mediaId))
      .get()!;
    assert.equal(coverAfter.visibility, "PUBLIC");

    const list = listBatchItems(user, { status: "PUBLISHED" });
    assert.equal(list.items.length, 1);
    assert.equal(list.items[0]?.publishedPromptId, promptId);

    const orphans = scanOrphanMedia();
    assert.equal(
      orphans.orphanMedia.some((m) => m.id === createdB.item!.mediaId),
      false
    );
  });

  it("supports /api/v1/media/upload, /api/v1/categories, /api/v1/batch/items, /api/media/[id] Bearer, isNsfw, and OpenAPI origin", async () => {
    const user = await createTestUser("USER", "p6_api_user");
    const { rawToken } = createUserPat({
      userId: user.id,
      name: "Phase6 Full Token",
      scopes: [
        "prompts:read",
        "prompts:write",
        "media:read",
        "media:write",
        "batch:write",
      ],
    });

    // 1. OpenAPI proxy header origin resolution
    const prevPublic = process.env.REFBOX_PUBLIC_URL;
    delete process.env.REFBOX_PUBLIC_URL;
    const proxiedReq = new Request("http://127.0.0.1:3000/api/openapi.json", {
      headers: {
        "x-forwarded-proto": "https",
        "x-forwarded-host": "refbox.example.com",
      },
    });
    assert.equal(resolvePublicOrigin(proxiedReq), "https://refbox.example.com");
    if (prevPublic !== undefined) process.env.REFBOX_PUBLIC_URL = prevPublic;

    // 2. /api/v1/categories
    const catRes = await v1CategoriesGet(
      new Request("http://localhost/api/v1/categories", {
        headers: { Authorization: `Bearer ${rawToken}` },
      })
    );
    assert.equal(catRes.status, 200);
    const catJson = (await catRes.json()) as {
      categories: Array<{ key: string }>;
    };
    assert.ok(catJson.categories.length >= 7);

    // 3. /api/v1/media/upload + deduplication
    const imgBuf = await makePngBuffer(120, 40, 180);
    const makeUploadReq = () => {
      const fd = new FormData();
      fd.set("file", new Blob([new Uint8Array(imgBuf)], { type: "image/png" }), "v1.png");
      fd.set("visibility", "PRIVATE");
      return new Request("http://localhost/api/v1/media/upload", {
        method: "POST",
        headers: { Authorization: `Bearer ${rawToken}` },
        body: fd,
      });
    };

    const up1 = await v1MediaUploadPost(makeUploadReq());
    assert.equal(up1.status, 201);
    const up1Json = (await up1.json()) as {
      asset: { id: string };
      deduplicated: boolean;
    };
    assert.equal(up1Json.deduplicated, false);

    const up2 = await v1MediaUploadPost(makeUploadReq());
    assert.equal(up2.status, 200);
    const up2Json = (await up2.json()) as {
      asset: { id: string };
      deduplicated: boolean;
    };
    assert.equal(up2Json.deduplicated, true);
    assert.equal(up2Json.asset.id, up1Json.asset.id);

    // 4. /api/media/[id] Bearer PAT access (PRIVATE asset owned by PAT user)
    const mediaRes = await mediaGet(
      new Request(`http://localhost/api/media/${up1Json.asset.id}?variant=thumb`, {
        headers: { Authorization: `Bearer ${rawToken}` },
      }),
      { params: Promise.resolve({ id: up1Json.asset.id }) }
    );
    assert.equal(mediaRes.status, 200);
    await mediaRes.arrayBuffer();

    // 5. /api/v1/batch/items POST + GET
    const batchPostRes = await v1BatchPost(
      new Request("http://localhost/api/v1/batch/items", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${rawToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          mediaId: up1Json.asset.id,
          title: "V1 Batch Item",
          promptZh: "测试批量推送",
          promptEn: "test batch push",
        }),
      })
    );
    assert.equal(batchPostRes.status, 201);

    const batchGetRes = await v1BatchGet(
      new Request("http://localhost/api/v1/batch/items?status=READY", {
        headers: { Authorization: `Bearer ${rawToken}` },
      })
    );
    assert.equal(batchGetRes.status, 200);
    const batchListJson = (await batchGetRes.json()) as {
      items: Array<{ title: string }>;
    };
    assert.ok(batchListJson.items.some((i) => i.title === "V1 Batch Item"));

    // 6. /api/v1/prompts isNsfw create, filter, and patch
    const pCreate = await v1PromptsPost(
      new Request("http://localhost/api/v1/prompts", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${rawToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title: "NSFW V1 Prompt",
          category: "FULL",
          visibility: "PRIVATE",
          promptEn: "test nsfw",
          isNsfw: true,
        }),
      })
    );
    assert.equal(pCreate.status, 201);
    const createdPrompt = (await pCreate.json()) as {
      item: { id: string; isNsfw: boolean };
    };
    assert.equal(createdPrompt.item.isNsfw, true);

    const pListDefault = await v1PromptsGet(
      new Request("http://localhost/api/v1/prompts", {
        headers: { Authorization: `Bearer ${rawToken}` },
      })
    );
    const defaultJson = (await pListDefault.json()) as {
      items: Array<{ id: string }>;
    };
    assert.equal(
      defaultJson.items.some((p) => p.id === createdPrompt.item.id),
      false
    );

    const pListNsfw = await v1PromptsGet(
      new Request("http://localhost/api/v1/prompts?nsfwOnly=1", {
        headers: { Authorization: `Bearer ${rawToken}` },
      })
    );
    const nsfwJson = (await pListNsfw.json()) as {
      items: Array<{ id: string }>;
    };
    assert.equal(
      nsfwJson.items.some((p) => p.id === createdPrompt.item.id),
      true
    );

    const pPatch = await v1PromptPatch(
      new Request(`http://localhost/api/v1/prompts/${createdPrompt.item.id}`, {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${rawToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ isNsfw: false }),
      }),
      { params: Promise.resolve({ id: createdPrompt.item.id }) }
    );
    assert.equal(pPatch.status, 200);
    const patchedJson = (await pPatch.json()) as { item: { isNsfw: boolean } };
    assert.equal(patchedJson.item.isNsfw, false);
  });

  it("writes .refbox.json sidecars and restores + merges incrementally from WebDAV", async () => {
    const admin = await createTestUser("ADMIN", "p6_sidecar_admin");
    const davRoot = fs.mkdtempSync(path.join(tmpDir, "dav-"));

    // Minimal WebDAV server supporting PROPFIND, GET, PUT, DELETE, MKCOL, HEAD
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

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address() as { port: number };
    const davUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const sourceDto = createStorageSource({
        name: "Test WebDAV",
        type: "WEBDAV",
        config: {
          url: davUrl,
          username: "",
          password: "",
          authType: "none",
          basePath: "/",
        },
      });

      const imgBuf = await makePngBuffer(50, 190, 140);
      const up = await uploadImageBuffer({
        user: admin,
        buffer: imgBuf,
        declaredMime: "image/png",
        visibility: "PUBLIC",
        requestedSourceId: sourceDto.id,
      });

      const db = getDb();
      const promptId = generateId();
      const now = Date.now();
      db.insert(prompts)
        .values({
          id: promptId,
          title: "WebDAV 伴生测试",
          category: "OUTFIT",
          visibility: "PUBLIC",
          promptZh: "亚麻风衣，街拍",
          promptEn: "linen trench coat, street style",
          negativePrompt: "blurry",
          coverMediaId: up.asset.id,
          authorId: admin.id,
          isNsfw: false,
          createdAt: now,
          updatedAt: now,
        })
        .run();

      await syncPromptSidecar(promptId);
      const sidecarDiskPath = path.join(davRoot, getSidecarPath(up.asset.url ? db.select().from(mediaAssets).where(eq(mediaAssets.id, up.asset.id)).get()!.remotePath : ""));
      assert.equal(fs.existsSync(sidecarDiskPath), true);

      // Simulate another instance by wiping prompts & media_assets from SQLite, keeping WebDAV files
      db.delete(prompts).where(eq(prompts.id, promptId)).run();
      db.delete(mediaAssets).where(eq(mediaAssets.id, up.asset.id)).run();

      const restoreRes = await importFromStorageSource({
        sourceId: sourceDto.id,
        paths: ["/"],
        recursive: true,
        category: "FULL",
        visibility: "PRIVATE",
        tags: [],
        skipExisting: true,
        generateThumbs: false,
        autoTagWithAi: false,
        restoreSidecar: true,
        actorUserId: admin.id,
      });

      assert.equal(restoreRes.importedCount, 1);
      assert.equal(restoreRes.restoredCount, 1);
      const restoredPromptId = restoreRes.imported[0]!.promptId!;
      const restoredPrompt = db
        .select()
        .from(prompts)
        .where(eq(prompts.id, restoredPromptId))
        .get()!;
      assert.equal(restoredPrompt.title, "WebDAV 伴生测试");
      assert.equal(restoredPrompt.category, "OUTFIT");
      assert.equal(restoredPrompt.visibility, "PUBLIC");
      assert.equal(restoredPrompt.promptEn, "linen trench coat, street style");

      // Update sidecar updatedAt to a newer timestamp -> incremental merge
      const sidecarObj = JSON.parse(fs.readFileSync(sidecarDiskPath, "utf8")) as {
        title: string;
        updatedAt: number;
      };
      sidecarObj.title = "WebDAV 增量更新标题";
      sidecarObj.updatedAt = restoredPrompt.updatedAt + 5000;
      fs.writeFileSync(sidecarDiskPath, JSON.stringify(sidecarObj, null, 2));

      const mergeRes = await importFromStorageSource({
        sourceId: sourceDto.id,
        paths: ["/"],
        recursive: true,
        category: "FULL",
        visibility: "PRIVATE",
        tags: [],
        skipExisting: true,
        generateThumbs: false,
        autoTagWithAi: false,
        restoreSidecar: true,
        actorUserId: admin.id,
      });

      assert.equal(mergeRes.updatedCount, 1);
      const mergedPrompt = db
        .select()
        .from(prompts)
        .where(eq(prompts.id, restoredPromptId))
        .get()!;
      assert.equal(mergedPrompt.title, "WebDAV 增量更新标题");

      // Also verify readPromptSidecar returns null cleanly when file missing
      const { WebDavStorageDriver } = await import("../src/lib/storage/webdav-driver");
      const drv = new WebDavStorageDriver({
        url: davUrl,
        username: "",
        password: "",
        authType: "none",
        basePath: "/",
      });
      assert.equal(await readPromptSidecar(drv, "nonexistent/file.png"), null);

      // Keep storageSources row clean if needed
      assert.ok(storageSources);
    } finally {
      server.close();
    }
  });
});
