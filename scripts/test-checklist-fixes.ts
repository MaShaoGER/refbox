import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import Database from "better-sqlite3";
import { and, eq } from "drizzle-orm";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "refbox-checklist-test-"));
process.env.REFBOX_DATA_DIR = tmpDir;
delete process.env.REFBOX_DB_PATH;
delete process.env.REFBOX_SECRET_KEY;

import { getDb, getSqlite } from "../src/db/index";
import {
  aiUsage,
  apiCallLogs,
  backgroundTasks,
  collectionItems,
  collections,
  generationJobs,
  mediaAssets,
  pixabaySearchCache,
  prompts,
  sessions,
  storageSources,
  users,
} from "../src/db/schema";
import { toSafeUser } from "../src/lib/auth";
import { buildPromptsBackupPayload, createSqliteSnapshotToFile } from "../src/lib/backup";
import {
  createCollectionForUser,
  getCollectionDetail,
  listUserCollections,
} from "../src/lib/collections-service";
import { generateId, hashPassword } from "../src/lib/crypto";
import { runRetentionCleanup, scheduleRetentionCleanup } from "../src/lib/maintenance";
import { ADMIN_ALL_PERMISSIONS } from "../src/lib/permissions";
import { buildPromptKeywordWhere } from "../src/lib/prompt-search";
import { setPromptTags } from "../src/lib/prompts-service";
import { updateSiteSettings } from "../src/lib/settings";
import { cleanupOrphanMedia, isMediaReferenced, scanOrphanMedia } from "../src/lib/storage/cleanup";
import {
  checkLoginRateLimit,
  clearLoginFailures,
  recordLoginFailure,
  resetAllLoginRateLimits,
} from "../src/lib/rate-limit";
import type { SafeUser } from "../src/types/api";

