import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import sharp from "sharp";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "refbox-batch-gen-test-"));
process.env.REFBOX_DATA_DIR = tmpDir;
delete process.env.REFBOX_DB_PATH;
delete process.env.REFBOX_SECRET_KEY;

import { eq } from "drizzle-orm";
import { getDb, getSqlite } from "../src/db/index";
import {
  generationBatches,
  generationBatchItems,
  generationJobs,
  users,
} from "../src/db/schema";
import { toSafeUser } from "../src/lib/auth";
import { generateId, hashPassword } from "../src/lib/crypto";
import { ADMIN_ALL_PERMISSIONS } from "../src/lib/permissions";
import { uploadImageBuffer } from "../src/lib/storage/upload";
import {
  addGenerationBatchItem,
  buildBatchItemGenerateRequest,
  createGenerationBatch,
  deleteGenerationBatchItem,
  executeBatchAction,
  getGenerationBatchDetail,
  listGenerationBatches,
  recoverOrphanedGenerationBatches,
  reorderGenerationBatchItems,
  resetBatchSchedulerStateForTests,
  updateGenerationBatch,
  updateGenerationBatchItem,
  waitForBatchRun,
  type BatchItemJobRunner,
} from "../src/lib/ai/batch-generate";
import { AiServiceError, getUserQuotaSummary } from "../src/lib/ai/service";
import { createUserPat } from "../src/lib/pat";
import { buildStoreZip } from "../src/lib/zip";
import type { GenerateImageResponse, SafeUser } from "../src/types/api";
import {
  GET as v1BatchesGet,
  POST as v1BatchesPost,
} from "../src/app/api/v1/ai/batches/route";
import {
  DELETE as v1BatchDelete,
  GET as v1BatchGet,
  PATCH as v1BatchPatch,
} from "../src/app/api/v1/ai/batches/[id]/route";
import {
  POST as v1BatchActionsPost,
} from "../src/app/api/v1/ai/batches/[id]/actions/route";
import {
  POST as v1BatchItemsPost,
  PUT as v1BatchItemsPut,
} from "../src/app/api/v1/ai/batches/[id]/items/route";
import {
  DELETE as v1BatchItemDelete,
  PATCH as v1BatchItemPatch,
} from "../src/app/api/v1/ai/batches/[id]/items/[itemId]/route";

async function makePngBuffer(r: number, g: number, b: number): Promise<Buffer> {
  return sharp({
    create: {
      width: 32,
      height: 32,
      channels: 4,
      background: { r, g, b, alpha: 1 },
    },
  })
    .png()
    .toBuffer();
}

