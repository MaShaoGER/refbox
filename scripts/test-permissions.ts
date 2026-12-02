import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "refbox-permissions-test-"));
process.env.REFBOX_DATA_DIR = tmpDir;
delete process.env.REFBOX_DB_PATH;
delete process.env.REFBOX_SECRET_KEY;

import { eq } from "drizzle-orm";
import { getDb, getSqlite } from "../src/db/index";
import { users } from "../src/db/schema";
import { toSafeUser } from "../src/lib/auth";
import { generateId, hashPassword } from "../src/lib/crypto";
import { createUserPat, requirePatAuth } from "../src/lib/pat";
import {
  ADMIN_ALL_PERMISSIONS,
  canPublishWithVisibility,
  canViewNsfw,
  canViewPrompt,
  PERMISSION_PRESETS,
  resolveUserPermissions,
} from "../src/lib/permissions";
import {
  getUserQuotaSummary,
  resolveEffectiveUserDailyQuota,
} from "../src/lib/ai/service";
import {
  getPublicSiteSettings,
  updateGuestPermissions,
  updateSiteSettings,
} from "../src/lib/settings";

after(() => {
  try {
    getSqlite().close();
  } catch {
    // ignore
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe("Phase 5.1: Fine-grained RBAC, Quota Semantics & PAT Scope Intersection", () => {
  it("resolves permissions for ADMIN, legacy null users, presets and overrides", () => {
    assert.deepEqual(
      resolveUserPermissions("ADMIN", JSON.stringify(PERMISSION_PRESETS.readonly)),
      ADMIN_ALL_PERMISSIONS
    );
    assert.deepEqual(resolveUserPermissions("USER", null), ADMIN_ALL_PERMISSIONS);
    assert.deepEqual(
      resolveUserPermissions("USER", JSON.stringify(PERMISSION_PRESETS.readonly)),
      PERMISSION_PRESETS.readonly
    );

    const custom = resolveUserPermissions(
      "USER",
      JSON.stringify({ ...PERMISSION_PRESETS.readonly, createPrivate: true, viewNsfw: true })
    );
    assert.equal(custom.createPrivate, true);
    assert.equal(custom.viewNsfw, true);
    assert.equal(custom.publishPublic, false);
  });

  it("enforces visibility publishing, browse boundaries, and NSFW boundaries", () => {
    updateGuestPermissions({ browsePublic: true, viewNsfw: false });
    const site = getPublicSiteSettings();
    assert.equal(canViewNsfw(null, site), false);
    assert.equal(
      canViewPrompt(null, { visibility: "PUBLIC", authorId: "other" }, site),
      true
    );

    updateGuestPermissions({ viewNsfw: true });
    assert.equal(canViewNsfw(null, getPublicSiteSettings()), true);

    const readonlyUser = {
      id: "u-ro",
      username: "ro",
      email: null,
      displayName: "RO",
      role: "USER" as const,
      status: "ACTIVE" as const,
      dailyQuota: 0,
      permissions: { ...PERMISSION_PRESETS.readonly },
      avatarUrl: null,
      createdAt: 0,
      updatedAt: 0,
      lastLoginAt: null,
    };

    assert.equal(canPublishWithVisibility(readonlyUser, "PRIVATE"), false);
    assert.equal(canPublishWithVisibility(readonlyUser, "AUTH_ONLY"), false);
    assert.equal(canPublishWithVisibility(readonlyUser, "PUBLIC"), false);
    assert.equal(canViewNsfw(readonlyUser, site), false);

    const creatorUser = {
      ...readonlyUser,
      id: "u-cr",
      permissions: { ...PERMISSION_PRESETS.creator },
    };
    assert.equal(canPublishWithVisibility(creatorUser, "PRIVATE"), true);
    assert.equal(canPublishWithVisibility(creatorUser, "AUTH_ONLY"), true);
    assert.equal(canPublishWithVisibility(creatorUser, "PUBLIC"), false);
  });

  it("handles 0 (site default), -1 (unlimited), and custom positive daily quotas", async () => {
    assert.equal(resolveEffectiveUserDailyQuota(-1, 20), -1);
    assert.equal(resolveEffectiveUserDailyQuota(0, 20), 20);
    assert.equal(resolveEffectiveUserDailyQuota(0, -1), -1);
    assert.equal(resolveEffectiveUserDailyQuota(55, 20), 55);

    const db = getDb();
    const userId = generateId();
    const now = Date.now();
    db.insert(users)
      .values({
        id: userId,
        username: "quota_tester",
        displayName: "Quota Tester",
        passwordHash: await hashPassword("secret123456"),
        role: "USER",
        status: "ACTIVE",
        dailyQuota: 0,
        permissionsJson: JSON.stringify(PERMISSION_PRESETS.creator),
        createdAt: now,
        updatedAt: now,
      })
      .run();

    updateSiteSettings({ defaultUserDailyAiQuota: 35 });
    const row = db.select().from(users).where(eq(users.id, userId)).get()!;
    const summaryDefault = getUserQuotaSummary(toSafeUser(row));
    assert.equal(summaryDefault.dailyQuota, 35);
    assert.equal(Boolean(summaryDefault.unlimited), false);

    db.update(users).set({ dailyQuota: -1 }).where(eq(users.id, userId)).run();
    const unlimitedRow = db.select().from(users).where(eq(users.id, userId)).get()!;
    const summaryUnlimited = getUserQuotaSummary(toSafeUser(unlimitedRow));
    assert.equal(summaryUnlimited.dailyQuota, -1);
    assert.equal(summaryUnlimited.remainingToday, -1);
    assert.equal(summaryUnlimited.unlimited, true);
  });

  it("enforces intersection between PAT scopes and user permissions", async () => {
    const db = getDb();
    const userId = generateId();
    const now = Date.now();
    db.insert(users)
      .values({
        id: userId,
        username: "pat_rbac_tester",
        displayName: "PAT Tester",
        passwordHash: await hashPassword("secret123456"),
        role: "USER",
        status: "ACTIVE",
        dailyQuota: 0,
        permissionsJson: JSON.stringify(PERMISSION_PRESETS.creator),
        createdAt: now,
        updatedAt: now,
      })
      .run();

    const { rawToken } = createUserPat({
      userId,
      name: "Assist Token",
      scopes: ["prompts:read", "ai:assist", "media:read"],
    });

    const req = () =>
      new Request("http://localhost:3000/api/v1/ai/assist", {
        headers: { Authorization: `Bearer ${rawToken}` },
      });

    const okAssist = await requirePatAuth(req(), "ai:assist");
    assert.ok(!okAssist.error);

    // Revoke aiAssist permission on user -> PAT with ai:assist scope should now be rejected
    db.update(users)
      .set({
        permissionsJson: JSON.stringify({
          ...PERMISSION_PRESETS.creator,
          aiAssist: false,
        }),
      })
      .where(eq(users.id, userId))
      .run();

    const deniedAssist = await requirePatAuth(req(), "ai:assist");
    assert.ok(deniedAssist.error);
    assert.equal(deniedAssist.error.status, 403);

    // prompts:read still works while patManage is true
    const stillOkRead = await requirePatAuth(req(), "prompts:read");
    assert.ok(!stillOkRead.error);

    // Revoke patManage -> all PAT endpoints rejected
    db.update(users)
      .set({
        permissionsJson: JSON.stringify({
          ...PERMISSION_PRESETS.creator,
          patManage: false,
        }),
      })
      .where(eq(users.id, userId))
      .run();

    const deniedPat = await requirePatAuth(req(), "prompts:read");
    assert.ok(deniedPat.error);
    assert.equal(deniedPat.error.status, 403);
  });
});
