import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";

// Set isolated temp data directory before importing DB-backed modules
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "refbox-phase4-test-"));
process.env.REFBOX_DATA_DIR = tmpDir;
delete process.env.REFBOX_DB_PATH;
delete process.env.REFBOX_SECRET_KEY;

import { getDb, getSqlite } from "../src/db/index";
import { users } from "../src/db/schema";
import {
  decryptSecret,
  encryptSecret,
  generateId,
  hashPassword,
  verifyPassword,
} from "../src/lib/crypto";
import { buildOpenApiSpec } from "../src/lib/openapi";
import {
  createUserPat,
  listUserPats,
  requirePatAuth,
  revokeUserPat,
} from "../src/lib/pat";

after(() => {
  try {
    getSqlite().close();
  } catch {
    // ignore
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe("Phase 4: Crypto, PAT & OpenAPI", () => {
  it("encrypts/decrypts secrets and hashes/verifies passwords", async () => {
    const secret = "sk-test-1234567890";
    const encrypted = encryptSecret(secret);
    assert.notEqual(encrypted, secret);
    assert.equal(decryptSecret(encrypted), secret);

    const hash = await hashPassword("MyPass123!");
    assert.equal(await verifyPassword("MyPass123!", hash), true);
    assert.equal(await verifyPassword("WrongPass!", hash), false);
  });

  it("manages PAT lifecycle, scope enforcement, and revocation", async () => {
    const db = getDb();
    const userId = generateId();
    const now = Date.now();
    const passwordHash = await hashPassword("secret123");

    db.insert(users)
      .values({
        id: userId,
        username: "agent_tester",
        email: "agent@example.com",
        displayName: "Agent Tester",
        passwordHash,
        role: "USER",
        status: "ACTIVE",
        dailyQuota: 10,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    const { pat, rawToken } = createUserPat({
      userId,
      name: "Test Agent",
      scopes: ["prompts:read", "ai:generate"],
      expiresInDays: 30,
    });

    assert.ok(rawToken.startsWith("rfb_"));
    assert.equal(pat.tokenPrefix, rawToken.slice(0, 12));
    assert.deepEqual(pat.scopes, ["prompts:read", "ai:generate"]);

    const list = listUserPats(userId);
    assert.equal(list.length, 1);
    assert.equal(list[0].id, pat.id);

    // Matching scope passes
    const okReq = new Request("http://localhost:3000/api/v1/prompts", {
      headers: { Authorization: `Bearer ${rawToken}` },
    });
    const okAuth = await requirePatAuth(okReq, "prompts:read");
    assert.ok(!okAuth.error);
    assert.equal(okAuth.user.id, userId);

    // Missing scope returns 403
    const forbiddenReq = new Request("http://localhost:3000/api/v1/prompts", {
      method: "POST",
      headers: { Authorization: `Bearer ${rawToken}` },
    });
    const forbiddenAuth = await requirePatAuth(forbiddenReq, "prompts:write");
    assert.ok(forbiddenAuth.error);
    assert.equal(forbiddenAuth.error.status, 403);

    // Bad token returns 401
    const badReq = new Request("http://localhost:3000/api/v1/me", {
      headers: { Authorization: "Bearer rfb_invalid_token_value" },
    });
    const badAuth = await requirePatAuth(badReq);
    assert.ok(badAuth.error);
    assert.equal(badAuth.error.status, 401);

    // Revoke and verify 401
    const revoked = revokeUserPat({ id: pat.id, userId, isAdmin: false });
    assert.equal(revoked, true);

    const revokedReq = new Request("http://localhost:3000/api/v1/me", {
      headers: { Authorization: `Bearer ${rawToken}` },
    });
    const revokedAuth = await requirePatAuth(revokedReq);
    assert.ok(revokedAuth.error);
    assert.equal(revokedAuth.error.status, 401);
  });

  it("builds valid OpenAPI 3.1.0 specification with /api/v1/* routes", () => {
    const spec = buildOpenApiSpec("https://refbox.example.com");
    assert.equal(spec.openapi, "3.1.0");
    assert.equal(spec.servers[0]?.url, "https://refbox.example.com");
    assert.equal(spec.components.securitySchemes.bearerAuth.type, "http");
    assert.equal(spec.components.securitySchemes.bearerAuth.scheme, "bearer");

    const expectedPaths = [
      "/api/v1/me",
      "/api/v1/prompts",
      "/api/v1/prompts/{id}",
      "/api/v1/tags",
      "/api/v1/ai/generate",
      "/api/v1/ai/jobs",
      "/api/v1/ai/assist",
      "/api/v1/storage/import",
    ];
    for (const p of expectedPaths) {
      assert.ok(p in spec.paths, `Missing OpenAPI path: ${p}`);
    }
  });
});
