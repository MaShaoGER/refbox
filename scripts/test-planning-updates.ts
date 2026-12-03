import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import sharp from "sharp";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "refbox-planning-test-"));
process.env.REFBOX_DATA_DIR = tmpDir;
delete process.env.REFBOX_DB_PATH;
delete process.env.REFBOX_SECRET_KEY;

import { eq } from "drizzle-orm";
import { getDb, getSqlite } from "../src/db/index";
import {
  aiProviders,
  generationJobs,
  mediaAssets,
  users,
} from "../src/db/schema";
import { toSafeUser } from "../src/lib/auth";
import { encryptSecret, generateId, hashPassword } from "../src/lib/crypto";
import { createUserPat } from "../src/lib/pat";
import { ADMIN_ALL_PERMISSIONS } from "../src/lib/permissions";
import {
  completeBackgroundTask,
  createBackgroundTask,
  failBackgroundTask,
  getBackgroundTask,
  listApiCallLogs,
  listBackgroundTasks,
  redactSensitiveText,
  updateBackgroundTaskProgress,
} from "../src/lib/runtime-logs";
import {
  imageModelOverridesSchema,
  imageModelProfileSchema,
} from "../src/lib/ai/image-model-profile-schema";
import {
  buildGenerationParamsFill,
  hydrateGenerationJobs,
  selectGenerationJobCandidate,
} from "../src/lib/ai/service";
import { GET as v1CategoriesGet } from "../src/app/api/v1/categories/route";
import type { SafeUser } from "../src/types/api";

async function makePngBuffer(w = 64, h = 64): Promise<Buffer> {
  return sharp({
    create: {
      width: w,
      height: h,
      channels: 4,
      background: { r: 255, g: 77, b: 0, alpha: 1 },
    },
  })
    .png()
    .toBuffer();
}

async function createAdminUser(username: string): Promise<SafeUser> {
  const db = getDb();
  const id = generateId();
  const now = Date.now();
  const passwordHash = await hashPassword("PlanningTestStrong!123");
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
  return toSafeUser(db.select().from(users).where(eq(users.id, id)).get()!);
}

after(() => {
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {
    // ignore cleanup errors
  }
});