async function createTestUser(username: string): Promise<SafeUser> {
  const db = getDb();
  const id = generateId();
  const now = Date.now();
  const passwordHash = await hashPassword("BatchTestStrongPass!123");
  db.insert(users)
    .values({
      id,
      username,
      email: `${username}@example.test`,
      displayName: username,
      passwordHash,
      role: "ADMIN",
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

async function createFakeJobAndResult(params: {
  user: SafeUser;
  prompt: string;
  color: [number, number, number];
}): Promise<GenerateImageResponse> {
  const db = getDb();
  const buf = await makePngBuffer(params.color[0], params.color[1], params.color[2]);
  const uploaded = await uploadImageBuffer({
    user: params.user,
    buffer: buf,
    declaredMime: "image/png",
    visibility: "PRIVATE",
  });
  const jobId = generateId();
  const now = Date.now();
  db.insert(generationJobs)
    .values({
      id: jobId,
      userId: params.user.id,
      groupId: jobId,
      modelId: "mock-image-v1",
      mode: "TEXT2IMG",
      prompt: params.prompt,
      negativePrompt: "",
      outputMediaId: uploaded.asset.id,
      status: "SUCCEEDED",
      createdAt: now,
      completedAt: now,
    })
    .run();

  return {
    job: {
      id: jobId,
      groupId: jobId,
      parentJobId: null,
      parentMediaId: null,
      requestedN: 1,
      returnedCount: 1,
      selectedCandidateIndex: 0,
      candidates: [],
      userId: params.user.id,
      providerId: null,
      providerName: "MockProvider",
      providerScope: "USER",
      modelId: "mock-image-v1",
      mode: "TEXT2IMG",
      prompt: params.prompt,
      negativePrompt: "",
      aspectRatio: null,
      references: [],
      subjectMediaId: null,
      subjectMedia: null,
      poseMediaId: null,
      poseMedia: null,
      outfitMediaId: null,
      outfitMedia: null,
      sourceMediaId: null,
      sourceMedia: null,
      outputMediaId: uploaded.asset.id,
      outputMedia: uploaded.asset,
      status: "SUCCEEDED",
      errorMessage: null,
      durationMs: 10,
      createdAt: now,
      completedAt: now,
    },
    quota: getUserQuotaSummary(params.user),
  };
}

after(() => {
  try {
    getSqlite().close();
  } catch {
    // ignore
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe("M1: Storyboard Batch Generation Data Layer & Scheduler", () => {
  it("supports idempotent batch creation, panel CRUD, and reordering", async () => {
    const user = await createTestUser("batch_crud_user");
    assert.ok(Number(getSqlite().pragma("user_version", { simple: true })) >= 15);

    const b1 = createGenerationBatch({
      user,
      input: {
        title: "雨夜便利店",
        idempotencyKey: "idem-story-001",
        items: [
          { title: "进门", prompt: "少女推开便利店门" },
          { title: "拿伞", prompt: "看向窗外大雨" },
        ],
      },
    });
    const b2 = createGenerationBatch({
      user,
      input: {
        title: "不同标题不应新建",
        idempotencyKey: "idem-story-001",
      },
    });
    assert.equal(b1.id, b2.id);
    assert.equal(b1.items?.length, 2);
    assert.equal(b1.items?.[0].code, "P01");
    assert.equal(b1.items?.[1].code, "P02");

    const afterAdd = addGenerationBatchItem({
      userId: user.id,
      batchId: b1.id,
      input: {
        title: "中景对视",
        prompt: "店员递出热饮",
        insertAfterItemId: b1.items![0].id,
      },
    });
    assert.equal(afterAdd.items?.length, 3);
    assert.deepEqual(
      afterAdd.items?.map((i) => [i.code, i.title]),
      [
        ["P01", "进门"],
        ["P02", "中景对视"],
        ["P03", "拿伞"],
      ]
    );

    const reversedIds = afterAdd.items!.map((i) => i.id).reverse();
    const reordered = reorderGenerationBatchItems({
      userId: user.id,
      batchId: b1.id,
      itemIds: reversedIds,
    });
    assert.deepEqual(
      reordered.items?.map((i) => [i.code, i.title]),
      [
        ["P01", "拿伞"],
        ["P02", "中景对视"],
        ["P03", "进门"],
      ]
    );

    const afterDelete = deleteGenerationBatchItem({
      userId: user.id,
      batchId: b1.id,
      itemId: reordered.items![1].id,
    });
    assert.equal(afterDelete.items?.length, 2);
    assert.deepEqual(
      afterDelete.items?.map((i) => [i.code, i.title]),
      [
        ["P01", "拿伞"],
        ["P02", "进门"],
      ]
    );

    const list = listGenerationBatches({ userId: user.id });
    assert.equal(list.total >= 1, true);
  });

  it("runs 5 panels with bounded concurrency, chainPrev dependency injection, and muted global refs", async () => {
    const user = await createTestUser("batch_chain_user");
    const globalRef1 = await uploadImageBuffer({
      user,
      buffer: await makePngBuffer(255, 0, 0),
      declaredMime: "image/png",
      visibility: "PRIVATE",
    });
    const globalRef2 = await uploadImageBuffer({
      user,
      buffer: await makePngBuffer(0, 255, 0),
      declaredMime: "image/png",
      visibility: "PRIVATE",
    });

    const batch = createGenerationBatch({
      user,
      input: {
        title: "5格连贯测试",
        globalStylePrompt: "日系赛博朋克漫画风",
        globalRefs: [
          { id: "g-char", mediaId: globalRef1.asset.id, roleKey: "subject", roleLabel: "主角" },
          { id: "g-style", mediaId: globalRef2.asset.id, roleKey: "style", roleLabel: "画风" },
        ],
        concurrency: 2,
        items: [
          { title: "P1 起手", prompt: "远景街道", chainPrev: false },
          { title: "P2 承接1", prompt: "主角转身", chainPrev: true },
          {
            title: "P3 空镜屏蔽主角",
            prompt: "雨滴落在霓虹招牌上",
            chainPrev: false,
            mutedGlobalRefIds: ["g-char"],
          },
          { title: "P4 并行", prompt: "地铁站口", chainPrev: false },
          { title: "P5 承接4", prompt: "走进站台", chainPrev: true },
        ],
      },
    });

    let activeCount = 0;
    let maxActive = 0;
    const timeline: string[] = [];
    const capturedInputs = new Map<string, Parameters<BatchItemJobRunner>[0]["input"]>();
    const outputByCode = new Map<string, string>();

    const runner: BatchItemJobRunner = async ({ item, input }) => {
      activeCount += 1;
      maxActive = Math.max(maxActive, activeCount);
      timeline.push(`start:${item.code}`);
      capturedInputs.set(item.code, input);
      await new Promise((r) => setTimeout(r, item.code === "P01" ? 45 : 20));
      const res = await createFakeJobAndResult({
        user,
        prompt: input.prompt || item.code,
        color: [50, 100, 150],
      });
      outputByCode.set(item.code, res.job.outputMediaId!);
      timeline.push(`end:${item.code}`);
      activeCount -= 1;
      return res;
    };

    const started = await executeBatchAction({
      user,
      batchId: batch.id,
      action: "run",
      runner,
    });
    assert.equal(started.started, true);
    await waitForBatchRun(batch.id);

    const doneBatch = getGenerationBatchDetail({ userId: user.id, batchId: batch.id });
    assert.equal(doneBatch.status, "SUCCEEDED");
    assert.equal(doneBatch.doneItems, 5);
    assert.equal(doneBatch.failedItems, 0);
    assert.ok(maxActive <= 2 && maxActive >= 1, `expected maxActive in [1,2], got ${maxActive}`);

    // Verify P02 waited for P01 and received P01's outputMediaId
    assert.ok(
      timeline.indexOf("end:P01") < timeline.indexOf("start:P02"),
      "P02 must start after P01 finishes"
    );
    assert.ok(
      timeline.indexOf("end:P04") < timeline.indexOf("start:P05"),
      "P05 must start after P04 finishes"
    );

    const p2Refs = capturedInputs.get("P02")?.references ?? [];
    assert.equal(p2Refs[0]?.roleKey, "continuity");
    assert.equal(p2Refs[0]?.mediaId, outputByCode.get("P01"));
    assert.equal(capturedInputs.get("P02")?.parentMediaId, outputByCode.get("P01"));

    // Verify P03 muted g-char so only g-style remains
    const p3Refs = capturedInputs.get("P03")?.references ?? [];
    assert.deepEqual(
      p3Refs.map((r) => r.mediaId),
      [globalRef2.asset.id]
    );
  });

  it("marks edited DONE panels as DIRTY and selectively reruns only DIRTY panels", async () => {
    const user = await createTestUser("batch_dirty_user");
    const batch = createGenerationBatch({
      user,
      input: {
        title: "增量重绘",
        items: [
          { title: "P1", prompt: "开场" },
          { title: "P2", prompt: "承接动作", chainPrev: true },
          { title: "P3", prompt: "结尾" },
        ],
      },
    });

    const executedCodes: string[] = [];
    const runner: BatchItemJobRunner = async ({ item, input }) => {
      executedCodes.push(item.code);
      return createFakeJobAndResult({
        user,
        prompt: input.prompt || item.code,
        color: [80, 120, 200],
      });
    };

    await executeBatchAction({ user, batchId: batch.id, action: "run", runner });
    await waitForBatchRun(batch.id);
    assert.deepEqual(executedCodes.sort(), ["P01", "P02", "P03"]);

    const doneBatch = getGenerationBatchDetail({ userId: user.id, batchId: batch.id });
    const p1OutputId = doneBatch.items![0].outputMediaId;
    const p2Id = doneBatch.items![1].id;

    // Editing non-generation metadata (title) alone should NOT dirty
    const afterTitleEdit = updateGenerationBatchItem({
      userId: user.id,
      batchId: batch.id,
      itemId: p2Id,
      patch: { title: "雨中停步" },
    });
    assert.equal(afterTitleEdit.items![1].status, "DONE");

    // Editing prompt DOES transition DONE -> DIRTY
    const afterPromptEdit = updateGenerationBatchItem({
      userId: user.id,
      batchId: batch.id,
      itemId: p2Id,
      patch: { prompt: "主角抬头望向屋檐" },
    });
    assert.equal(afterPromptEdit.items![1].status, "DIRTY");

    executedCodes.length = 0;
    let p2ReceivedPrevId: string | undefined;
    await executeBatchAction({
      user,
      batchId: batch.id,
      action: "run",
      overrides: { onlyDirty: true },
      runner: async ({ item, input }) => {
        executedCodes.push(item.code);
        p2ReceivedPrevId = input.parentMediaId ?? undefined;
        return createFakeJobAndResult({
          user,
          prompt: input.prompt || item.code,
          color: [90, 130, 210],
        });
      },
    });
    await waitForBatchRun(batch.id);

    assert.deepEqual(executedCodes, ["P02"]);
    assert.equal(p2ReceivedPrevId, p1OutputId);
    const finalBatch = getGenerationBatchDetail({ userId: user.id, batchId: batch.id });
    assert.equal(finalBatch.status, "SUCCEEDED");
    assert.equal(finalBatch.doneItems, 3);
  });

  it("supports retry_failed, pilotFirst, and pause/resume lifecycle", async () => {
    const user = await createTestUser("batch_ctrl_user");
    const batch = createGenerationBatch({
      user,
      input: {
        title: "控制流测试",
        concurrency: 1,
        items: [
          { title: "P1", prompt: "一" },
          { title: "P2", prompt: "二" },
          { title: "P3", prompt: "三" },
        ],
      },
    });

    // 1) Pilot First: runs only P01 and pauses
    const pilotRuns: string[] = [];
    await executeBatchAction({
      user,
      batchId: batch.id,
      action: "run",
      overrides: { pilotFirst: true },
      runner: async ({ item, input }) => {
        pilotRuns.push(item.code);
        return createFakeJobAndResult({
          user,
          prompt: input.prompt || item.code,
          color: [10, 20, 30],
        });
      },
    });
    await waitForBatchRun(batch.id);
    assert.deepEqual(pilotRuns, ["P01"]);
    const afterPilot = getGenerationBatchDetail({ userId: user.id, batchId: batch.id });
    assert.equal(afterPilot.status, "PAUSED");
    assert.equal(afterPilot.doneItems, 1);

    // 2) Run remaining, pause mid-flight after P02 starts
    let pauseTriggered = false;
    await executeBatchAction({
      user,
      batchId: batch.id,
      action: "resume",
      runner: async ({ item, input }) => {
        if (item.code === "P02" && !pauseTriggered) {
          pauseTriggered = true;
          await executeBatchAction({ user, batchId: batch.id, action: "pause" });
        }
        await new Promise((r) => setTimeout(r, 20));
        return createFakeJobAndResult({
          user,
          prompt: input.prompt || item.code,
          color: [40, 50, 60],
        });
      },
    });
    await waitForBatchRun(batch.id);
    const afterPause = getGenerationBatchDetail({ userId: user.id, batchId: batch.id });
    assert.equal(afterPause.status, "PAUSED");
    assert.equal(afterPause.doneItems, 2);
    assert.equal(afterPause.items![2].status, "PENDING");

    // 3) Resume P03 and fail it once, then retry_failed to recover
    await executeBatchAction({
      user,
      batchId: batch.id,
      action: "resume",
      runner: async () => {
        throw new Error("Simulated upstream 502");
      },
    });
    await waitForBatchRun(batch.id);
    const afterFail = getGenerationBatchDetail({ userId: user.id, batchId: batch.id });
    assert.equal(afterFail.status, "PARTIAL_FAILED");
    assert.equal(afterFail.failedItems, 1);
    assert.equal(afterFail.items![2].status, "FAILED");
    assert.equal(afterFail.items![2].retryCount, 1);

    const retried: string[] = [];
    await executeBatchAction({
      user,
      batchId: batch.id,
      action: "retry_failed",
      runner: async ({ item, input }) => {
        retried.push(item.code);
        return createFakeJobAndResult({
          user,
          prompt: input.prompt || item.code,
          color: [70, 80, 90],
        });
      },
    });
    await waitForBatchRun(batch.id);
    assert.deepEqual(retried, ["P03"]);
    const recovered = getGenerationBatchDetail({ userId: user.id, batchId: batch.id });
    assert.equal(recovered.status, "SUCCEEDED");
    assert.equal(recovered.doneItems, 3);
    assert.equal(recovered.failedItems, 0);
  });

  it("pauses cleanly on QUOTA_EXCEEDED and recovers orphaned RUNNING batches", async () => {
    const user = await createTestUser("batch_quota_orphan_user");
    const batch = createGenerationBatch({
      user,
      input: {
        title: "配额与孤儿恢复",
        concurrency: 1,
        items: [
          { title: "P1", prompt: "第一格" },
          { title: "P2", prompt: "第二格" },
        ],
      },
    });

    await executeBatchAction({
      user,
      batchId: batch.id,
      action: "run",
      runner: async ({ item, input }) => {
        if (item.code === "P02") {
          throw new AiServiceError("今日共享 AI 配额已用完", 429, "QUOTA_EXCEEDED");
        }
        return createFakeJobAndResult({
          user,
          prompt: input.prompt || item.code,
          color: [100, 110, 120],
        });
      },
    });
    await waitForBatchRun(batch.id);

    const afterQuota = getGenerationBatchDetail({ userId: user.id, batchId: batch.id });
    assert.equal(afterQuota.status, "PAUSED");
    assert.equal(afterQuota.items![0].status, "DONE");
    assert.equal(afterQuota.items![1].status, "PENDING");
    assert.equal(afterQuota.failedItems, 0);

    // Simulate process restart leaving RUNNING rows in DB
    const db = getDb();
    resetBatchSchedulerStateForTests();
    db.update(generationBatches)
      .set({ status: "RUNNING" })
      .where(eq(generationBatches.id, batch.id))
      .run();
    db.update(generationBatchItems)
      .set({ status: "RUNNING" })
      .where(eq(generationBatchItems.id, afterQuota.items![1].id))
      .run();

    const recovered = recoverOrphanedGenerationBatches();
    assert.equal(recovered.recoveredBatches >= 1, true);
    assert.equal(recovered.recoveredItems >= 1, true);

    const afterRecover = getGenerationBatchDetail({ userId: user.id, batchId: batch.id });
    assert.equal(afterRecover.status, "PAUSED");
    assert.equal(afterRecover.items![1].status, "PENDING");
  });

  it("builds valid store-mode PKZIP archives for storyboard exports", () => {
    const payloadA = new TextEncoder().encode("hello-panel-01");
    const payloadB = new TextEncoder().encode('{"panels":2}');
    const zip = buildStoreZip([
      { name: "P01_雨夜.txt", data: payloadA },
      { name: "storyboard.json", data: payloadB },
    ]);

    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    // Local file header signature PK\x03\x04
    assert.equal(view.getUint32(0, true), 0x04034b50);
    // End of central directory signature PK\x05\x06 at last 22 bytes
    const eocdOffset = zip.byteLength - 22;
    assert.equal(view.getUint32(eocdOffset, true), 0x06054b50);
    assert.equal(view.getUint16(eocdOffset + 8, true), 2);
    assert.equal(view.getUint16(eocdOffset + 10, true), 2);
  });
});

describe("M3: v1 PAT Batch Generation API Routes", () => {
  it("enforces PAT auth & ai:generate scope and supports full batch CRUD + actions", async () => {
    const user = await createTestUser("v1_pat_batch_user");
    const readOnlyPat = createUserPat({
      userId: user.id,
      name: "read-only",
      scopes: ["prompts:read"],
    });
    const aiPat = createUserPat({
      userId: user.id,
      name: "ai-batch",
      scopes: ["ai:generate"],
    });

    // 1) Missing Authorization -> 401
    const unauthRes = await v1BatchesGet(
      new Request("http://localhost/api/v1/ai/batches")
    );
    assert.equal(unauthRes.status, 401);

    // 2) PAT lacking ai:generate -> 403
    const forbiddenRes = await v1BatchesPost(
      new Request("http://localhost/api/v1/ai/batches", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${readOnlyPat.rawToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ title: "无权限测试" }),
      })
    );
    assert.equal(forbiddenRes.status, 403);

    const authHeaders = {
      Authorization: `Bearer ${aiPat.rawToken}`,
      "Content-Type": "application/json",
    };

    // 3) Create batch -> 201 with source=API
    const createRes = await v1BatchesPost(
      new Request("http://localhost/api/v1/ai/batches", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          title: "PAT 批次测试",
          items: [
            { title: "首格", prompt: "雨夜街头" },
            { title: "次格", prompt: "便利店门前", chainPrev: true },
          ],
        }),
      })
    );
    assert.equal(createRes.status, 201);
    const createdJson = await createRes.json();
    const batchId = createdJson.batch.id as string;
    assert.equal(createdJson.batch.source, "API");
    assert.equal(createdJson.batch.items.length, 2);

    // List & Detail & Patch
    const listRes = await v1BatchesGet(
      new Request("http://localhost/api/v1/ai/batches?page=1&pageSize=10", {
        headers: { Authorization: `Bearer ${aiPat.rawToken}` },
      })
    );
    assert.equal(listRes.status, 200);
    const listJson = await listRes.json();
    assert.equal(
      listJson.items.some((b: { id: string }) => b.id === batchId),
      true
    );

    const detailRes = await v1BatchGet(
      new Request(`http://localhost/api/v1/ai/batches/${batchId}`, {
        headers: { Authorization: `Bearer ${aiPat.rawToken}` },
      }),
      { params: Promise.resolve({ id: batchId }) }
    );
    assert.equal(detailRes.status, 200);

    const patchRes = await v1BatchPatch(
      new Request(`http://localhost/api/v1/ai/batches/${batchId}`, {
        method: "PATCH",
        headers: authHeaders,
        body: JSON.stringify({ title: "PAT 批次测试-已更新" }),
      }),
      { params: Promise.resolve({ id: batchId }) }
    );
    assert.equal(patchRes.status, 200);
    assert.equal((await patchRes.json()).batch.title, "PAT 批次测试-已更新");

    // 4) Add, reorder, patch, delete items
    const addItemRes = await v1BatchItemsPost(
      new Request(`http://localhost/api/v1/ai/batches/${batchId}/items`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ title: "第三格", prompt: "透明雨伞" }),
      }),
      { params: Promise.resolve({ id: batchId }) }
    );
    assert.equal(addItemRes.status, 201);
    const afterAddJson = await addItemRes.json();
    assert.equal(afterAddJson.batch.items.length, 3);
    const itemIds = afterAddJson.batch.items.map((i: { id: string }) => i.id) as string[];
    const thirdItemId = itemIds[2];

    const reorderRes = await v1BatchItemsPut(
      new Request(`http://localhost/api/v1/ai/batches/${batchId}/items`, {
        method: "PUT",
        headers: authHeaders,
        body: JSON.stringify({ itemIds: [thirdItemId, itemIds[0], itemIds[1]] }),
      }),
      { params: Promise.resolve({ id: batchId }) }
    );
    assert.equal(reorderRes.status, 200);
    assert.equal((await reorderRes.json()).batch.items[0].id, thirdItemId);

    const patchItemRes = await v1BatchItemPatch(
      new Request(
        `http://localhost/api/v1/ai/batches/${batchId}/items/${thirdItemId}`,
        {
          method: "PATCH",
          headers: authHeaders,
          body: JSON.stringify({ title: "第三格-改" }),
        }
      ),
      { params: Promise.resolve({ id: batchId, itemId: thirdItemId }) }
    );
    assert.equal(patchItemRes.status, 200);
    assert.equal((await patchItemRes.json()).batch.items[0].title, "第三格-改");

    const delItemRes = await v1BatchItemDelete(
      new Request(
        `http://localhost/api/v1/ai/batches/${batchId}/items/${thirdItemId}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${aiPat.rawToken}` },
        }
      ),
      { params: Promise.resolve({ id: batchId, itemId: thirdItemId }) }
    );
    assert.equal(delItemRes.status, 200);
    assert.equal((await delItemRes.json()).batch.items.length, 2);

    // 5) Cancel action & delete batch
    const cancelRes = await v1BatchActionsPost(
      new Request(`http://localhost/api/v1/ai/batches/${batchId}/actions`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ action: "cancel" }),
      }),
      { params: Promise.resolve({ id: batchId }) }
    );
    assert.equal(cancelRes.status, 200);
    const cancelJson = await cancelRes.json();
    assert.equal(cancelJson.batch.status, "CANCELLED");

    const delBatchRes = await v1BatchDelete(
      new Request(`http://localhost/api/v1/ai/batches/${batchId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${aiPat.rawToken}` },
      }),
      { params: Promise.resolve({ id: batchId }) }
    );
    assert.equal(delBatchRes.status, 200);
  });
});