async function createTestUser(username: string): Promise<SafeUser> {
  const db = getDb();
  const now = Date.now();
  const id = generateId();
  const passwordHash = await hashPassword("secret-pass-123");
  db.insert(users)
    .values({
      id,
      username,
      email: `${username}@example.test`,
      displayName: username,
      passwordHash,
      role: "USER",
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

describe("checklist fixes verification", () => {
  it("enforces sliding-window login rate limits and clears on success", () => {
    resetAllLoginRateLimits();
    const ip = "203.0.113.10";
    const id = "alice";
    const t0 = 1_700_000_000_000;

    for (let i = 0; i < 8; i++) {
      const check = checkLoginRateLimit(ip, id, { now: t0 + i * 1000 });
      assert.equal(check.allowed, true);
      recordLoginFailure(ip, id, t0 + i * 1000);
    }

    const blocked = checkLoginRateLimit(ip, id, { now: t0 + 10_000 });
    assert.equal(blocked.allowed, false);
    assert.ok(blocked.retryAfterSec > 0);

    // Different account from same IP is still allowed until IP limit (20)
    const otherUser = checkLoginRateLimit(ip, "bob", { now: t0 + 10_000 });
    assert.equal(otherUser.allowed, true);

    // Clearing identifier failures restores access
    clearLoginFailures(id);
    const afterClear = checkLoginRateLimit(ip, id, { now: t0 + 11_000 });
    assert.equal(afterClear.allowed, true);

    // Window expiration restores access even without clearing
    recordLoginFailure(ip, "charlie", t0);
    for (let i = 0; i < 7; i++) {
      recordLoginFailure(ip, "charlie", t0 + 1000);
    }
    assert.equal(checkLoginRateLimit(ip, "charlie", { now: t0 + 5000 }).allowed, false);
    assert.equal(
      checkLoginRateLimit(ip, "charlie", { now: t0 + 16 * 60 * 1000 }).allowed,
      true
    );
  });

  it("supports FTS5 trigram search, <3 char fallback, and insert/update/delete triggers", async () => {
    const sqlite = getSqlite();
    const db = getDb();
    assert.equal(Number(sqlite.pragma("user_version", { simple: true })), 14);

    const user = await createTestUser("fts_tester");
    const now = Date.now();
    const promptId = generateId();
    db.insert(prompts)
      .values({
        id: promptId,
        title: "赛博朋克雨夜街头",
        category: "SCENE",
        visibility: "PUBLIC",
        promptZh: "霓虹灯影与湿润柏油路面",
        promptEn: "cyberpunk rainy neon street",
        negativePrompt: "",
        notes: "",
        modelHint: "gpt-image-2.6",
        authorId: user.id,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    // >= 3 chars uses FTS5 trigram
    const zhHits = db
      .select({ id: prompts.id })
      .from(prompts)
      .where(buildPromptKeywordWhere("赛博朋克"))
      .all();
    assert.equal(zhHits.some((r) => r.id === promptId), true);

    const enHits = db
      .select({ id: prompts.id })
      .from(prompts)
      .where(buildPromptKeywordWhere("cyberpunk neon"))
      .all();
    assert.equal(enHits.some((r) => r.id === promptId), true);

    setPromptTags(promptId, ["cinematic"]);
    for (const [query, expected] of [
      ["cyberpunk cinematic", true],
      ["霓虹 cinematic", true],
      ["cinematic unknown", false],
    ] as const) {
      const hits = db.select({ id: prompts.id }).from(prompts)
        .where(buildPromptKeywordWhere(query)).all();
      assert.equal(hits.some((r) => r.id === promptId), expected, query);
    }

    // < 3 chars falls back to LIKE
    const shortHits = db
      .select({ id: prompts.id })
      .from(prompts)
      .where(buildPromptKeywordWhere("霓虹"))
      .all();
    assert.equal(shortHits.some((r) => r.id === promptId), true);

    // UPDATE trigger keeps FTS5 index synced
    db.update(prompts)
      .set({ title: "极简森林晨雾", updatedAt: now + 1000 })
      .where(eq(prompts.id, promptId))
      .run();

    const updatedHits = db
      .select({ id: prompts.id })
      .from(prompts)
      .where(buildPromptKeywordWhere("森林晨雾"))
      .all();
    assert.equal(updatedHits.some((r) => r.id === promptId), true);

    const oldHits = db
      .select({ id: prompts.id })
      .from(prompts)
      .where(buildPromptKeywordWhere("赛博朋克"))
      .all();
    assert.equal(oldHits.some((r) => r.id === promptId), false);

    // DELETE trigger removes entry from FTS5 index
    db.delete(prompts).where(eq(prompts.id, promptId)).run();
    const deletedHits = db
      .select({ id: prompts.id })
      .from(prompts)
      .where(buildPromptKeywordWhere("森林晨雾"))
      .all();
    assert.equal(deletedHits.some((r) => r.id === promptId), false);
  });

  it("cleans up expired sessions/caches and aged logs while keeping active records", async () => {
    const db = getDb();
    const user = await createTestUser("cleanup_tester");
    const now = 1_800_000_000_000;
    const dayMs = 24 * 60 * 60 * 1000;

    // Sessions: 1 expired, 1 valid
    db.insert(sessions)
      .values([
        {
          id: generateId(),
          userId: user.id,
          tokenHash: generateId(),
          expiresAt: now - 1000,
          createdAt: now - 5 * dayMs,
        },
        {
          id: generateId(),
          userId: user.id,
          tokenHash: generateId(),
          expiresAt: now + 5 * dayMs,
          createdAt: now - 1000,
        },
      ])
      .run();

    // Pixabay cache: 1 expired, 1 fresh
    db.insert(pixabaySearchCache)
      .values([
        { queryKey: "old-q", responseJson: "{}", expiresAt: now - 5000 },
        { queryKey: "fresh-q", responseJson: "{}", expiresAt: now + 5000 },
      ])
      .run();

    // AI usage: 1 older than 90d, 1 recent
    db.insert(aiUsage)
      .values([
        { id: generateId(), userId: user.id, createdAt: now - 95 * dayMs },
        { id: generateId(), userId: user.id, createdAt: now - 2 * dayMs },
      ])
      .run();

    // API call logs: 1 older than 30d, 1 recent
    db.insert(apiCallLogs)
      .values([
        {
          id: generateId(),
          requestId: "req-old",
          method: "GET",
          path: "/api/v1/prompts",
          statusCode: 200,
          createdAt: now - 35 * dayMs,
        },
        {
          id: generateId(),
          requestId: "req-new",
          method: "GET",
          path: "/api/v1/prompts",
          statusCode: 200,
          createdAt: now - 1 * dayMs,
        },
      ])
      .run();

    // Background tasks: 1 old SUCCEEDED (deleted), 1 old RUNNING (kept), 1 recent SUCCEEDED (kept)
    db.insert(backgroundTasks)
      .values([
        {
          id: generateId(),
          kind: "STORAGE_SYNC",
          status: "SUCCEEDED",
          createdAt: now - 40 * dayMs,
          updatedAt: now - 40 * dayMs,
        },
        {
          id: generateId(),
          kind: "STORAGE_SYNC",
          status: "RUNNING",
          createdAt: now - 40 * dayMs,
          updatedAt: now - 40 * dayMs,
        },
        {
          id: generateId(),
          kind: "STORAGE_SYNC",
          status: "SUCCEEDED",
          createdAt: now - 2 * dayMs,
          updatedAt: now - 2 * dayMs,
        },
      ])
      .run();

    const result = runRetentionCleanup({ now });
    assert.equal(result.sessions, 1);
    assert.equal(result.pixabaySearchCache, 1);
    assert.equal(result.aiUsage, 1);
    assert.equal(result.apiCallLogs, 1);
    assert.equal(result.backgroundTasks, 1);
    assert.equal(result.totalDeleted, 5);

    assert.equal(db.select().from(sessions).where(eq(sessions.userId, user.id)).all().length, 1);
    assert.equal(db.select().from(pixabaySearchCache).all().length, 1);
    assert.equal(db.select().from(backgroundTasks).all().length, 2);
  });

  it("creates consistent SQLite snapshots via VACUUM INTO and exports prompts JSON", async () => {
    const db = getDb();
    const user = await createTestUser("backup_tester");
    const now = Date.now();
    const promptId = generateId();
    db.insert(prompts)
      .values({
        id: promptId,
        title: "快照测试条目",
        category: "FULL",
        visibility: "PUBLIC",
        promptZh: "测试快照内容",
        promptEn: "snapshot test content",
        authorId: user.id,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    const snapshotPath = path.join(tmpDir, "snapshot-check.sqlite");
    createSqliteSnapshotToFile(snapshotPath);
    assert.equal(fs.existsSync(snapshotPath), true);

    const snapDb = new Database(snapshotPath, { readonly: true });
    const row = snapDb
      .prepare("SELECT title FROM prompts WHERE id = ?")
      .get(promptId) as { title: string } | undefined;
    snapDb.close();
    assert.equal(row?.title, "快照测试条目");

    const exportPayload = buildPromptsBackupPayload(user);
    assert.ok(exportPayload.counts.prompts >= 1);
    assert.equal(exportPayload.prompts.some((p) => p.id === promptId), true);
  });

  it("runs retention cleanup again after 24 hours", (t) => {
    t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.now() });
    const db = getDb();
    const queryKey = "scheduled-cleanup";
    const entry = () => db.select().from(pixabaySearchCache)
      .where(eq(pixabaySearchCache.queryKey, queryKey)).get();
    const insert = () => db.insert(pixabaySearchCache)
      .values({ queryKey, responseJson: "{}", expiresAt: Date.now() - 1 }).run();
    const stop = scheduleRetentionCleanup();
    try {
      insert();
      t.mock.timers.tick(9_999);
      assert.ok(entry());
      t.mock.timers.tick(1);
      assert.equal(entry(), undefined);

      insert();
      t.mock.timers.tick(24 * 60 * 60 * 1000 - 1);
      assert.ok(entry());
      t.mock.timers.tick(1);
      assert.equal(entry(), undefined);
    } finally {
      stop();
    }
  });

  it("keeps custom reference images and candidates while scanning and cleaning orphans", async () => {
    const db = getDb();
    const user = await createTestUser("custom_ref_tester");
    const source = db.select().from(storageSources).get()!;
    const now = Date.now();
    const reference = generateId();
    const candidate = generateId();
    const orphan = generateId();
    db.insert(mediaAssets).values([reference, candidate, orphan].map((id): typeof mediaAssets.$inferInsert => ({
      id, storageSourceId: source.id, remotePath: `${id}.png`, ownerId: user.id,
      mimeType: "image/png", sizeBytes: 100, visibility: "PRIVATE", createdAt: now,
    }))).run();
    db.insert(generationJobs).values([
      {
        id: generateId(), userId: user.id, modelId: "test-image", prompt: "fixture", createdAt: now,
        paramsJson: JSON.stringify({ references: [null, { roleKey: "custom", mediaId: reference }] }),
        candidatesJson: JSON.stringify(["invalid entry", { index: 0, mediaId: candidate }]),
      },
      {
        id: generateId(), userId: user.id, modelId: "test-image", prompt: "legacy", createdAt: now,
        paramsJson: "{invalid", candidatesJson: "{invalid",
      },
    ]).run();

    assert.equal(isMediaReferenced(reference), true);
    assert.equal(isMediaReferenced(candidate), true);
    assert.equal(isMediaReferenced(orphan), false);
    const orphanIds = new Set(scanOrphanMedia().orphanMedia.map((item) => item.id));
    assert.equal(orphanIds.has(reference), false);
    assert.equal(orphanIds.has(candidate), false);
    assert.equal(orphanIds.has(orphan), true);
    assert.equal((await cleanupOrphanMedia([reference, candidate])).deletedMediaCount, 0);
  });

  it("derives collection covers and counts from visible members and honors guest permissions", async () => {
    const db = getDb();
    const user = await createTestUser("collection_tester");
    const now = Date.now();
    const promptId = generateId();
    const coverId = generateId();
    db.insert(mediaAssets).values({
      id: coverId, storageSourceId: db.select().from(storageSources).get()!.id,
      remotePath: `${coverId}.png`, mimeType: "image/png", sizeBytes: 100,
      visibility: "PUBLIC", ownerId: user.id, createdAt: now,
    }).run();
    db.insert(prompts)
      .values({
        id: promptId,
        title: "收藏夹测试素材",
        category: "FULL",
        visibility: "PUBLIC",
        promptZh: "光影测试",
        promptEn: "lighting test",
        coverMediaId: coverId,
        authorId: user.id,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    const col = createCollectionForUser(user, {
      name: "角色参考",
      description: "测试合集",
      visibility: "PUBLIC",
    });
    assert.equal(col.name, "角色参考");
    assert.equal(col.itemCount, 0);

    db.insert(collectionItems)
      .values({
        collectionId: col.id,
        promptId,
        sortOrder: 0,
        addedAt: now,
      })
      .run();

    const listed = listUserCollections(user, promptId);
    const found = listed.find((c) => c.id === col.id);
    assert.equal(found?.itemCount, 1);
    assert.equal(found?.containsPrompt, true);
    assert.equal(found?.coverMedia?.id, coverId);

    updateSiteSettings({ allowGuestBrowse: false });
    assert.equal(getCollectionDetail(col.id, null), null);
    updateSiteSettings({ allowGuestBrowse: true });
    assert.equal(getCollectionDetail(col.id, null)?.collection.coverMedia?.id, coverId);
    db.update(prompts).set({ visibility: "PRIVATE" }).where(eq(prompts.id, promptId)).run();
    const guestDetail = getCollectionDetail(col.id, null);
    assert.equal(guestDetail?.collection.itemCount, 0);
    assert.equal(guestDetail?.collection.coverMedia, null);

    const detail = getCollectionDetail(col.id, user);
    assert.equal(detail?.items.length, 1);
    assert.equal(detail?.items[0]?.id, promptId);

    // Removing item updates count
    db.update(collections).set({ coverMediaId: coverId }).where(eq(collections.id, col.id)).run();
    db.delete(collectionItems)
      .where(
        and(
          eq(collectionItems.collectionId, col.id),
          eq(collectionItems.promptId, promptId)
        )
      )
      .run();
    const empty = listUserCollections(user, promptId).find((c) => c.id === col.id);
    assert.equal(empty?.containsPrompt, false);
    assert.equal(empty?.itemCount, 0);
    assert.equal(empty?.coverMedia, null);

    // Deleting collection removes record cleanly
    db.delete(collections).where(eq(collections.id, col.id)).run();
    assert.equal(getCollectionDetail(col.id, user), null);
  });
});