describe("Planning Updates Integration", () => {
  it("initializes Schema v13 with background_tasks, api_call_logs, and generation_jobs columns", () => {
    const sqlite = getSqlite();
    const version = Number(sqlite.pragma("user_version", { simple: true }));
    assert.ok(version >= 13);

    const tables = (
      sqlite
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
        .all() as Array<{ name: string }>
    ).map((r) => r.name);
    assert.ok(tables.includes("background_tasks"));
    assert.ok(tables.includes("api_call_logs"));

    const jobCols = (
      sqlite.prepare("PRAGMA table_info(generation_jobs)").all() as Array<{ name: string }>
    ).map((c) => c.name);
    assert.ok(jobCols.includes("parent_job_id"));
    assert.ok(jobCols.includes("parent_media_id"));
    assert.ok(jobCols.includes("candidates_json"));
  });

  it("redacts sensitive credentials and tracks background task lifecycle", async () => {
    const admin = await createAdminUser("logs_admin");
    const redacted = redactSensitiveText(
      "Authorization: Bearer rfb_secret123456789 https://cdn.test/a.png?X-Amz-Signature=abcdef&api_key=sk-proj-1234567890"
    );
    assert.ok(!redacted.includes("rfb_secret123456789"));
    assert.ok(!redacted.includes("abcdef"));
    assert.ok(!redacted.includes("sk-proj-1234567890"));
    assert.ok(redacted.includes("[REDACTED]"));

    const task = createBackgroundTask({
      kind: "STORAGE_SYNC",
      stage: "SCANNING",
      actorId: admin.id,
      targetType: "storage_source",
      targetId: "local",
      initialLog: "开始扫描",
    });
    updateBackgroundTaskProgress(task.id, {
      stage: "PROCESSING",
      totalItems: 4,
      processedItems: 2,
      succeededItems: 2,
      currentItem: "sample.png",
      log: { stage: "PROCESSING", message: "正在处理 sample.png" },
    });
    let current = getBackgroundTask(task.id)!;
    assert.equal(current.status, "RUNNING");
    assert.equal(current.processedItems, 2);
    assert.equal(current.currentItem, "sample.png");

    completeBackgroundTask(task.id, {
      stage: "DONE",
      totalItems: 4,
      processedItems: 4,
      succeededItems: 4,
      failedItems: 0,
      summary: { importedCount: 4 },
      log: "同步完成",
    });
    current = getBackgroundTask(task.id)!;
    assert.equal(current.status, "SUCCEEDED");
    assert.equal(current.processedItems, 4);

    const failedTask = createBackgroundTask({
      kind: "AI_GENERATE",
      stage: "CALLING_UPSTREAM",
      actorId: admin.id,
      relatedJobId: "job-fail-1",
    });
    failBackgroundTask(failedTask.id, {
      errorStage: "CALLING_UPSTREAM",
      errorMessage: "upstream failed with key AIzaSyDummySecretKey123456",
    });
    const fetchedFailed = getBackgroundTask(failedTask.id)!;
    assert.equal(fetchedFailed.status, "FAILED");
    assert.equal(fetchedFailed.errorStage, "CALLING_UPSTREAM");
    assert.ok(!fetchedFailed.errorMessage?.includes("AIzaSyDummySecretKey123456"));

    const tasksPage = listBackgroundTasks({ q: "job-fail-1" });
    assert.equal(tasksPage.total, 1);
    assert.equal(tasksPage.items[0]?.id, failedTask.id);
  });

  it("records /api/v1/* calls in api_call_logs with caller name and request id", async () => {
    const admin = await createAdminUser("v1_logger");
    const { rawToken } = createUserPat({
      userId: admin.id,
      name: "SmokeAgentPAT",
      scopes: ["prompts:read"],
    });

    const req = new Request("http://localhost:3000/api/v1/categories", {
      method: "GET",
      headers: {
        Authorization: `Bearer ${rawToken}`,
      },
    });
    const res = await v1CategoriesGet(req);
    assert.equal(res.status, 200);
    const reqId = res.headers.get("x-request-id");
    assert.ok(reqId);

    const logs = listApiCallLogs({ q: reqId });
    assert.equal(logs.total, 1);
    assert.equal(logs.items[0]?.callerName, "SmokeAgentPAT");
    assert.equal(logs.items[0]?.statusCode, 200);
    assert.equal(logs.items[0]?.path, "/api/v1/categories");
  });

  it("validates extended ImageModelProfile schema fields", () => {
    const valid = imageModelProfileSchema.safeParse({
      sizes: [{ resolution: "1k", aspectRatio: "1:1", size: "1024x1024" }],
      defaultResolution: "1k",
      defaultAspectRatio: "1:1",
      qualities: ["1", "2"],
      defaultQuality: "1",
      maxReferences: 1,
      referenceMode: "generation",
      sendResolutionAndRatio: true,
      maxN: 50,
      defaultN: 1,
      outputsPerRequest: 4,
      negativePromptField: "negative_prompt",
      extraParams: [
        {
          key: "stylize",
          label: "风格化",
          type: "integer",
          min: 0,
          max: 1000,
          defaultValue: 100,
          operations: ["generate", "edit"],
          visibleInWorkbench: true,
        },
      ],
    });
    assert.equal(valid.success, true);

    const invalidDefaultN = imageModelOverridesSchema.safeParse({
      "bad-model": {
        sizes: [{ resolution: "1K", aspectRatio: "1:1", size: "1024x1024" }],
        defaultResolution: "1K",
        defaultAspectRatio: "1:1",
        qualities: [],
        maxReferences: 1,
        referenceMode: "edit",
        sendResolutionAndRatio: false,
        maxN: 2,
        defaultN: 5,
      },
    });
    assert.equal(invalidDefaultN.success, false);
  });

  it("supports generation chains, multi-candidate selection, and replay warnings", async () => {
    const db = getDb();
    const admin = await createAdminUser("chain_user");
    const now = Date.now();

    const providerId = generateId();
    db.insert(aiProviders)
      .values({
        id: providerId,
        name: "TestPopGo",
        providerType: "OPENAI_COMPAT",
        baseUrl: "https://api.popgo.site/v1",
        apiKeyEncrypted: encryptSecret("sk-test-123"),
        modelsJson: JSON.stringify(["Midjourney v8.2"]),
        defaultModel: "Midjourney v8.2",
        capability: "IMAGE",
        scope: "GLOBAL",
        ownerId: null,
        isDefault: true,
        isEnabled: true,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    const m1 = generateId();
    const m2 = generateId();
    const m3 = generateId();
    await makePngBuffer(512, 512);
    for (const [mid, w, h] of [
      [m1, 1024, 1024],
      [m2, 1024, 1024],
      [m3, 1200, 1600],
    ] as const) {
      db.insert(mediaAssets)
        .values({
          id: mid,
          storageSourceId: "local",
          remotePath: `generated/test/${mid}.png`,
          mimeType: "image/png",
          sizeBytes: 1024,
          width: w,
          height: h,
          visibility: "PRIVATE",
          ownerId: admin.id,
          createdAt: now,
        })
        .run();
    }

    const parentJobId = generateId();
    const childJobId = generateId();
    const candidates = [
      { index: 0, status: "SUCCEEDED", mediaId: m1, width: 1024, height: 1024, mimeType: "image/png" },
      { index: 1, status: "SUCCEEDED", mediaId: m2, width: 1024, height: 1024, mimeType: "image/png" },
      { index: 2, status: "FAILED", mediaId: null, width: null, height: null, mimeType: null, errorMessage: "download timeout" },
    ];

    db.insert(generationJobs)
      .values({
        id: parentJobId,
        userId: admin.id,
        groupId: parentJobId,
        providerId,
        modelId: "Midjourney v8.2",
        mode: "TEXT2IMG",
        prompt: "studio portrait",
        negativePrompt: "",
        aspectRatio: "1:1",
        outputMediaId: m1,
        candidatesJson: JSON.stringify(candidates),
        paramsJson: JSON.stringify({
          providerName: "TestPopGo",
          providerScope: "GLOBAL",
          requestedN: 1,
          selectedCandidateIndex: 0,
        }),
        status: "SUCCEEDED",
        createdAt: now,
        completedAt: now + 1000,
      })
      .run();

    db.insert(generationJobs)
      .values({
        id: childJobId,
        userId: admin.id,
        groupId: parentJobId,
        parentJobId,
        parentMediaId: m2,
        providerId,
        modelId: "Midjourney v8.2",
        mode: "EDIT",
        prompt: "change outfit to wool coat",
        negativePrompt: "",
        aspectRatio: "3:4",
        sourceMediaId: m2,
        outputMediaId: m3,
        paramsJson: JSON.stringify({
          providerName: "TestPopGo",
          providerScope: "GLOBAL",
          references: [
            { mediaId: "missing-media-id", roleKey: "source", roleLabel: "基准原图" },
          ],
        }),
        status: "SUCCEEDED",
        createdAt: now + 2000,
        completedAt: now + 3000,
      })
      .run();

    const hydrated = hydrateGenerationJobs(
      db.select().from(generationJobs).where(eq(generationJobs.id, parentJobId)).all()
    )[0];
    assert.equal(hydrated.candidates.length, 3);
    assert.equal(hydrated.returnedCount, 2);
    assert.equal(hydrated.selectedCandidateIndex, 0);

    const switched = selectGenerationJobCandidate(admin, parentJobId, 1);
    assert.equal(switched.job.outputMediaId, m2);
    assert.equal(switched.job.selectedCandidateIndex, 1);

    const fill = buildGenerationParamsFill(admin, childJobId);
    assert.equal(fill.parentJobId, parentJobId);
    assert.ok(fill.missingReferenceIds.includes("missing-media-id"));
    assert.ok(fill.replayWarnings.length >= 1);
  });
});