describe("Direct speech-bubble slots (globalBubbleStyle & bubbleStyle)", () => {
  it("persists bubble styles, injects direct-bubble directives when dialogue is present, and marks DONE items DIRTY on edits", async () => {
    const user = await createTestUser("bubble_slot_user");
    const created = createGenerationBatch({
      user,
      input: {
        title: "直出对话泡测试",
        globalStylePrompt: "Japanese anime comic, crisp cel shading, no text, no speech bubble",
        globalBubbleStyle: "日系彩漫白底细黑边圆角对话泡，清晰简体中文",
        items: [
          {
            title: "有对白格",
            shotSize: "近景",
            cameraAngle: "平视",
            prompt: "少女在河堤微笑回头",
            negativePrompt: "lowres, blurry, speech bubble, text, watermark",
            dialogue: "刚放学就这么巧？",
            bubbleStyle: "右上角气泡指向女主",
          },
          {
            title: "无对白空镜",
            shotSize: "特写",
            cameraAngle: "俯拍",
            prompt: "桌上热红茶特写",
            negativePrompt: "lowres, blurry, speech bubble, text, watermark",
            dialogue: "",
            bubbleStyle: "",
          },
        ],
      },
    });

    assert.equal(created.globalBubbleStyle, "日系彩漫白底细黑边圆角对话泡，清晰简体中文");
    const panelWithDialogue = created.items![0]!;
    const panelEmpty = created.items![1]!;
    assert.equal(panelWithDialogue.bubbleStyle, "右上角气泡指向女主");

    const reqWithBubble = buildBatchItemGenerateRequest(created, panelWithDialogue);
    const promptWithBubble = reqWithBubble.prompt ?? "";
    assert.equal(promptWithBubble.includes("【漫画对话泡直出】"), true);
    assert.equal(promptWithBubble.includes("日系彩漫白底细黑边圆角对话泡，清晰简体中文"), true);
    assert.equal(promptWithBubble.includes("右上角气泡指向女主"), true);
    assert.equal(promptWithBubble.includes("刚放学就这么巧？"), true);
    assert.equal(/\bno\s+(?:text|speech\s+bubble)\b/i.test(promptWithBubble), false);
    assert.equal(reqWithBubble.negativePrompt, "lowres, blurry, watermark");

    const reqNoBubble = buildBatchItemGenerateRequest(created, panelEmpty);
    const promptNoBubble = reqNoBubble.prompt ?? "";
    assert.equal(promptNoBubble.includes("【漫画对话泡直出】"), false);
    assert.equal(promptNoBubble.includes("no text, no speech bubble"), true);
    assert.equal(
      reqNoBubble.negativePrompt,
      "lowres, blurry, speech bubble, text, watermark"
    );

    const updatedGlobal = updateGenerationBatch({
      userId: user.id,
      batchId: created.id,
      patch: { globalBubbleStyle: "传统日漫竖排椭圆白泡" },
    });
    assert.equal(updatedGlobal.globalBubbleStyle, "传统日漫竖排椭圆白泡");

    // Run pilot on first panel, then confirm editing dialogue or bubbleStyle marks DONE -> DIRTY
    await executeBatchAction({
      user,
      batchId: created.id,
      action: "run",
      itemId: panelWithDialogue.id,
      runner: async ({ input, item }) =>
        createFakeJobAndResult({
          user,
          prompt: input.prompt || item.code,
          color: [180, 190, 200],
        }),
    });
    await waitForBatchRun(created.id);

    const afterRun = getGenerationBatchDetail({ userId: user.id, batchId: created.id });
    assert.equal(afterRun.items![0]!.status, "DONE");

    const afterBubbleStyleEdit = updateGenerationBatchItem({
      userId: user.id,
      batchId: created.id,
      itemId: panelWithDialogue.id,
      patch: { bubbleStyle: "左上角锯齿怒吼泡" },
    });
    assert.equal(afterBubbleStyleEdit.items![0]!.status, "DIRTY");
    assert.equal(afterBubbleStyleEdit.items![0]!.bubbleStyle, "左上角锯齿怒吼泡");

    // Force back to DONE and verify editing dialogue also marks DIRTY
    const db = getDb();
    db.update(generationBatchItems)
      .set({ status: "DONE" })
      .where(eq(generationBatchItems.id, panelWithDialogue.id))
      .run();

    const afterDialogueEdit = updateGenerationBatchItem({
      userId: user.id,
      batchId: created.id,
      itemId: panelWithDialogue.id,
      patch: { dialogue: "换一句新台词！" },
    });
    assert.equal(afterDialogueEdit.items![0]!.status, "DIRTY");
    assert.equal(afterDialogueEdit.items![0]!.dialogue, "换一句新台词！");
  });
});
