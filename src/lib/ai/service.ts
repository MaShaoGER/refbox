import { resolveCategory } from "@/lib/categories";
import fs from "node:fs";
import path from "node:path";
import sharp, { type Metadata } from "sharp";
import { and, asc, desc, eq, gte, inArray, ne, sql } from "drizzle-orm";
import { getDb, getSqlite } from "@/db";
import {
  aiProviders,
  aiUsage,
  generationBatches,
  generationBatchItems,
  generationJobs,
  mediaAssets,
  prompts,
  promptTags,
  tags,
  users,
} from "@/db/schema";
import { logAudit } from "@/lib/auth";
import { acquireOperationSlot, withOperationLimit } from "@/lib/http";
import {
  decryptSecret,
  encryptSecret,
  generateId,
  sha256Hex,
} from "@/lib/crypto";
import { ensureDataDirs, getThumbsDir, safeResolveUnder } from "@/lib/paths";
import { canViewMedia, canViewPrompt, resolveUserPermissions } from "@/lib/permissions";
import { getPublicSiteSettings } from "@/lib/settings";
import { toMediaAssetDTO } from "@/lib/prompts-service";
import {
  completeBackgroundTask,
  createBackgroundTask,
  failBackgroundTask,
  updateBackgroundTaskProgress,
  updateCurrentRequestContext,
} from "@/lib/runtime-logs";
import {
  createDriverForSource,
  generateWebpThumbnail,
  getDefaultStorageSource,
  MAX_IMAGE_PIXELS,
  readOriginalMediaBytes,
} from "@/lib/storage/service";
import type {
  AiAssistAction,
  AiAssistRequest,
  AiAssistResponse,
  AiAssistStreamEvent,
  AiProviderCapability,
  AiProviderDTO,
  AppliedImageSettings,
  ImageModelOverrides,
  ImageModelProfile,
  ImageGenerationSettings,
  AiProviderScope,
  AiProviderTask,
  AiProviderType,
  AiProvidersResponse,
  AvailableAiProviderOption,
  BatchWorkbenchAssistContext,
  CreateAiProviderRequest,
  ExtractSubjectRequest,
  ExtractSubjectResponse,
  GenerateImageRequest,
  GenerateImageResponse,
  GenerationCandidateDTO,
  GenerationJobDTO,
  GenerationJobsListResponse,
  GenerationMode,
  GenerationParamsFillResponse,
  GenerationReferenceDTO,
  GenerationReferenceInput,
  MediaAssetDTO,
  SafeUser,
  TestAiProviderRequest,
  UpdateAiProviderRequest,
  UserQuotaSummary,
  WorkbenchAssistContext,
} from "@/types/api";
import { DEFAULT_DAILY_AI_QUOTA } from "@/types/api";
import { mentionedWorkbenchRounds, workbenchReferenceKey } from "./workbench-reference";
import { getReferenceRolePreset } from "./reference-presets";
import { extractPartialInsightFromStream } from "./prompt-builder";
import {
  assistWithGemini,
  assistWithGeminiStream,
  generateWithGemini,
  normalizeGeminiRootUrl,
  testGeminiConnection,
} from "./gemini-driver";
import {
  assistWithOpenAi,
  assistWithOpenAiStream,
  generateWithOpenAi,
  isLikelyImageOnlyModel,
  normalizeOpenAiBaseUrl,
  testOpenAiConnection,
} from "./openai-driver";
import { getImageModelPreset, pickImageSize } from "./image-model-profiles";
import { imageModelOverridesSchema } from "./image-model-profile-schema";
import {
  formatAiError,
  GEMINI_CHAT_MODELS,
  GEMINI_IMAGE_MODELS,
  GEMINI_RECOMMENDED_MODELS,
  OPENAI_CHAT_MODELS,
  OPENAI_IMAGE_MODELS,
  OPENAI_RECOMMENDED_MODELS,
  type DecryptedAiProvider,
  type DriverAssistResult,
  type DriverGenerateInput,
  type DriverProviderTestResult,
  type InputReferenceImage,
} from "./types";

export type AiProviderRow = typeof aiProviders.$inferSelect;
export type GenerationJobRow = typeof generationJobs.$inferSelect;

export class AiServiceError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 400, code = "AI_ERROR") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const FORMAT_TO_MIME: Record<string, { mime: string; ext: string }> = {
  png: { mime: "image/png", ext: "png" },
  jpeg: { mime: "image/jpeg", ext: "jpg" },
  webp: { mime: "image/webp", ext: "webp" },
};

export function maskApiKey(raw: string): string {
  const s = raw.trim();
  if (!s) return "";
  if (s.length <= 8) {
    return `${s.slice(0, 2)}****${s.slice(-2)}`;
  }
  return `${s.slice(0, 6)}...${s.slice(-4)}`;
}

export function providerMatchesTask(
  capability: AiProviderCapability,
  task: AiProviderTask
): boolean {
  return capability === "BOTH" || capability === task;
}

function getRecommendedModels(
  providerType: AiProviderType,
  capability: AiProviderCapability = "BOTH"
): string[] {
  if (providerType === "GEMINI") {
    if (capability === "IMAGE") return [...GEMINI_IMAGE_MODELS];
    if (capability === "CHAT") return [...GEMINI_CHAT_MODELS];
    return [...GEMINI_RECOMMENDED_MODELS];
  }
  if (capability === "IMAGE") return [...OPENAI_IMAGE_MODELS];
  if (capability === "CHAT") return [...OPENAI_CHAT_MODELS];
  return [...OPENAI_RECOMMENDED_MODELS];
}

function parseModelsJson(
  raw: string | null | undefined,
  providerType: AiProviderType,
  capability: AiProviderCapability = "BOTH"
): string[] {
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const cleaned = Array.from(
          new Set(
            parsed
              .filter((x): x is string => typeof x === "string")
              .map((s) => s.trim())
              .filter(Boolean)
          )
        );
        if (cleaned.length > 0) return cleaned;
      }
    } catch {
      // ignore malformed json
    }
  }
  return getRecommendedModels(providerType, capability);
}

function normalizeModelsInput(
  models: string[] | undefined,
  providerType: AiProviderType,
  capability: AiProviderCapability = "BOTH"
): string[] {
  const cleaned = Array.from(
    new Set((models ?? []).map((m) => m.trim()).filter(Boolean))
  ).slice(0, 200);
  if (cleaned.length > 0) return cleaned;
  return getRecommendedModels(providerType, capability);
}

function normalizeProviderBaseUrl(
  providerType: AiProviderType,
  baseUrl?: string | null
): string | null {
  const trimmed = baseUrl?.trim() || "";
  if (!trimmed) return null;
  try {
    return providerType === "GEMINI"
      ? normalizeGeminiRootUrl(trimmed)
      : normalizeOpenAiBaseUrl(trimmed);
  } catch (err) {
    throw new AiServiceError(formatAiError(err), 400, "INVALID_PROVIDER_URL");
  }
}

function checkProviderModel(provider: DecryptedAiProvider, modelId: string): void {
  if (
    provider.scope === "GLOBAL" &&
    modelId !== provider.defaultModel &&
    !provider.models.includes(modelId)
  ) {
    throw new AiServiceError("所选模型未在共享 AI 渠道中启用", 400, "MODEL_UNAVAILABLE");
  }
}

function readImageModelOverrides(raw: string | null): ImageModelOverrides {
  if (!raw) return {};
  try {
    const parsed = imageModelOverridesSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

function imageModelProfilesForProvider(row: AiProviderRow, models: string[]) {
  if (row.providerType !== "OPENAI_COMPAT" || row.capability === "CHAT") return undefined;
  const overrides = readImageModelOverrides(row.imageModelOverridesJson);
  const profiles: Array<[string, ImageModelProfile]> = [];
  for (const model of models) {
    const profile = Object.hasOwn(overrides, model)
      ? overrides[model]
      : getImageModelPreset(row.baseUrl, model);
    if (profile) profiles.push([model, profile]);
  }
  return profiles.length > 0 ? Object.fromEntries(profiles) : undefined;
}

function serializeImageModelOverrides(
  overrides: ImageModelOverrides,
  models: string[],
  providerType: AiProviderType,
  capability: AiProviderCapability
): string | null {
  if (providerType !== "OPENAI_COMPAT" || capability === "CHAT") return null;
  const parsed = imageModelOverridesSchema.safeParse(overrides);
  if (!parsed.success) {
    throw new AiServiceError("生图模型参数配置有误", 400, "INVALID_IMAGE_MODEL_PROFILE");
  }
  const entries = Object.entries(parsed.data).filter(([model]) => models.includes(model));
  return entries.length > 0 ? JSON.stringify(Object.fromEntries(entries)) : null;
}

export function decryptAiProvider(row: AiProviderRow): DecryptedAiProvider {
  const capability = row.capability ?? "BOTH";
  const apiKey = decryptSecret(row.apiKeyEncrypted);
  const models = parseModelsJson(row.modelsJson, row.providerType, capability);
  return {
    id: row.id,
    name: row.name,
    providerType: row.providerType,
    baseUrl: row.baseUrl ?? null,
    apiKey,
    models,
    defaultModel: row.defaultModel || models[0] || null,
    imageModelProfiles: imageModelProfilesForProvider(row, models),
    capability,
    scope: row.scope,
    ownerId: row.ownerId ?? null,
  };
}

function getUsageCountMap(): Map<string, number> {
  const db = getDb();
  const rows = db
    .select({
      providerId: generationJobs.providerId,
      count: sql<number>`count(*)`,
    })
    .from(generationJobs)
    .groupBy(generationJobs.providerId)
    .all();
  const map = new Map<string, number>();
  for (const r of rows) {
    if (r.providerId) map.set(r.providerId, Number(r.count ?? 0));
  }
  return map;
}

export function toAiProviderDTO(
  row: AiProviderRow,
  usageCount?: number
): AiProviderDTO {
  let masked = "****";
  let hasApiKey = false;
  try {
    const key = decryptSecret(row.apiKeyEncrypted);
    hasApiKey = key.length > 0;
    masked = maskApiKey(key);
  } catch {
    masked = "****";
  }

  const capability = row.capability ?? "BOTH";
  const models = parseModelsJson(row.modelsJson, row.providerType, capability);
  return {
    id: row.id,
    name: row.name,
    providerType: row.providerType,
    baseUrl: row.baseUrl ?? null,
    apiKeyMasked: masked,
    imageModelOverrides: readImageModelOverrides(row.imageModelOverridesJson),
    hasApiKey,
    models,
    defaultModel: row.defaultModel ?? models[0] ?? null,
    capability,
    scope: row.scope,
    ownerId: row.ownerId ?? null,
    isDefault: row.isDefault,
    isEnabled: row.isEnabled,
    lastTestedAt: row.lastTestedAt ?? null,
    lastTestStatus:
      row.lastTestStatus === "OK" || row.lastTestStatus === "ERROR"
        ? row.lastTestStatus
        : null,
    lastTestMessage: row.lastTestMessage ?? null,
    usageCount,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function getAiProviderRow(id: string): AiProviderRow | null {
  const db = getDb();
  return db.select().from(aiProviders).where(eq(aiProviders.id, id)).get() ?? null;
}

export function listGlobalAiProviders(
  capability?: AiProviderCapability
): AiProviderDTO[] {
  const db = getDb();
  const rows = db
    .select()
    .from(aiProviders)
    .where(eq(aiProviders.scope, "GLOBAL"))
    .orderBy(desc(aiProviders.isDefault), aiProviders.createdAt)
    .all()
    .filter((r) => !capability || (r.capability ?? "BOTH") === capability);
  const usageMap = getUsageCountMap();
  return rows.map((r) => toAiProviderDTO(r, usageMap.get(r.id) ?? 0));
}

export function listPersonalAiProviders(
  userId: string,
  capability?: AiProviderCapability
): AiProviderDTO[] {
  const db = getDb();
  const rows = db
    .select()
    .from(aiProviders)
    .where(and(eq(aiProviders.scope, "USER"), eq(aiProviders.ownerId, userId)))
    .orderBy(desc(aiProviders.isDefault), aiProviders.createdAt)
    .all()
    .filter((r) => !capability || (r.capability ?? "BOTH") === capability);
  const usageMap = getUsageCountMap();
  return rows.map((r) => toAiProviderDTO(r, usageMap.get(r.id) ?? 0));
}

function getUserAiAccessFlags(userId: string): {
  allowShared: boolean;
  allowPersonal: boolean;
} {
  const row = getDb()
    .select({ role: users.role, permissionsJson: users.permissionsJson })
    .from(users)
    .where(eq(users.id, userId))
    .get();
  if (!row) {
    return { allowShared: false, allowPersonal: false };
  }
  const perms = resolveUserPermissions(row.role, row.permissionsJson);
  return {
    allowShared: perms.aiSharedProvider,
    allowPersonal: perms.aiPersonalProvider,
  };
}

export function resolveEffectiveUserDailyQuota(
  rawQuota: number,
  siteDefault: number
): number {
  if (rawQuota < 0) return -1;
  if (rawQuota > 0) return rawQuota;
  return siteDefault < 0 ? -1 : siteDefault > 0 ? siteDefault : DEFAULT_DAILY_AI_QUOTA;
}

export function listAvailableProvidersForUser(
  userId: string,
  task?: AiProviderTask,
  access?: { allowShared: boolean; allowPersonal: boolean }
): AvailableAiProviderOption[] {
  const db = getDb();
  const flags = access ?? getUserAiAccessFlags(userId);
  const personal = flags.allowPersonal
    ? db
        .select()
        .from(aiProviders)
        .where(
          and(
            eq(aiProviders.scope, "USER"),
            eq(aiProviders.ownerId, userId),
            eq(aiProviders.isEnabled, true)
          )
        )
        .orderBy(desc(aiProviders.isDefault), aiProviders.createdAt)
        .all()
    : [];

  const globals = flags.allowShared
    ? db
        .select()
        .from(aiProviders)
        .where(and(eq(aiProviders.scope, "GLOBAL"), eq(aiProviders.isEnabled, true)))
        .orderBy(desc(aiProviders.isDefault), aiProviders.createdAt)
        .all()
    : [];

  const combined = [...personal, ...globals].filter((row) =>
    task ? providerMatchesTask(row.capability ?? "BOTH", task) : true
  );
  return combined.map((row) => {
    const capability = row.capability ?? "BOTH";
    const models = parseModelsJson(row.modelsJson, row.providerType, capability);
    return {
      id: row.id,
      name: row.name,
      providerType: row.providerType,
      capability,
      scope: row.scope,
      models,
      defaultModel: row.defaultModel ?? models[0] ?? null,
      isDefault: row.isDefault,
      imageModelProfiles: imageModelProfilesForProvider(row, models),
    };
  });
}

function getUsageToday(now: number, userId?: string): number {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  return getDb()
    .select({ used: sql<number>`count(*)` })
    .from(aiUsage)
    .where(and(
      gte(aiUsage.createdAt, today.getTime()),
      userId ? eq(aiUsage.userId, userId) : undefined
    ))
    .get()?.used ?? 0;
}

export function getUserQuotaSummary(user: SafeUser): UserQuotaSummary {
  const site = getPublicSiteSettings();
  const dailyQuota = resolveEffectiveUserDailyQuota(
    user.dailyQuota,
    site.defaultUserDailyAiQuota
  );
  const usedToday = getUsageToday(Date.now(), user.id);
  if (dailyQuota < 0) {
    return {
      dailyQuota: -1,
      usedToday,
      remainingToday: -1,
      unlimited: true,
    };
  }
  return {
    dailyQuota,
    usedToday,
    remainingToday: Math.max(0, dailyQuota - usedToday),
  };
}

// Call inside an immediate write transaction so parallel requests share the same quota.
function reserveAiUsage(userId: string, id: string, now: number): void {
  const db = getDb();
  const current = db
    .select({ status: users.status, dailyQuota: users.dailyQuota })
    .from(users)
    .where(eq(users.id, userId))
    .get();
  if (current?.status !== "ACTIVE") {
    throw new AiServiceError("账号已停用", 403, "ACCOUNT_DISABLED");
  }
  const site = getPublicSiteSettings();
  const limit = resolveEffectiveUserDailyQuota(
    current.dailyQuota,
    site.defaultUserDailyAiQuota
  );
  if (limit > 0 && getUsageToday(now, userId) >= limit) {
    throw new AiServiceError(`今日共享 AI 配额（${limit} 次）已用完`, 429, "QUOTA_EXCEEDED");
  }
  const siteLimit = site.siteDailyAiQuota;
  if (siteLimit > 0 && getUsageToday(now) >= siteLimit) {
    throw new AiServiceError("今日站点共享 AI 配额已用完", 429, "SITE_AI_QUOTA_EXCEEDED");
  }
  db.insert(aiUsage).values({ id, userId, createdAt: now }).run();
}

export function getUserProvidersPayload(
  user: SafeUser,
  task?: AiProviderTask
): AiProvidersResponse {
  const access = {
    allowShared: user.role === "ADMIN" || Boolean(user.permissions?.aiSharedProvider),
    allowPersonal: user.role === "ADMIN" || Boolean(user.permissions?.aiPersonalProvider),
  };
  return {
    available: listAvailableProvidersForUser(user.id, task, access),
    personal: access.allowPersonal ? listPersonalAiProviders(user.id) : [],
    quota: getUserQuotaSummary(user),
  };
}

export function createAiProvider(params: {
  scope: AiProviderScope;
  ownerId: string | null;
  input: CreateAiProviderRequest;
}): AiProviderDTO {
  const name = params.input.name.trim();
  if (!name || name.length > 80) {
    throw new AiServiceError("渠道名称长度需在 1–80 个字符之间", 400, "INVALID_NAME");
  }
  const apiKey = params.input.apiKey.trim();
  if (!apiKey) {
    throw new AiServiceError("API Key 不能为空", 400, "API_KEY_REQUIRED");
  }

  const capability: AiProviderCapability = params.input.capability ?? "IMAGE";
  const baseUrl = normalizeProviderBaseUrl(
    params.input.providerType,
    params.input.baseUrl
  );
  const models = normalizeModelsInput(
    params.input.models,
    params.input.providerType,
    capability
  );
  const defaultModel =
    params.input.defaultModel?.trim() && models.includes(params.input.defaultModel.trim())
      ? params.input.defaultModel.trim()
      : models[0] ?? null;

  const imageModelOverridesJson = serializeImageModelOverrides(
    params.input.imageModelOverrides ?? {}, models, params.input.providerType, capability
  );
  const isEnabled = params.input.isDefault ? true : params.input.isEnabled !== false;
  const isDefault = Boolean(params.input.isDefault);
  const id = generateId();
  const now = Date.now();
  const encrypted = encryptSecret(apiKey);

  const sqlite = getSqlite();
  const tx = sqlite.transaction(() => {
    const db = getDb();
    const scopeWhere =
      params.scope === "GLOBAL"
        ? and(
            eq(aiProviders.scope, "GLOBAL"),
            eq(aiProviders.capability, capability)
          )
        : and(
            eq(aiProviders.scope, "USER"),
            eq(aiProviders.ownerId, params.ownerId!),
            eq(aiProviders.capability, capability)
          );

    // If this is the first provider in this scope & capability, auto-mark default
    const existingCountRow = db
      .select({ count: sql<number>`count(*)` })
      .from(aiProviders)
      .where(scopeWhere)
      .get();
    const shouldBeDefault =
      isDefault || Number(existingCountRow?.count ?? 0) === 0;

    if (shouldBeDefault) {
      db.update(aiProviders)
        .set({ isDefault: false, updatedAt: now })
        .where(scopeWhere)
        .run();
    }

    db.insert(aiProviders)
      .values({
        id,
        name,
        providerType: params.input.providerType,
        baseUrl,
        apiKeyEncrypted: encrypted,
        modelsJson: JSON.stringify(models),
        imageModelOverridesJson,
        defaultModel,
        capability,
        scope: params.scope,
        ownerId: params.scope === "USER" ? params.ownerId : null,
        isDefault: shouldBeDefault,
        isEnabled: shouldBeDefault ? true : isEnabled,
        createdAt: now,
        updatedAt: now,
      })
      .run();
  });
  tx();

  const created = getAiProviderRow(id);
  if (!created) throw new AiServiceError("创建 AI 渠道失败", 500, "CREATE_FAILED");
  return toAiProviderDTO(created, 0);
}

export function updateAiProvider(params: {
  id: string;
  scope: AiProviderScope;
  ownerId: string | null;
  input: UpdateAiProviderRequest;
}): AiProviderDTO {
  const existing = getAiProviderRow(params.id);
  if (!existing || existing.scope !== params.scope) {
    throw new AiServiceError("AI 渠道不存在", 404, "NOT_FOUND");
  }
  if (params.scope === "USER" && existing.ownerId !== params.ownerId) {
    throw new AiServiceError("无权修改此渠道", 403, "FORBIDDEN");
  }

  const now = Date.now();
  const nextName =
    params.input.name !== undefined ? params.input.name.trim() : existing.name;
  if (!nextName || nextName.length > 80) {
    throw new AiServiceError("渠道名称长度需在 1–80 个字符之间", 400, "INVALID_NAME");
  }

  const nextCapability: AiProviderCapability =
    params.input.capability ?? existing.capability ?? "BOTH";

  const nextBaseUrl =
    params.input.baseUrl !== undefined
      ? normalizeProviderBaseUrl(existing.providerType, params.input.baseUrl)
      : existing.baseUrl;

  const nextApiKeyEncrypted =
    params.input.apiKey !== undefined && params.input.apiKey.trim() !== ""
      ? encryptSecret(params.input.apiKey.trim())
      : existing.apiKeyEncrypted;

  const nextModels =
    params.input.models !== undefined
      ? normalizeModelsInput(
          params.input.models,
          existing.providerType,
          nextCapability
        )
      : parseModelsJson(
          existing.modelsJson,
          existing.providerType,
          nextCapability
        );

  const nextImageModelOverridesJson = params.input.imageModelOverrides !== undefined
    || params.input.models !== undefined || nextCapability !== existing.capability
    ? serializeImageModelOverrides(
      params.input.imageModelOverrides ?? readImageModelOverrides(existing.imageModelOverridesJson),
      nextModels, existing.providerType, nextCapability
    )
    : existing.imageModelOverridesJson;

  let nextDefaultModel = existing.defaultModel;
  if (params.input.defaultModel !== undefined) {
    const trimmed = params.input.defaultModel?.trim() || "";
    nextDefaultModel = trimmed || nextModels[0] || null;
  } else if (nextDefaultModel && !nextModels.includes(nextDefaultModel)) {
    nextDefaultModel = nextModels[0] || null;
  }

  const nextIsDefault =
    params.input.isDefault !== undefined ? params.input.isDefault : existing.isDefault;
  const nextIsEnabled =
    params.input.isEnabled !== undefined ? params.input.isEnabled : existing.isEnabled;

  if (nextIsDefault && !nextIsEnabled) {
    throw new AiServiceError("不能停用当前默认渠道，请先切换默认渠道", 400, "CANNOT_DISABLE_DEFAULT");
  }

  const sqlite = getSqlite();
  const tx = sqlite.transaction(() => {
    const db = getDb();
    if (
      nextIsDefault &&
      (!existing.isDefault || nextCapability !== existing.capability)
    ) {
      const scopeWhere =
        params.scope === "GLOBAL"
          ? and(
              eq(aiProviders.scope, "GLOBAL"),
              eq(aiProviders.capability, nextCapability),
              ne(aiProviders.id, params.id)
            )
          : and(
              eq(aiProviders.scope, "USER"),
              eq(aiProviders.ownerId, params.ownerId!),
              eq(aiProviders.capability, nextCapability),
              ne(aiProviders.id, params.id)
            );
      db.update(aiProviders)
        .set({ isDefault: false, updatedAt: now })
        .where(scopeWhere)
        .run();
    }

    db.update(aiProviders)
      .set({
        name: nextName,
        baseUrl: nextBaseUrl,
        apiKeyEncrypted: nextApiKeyEncrypted,
        modelsJson: JSON.stringify(nextModels),
        imageModelOverridesJson: nextImageModelOverridesJson,
        defaultModel: nextDefaultModel,
        capability: nextCapability,
        isDefault: nextIsDefault,
        isEnabled: nextIsDefault ? true : nextIsEnabled,
        updatedAt: now,
      })
      .where(eq(aiProviders.id, params.id))
      .run();
  });
  tx();

  const updated = getAiProviderRow(params.id);
  if (!updated) throw new AiServiceError("更新 AI 渠道失败", 404, "NOT_FOUND");
  return toAiProviderDTO(updated);
}

export function deleteAiProvider(params: {
  id: string;
  scope: AiProviderScope;
  ownerId: string | null;
}): { deletedName: string } {
  const existing = getAiProviderRow(params.id);
  if (!existing || existing.scope !== params.scope) {
    throw new AiServiceError("AI 渠道不存在", 404, "NOT_FOUND");
  }
  if (params.scope === "USER" && existing.ownerId !== params.ownerId) {
    throw new AiServiceError("无权删除此渠道", 403, "FORBIDDEN");
  }

  const db = getDb();
  db.delete(aiProviders).where(eq(aiProviders.id, params.id)).run();
  return { deletedName: existing.name };
}

export async function testSavedAiProvider(params: {
  id: string;
  scope: AiProviderScope;
  ownerId: string | null;
}): Promise<{ result: DriverProviderTestResult; provider: AiProviderDTO }> {
  const row = getAiProviderRow(params.id);
  if (!row || row.scope !== params.scope) {
    throw new AiServiceError("AI 渠道不存在", 404, "NOT_FOUND");
  }
  if (params.scope === "USER" && row.ownerId !== params.ownerId) {
    throw new AiServiceError("无权测试此渠道", 403, "FORBIDDEN");
  }

  const decrypted = decryptAiProvider(row);
  const result = await withOperationLimit("ai", () =>
    row.providerType === "GEMINI"
      ? testGeminiConnection({
          baseUrl: decrypted.baseUrl,
          apiKey: decrypted.apiKey,
        })
      : testOpenAiConnection({
          baseUrl: decrypted.baseUrl,
          apiKey: decrypted.apiKey,
          model: decrypted.defaultModel,
        })
  );

  const now = Date.now();
  const db = getDb();
  db.update(aiProviders)
    .set({
      lastTestedAt: now,
      lastTestStatus: result.ok ? "OK" : "ERROR",
      lastTestMessage: result.message.slice(0, 500),
      updatedAt: now,
    })
    .where(eq(aiProviders.id, row.id))
    .run();

  const updated = getAiProviderRow(row.id);
  if (!updated) throw new AiServiceError("AI 渠道不存在", 404, "NOT_FOUND");
  return { result, provider: toAiProviderDTO(updated) };
}

export async function testAdHocAiProvider(params: {
  scope: AiProviderScope;
  ownerId: string | null;
  input: TestAiProviderRequest;
}): Promise<DriverProviderTestResult> {
  let apiKey = params.input.apiKey?.trim() || "";
  if (!apiKey && params.input.providerId) {
    const row = getAiProviderRow(params.input.providerId);
    if (
      row &&
      row.scope === params.scope &&
      (params.scope === "GLOBAL" || row.ownerId === params.ownerId)
    ) {
      apiKey = decryptSecret(row.apiKeyEncrypted);
    }
  }
  if (!apiKey) {
    return { ok: false, message: "请填写 API Key 后再测试连通性", latencyMs: 0 };
  }

  return withOperationLimit("ai", () =>
    params.input.providerType === "GEMINI"
      ? testGeminiConnection({ baseUrl: params.input.baseUrl, apiKey })
      : testOpenAiConnection({
          baseUrl: params.input.baseUrl,
          apiKey,
          model: params.input.model,
        })
  );
}

// --- Provider Resolution & Media Persistence ---

function pickBestProviderForTask(
  rows: AiProviderRow[],
  task: AiProviderTask
): DecryptedAiProvider | null {
  const matching = rows.filter((row) =>
    providerMatchesTask(row.capability ?? "BOTH", task)
  );
  if (matching.length === 0) return null;

  const rank = (row: AiProviderRow): number => {
    const cap = row.capability ?? "BOTH";
    if (cap === task && row.isDefault) return 0;
    if (cap === task) return 1;
    if (cap === "BOTH" && row.isDefault) return 2;
    return 3;
  };

  const sorted = [...matching].sort((a, b) => {
    const diff = rank(a) - rank(b);
    return diff !== 0 ? diff : a.createdAt - b.createdAt;
  });

  if (task === "CHAT") {
    for (const row of sorted) {
      const candidate = decryptAiProvider(row);
      if (candidate.capability === "CHAT" || providerSupportsAssist(candidate)) {
        return candidate;
      }
    }
  }

  return decryptAiProvider(sorted[0]);
}

export function resolveProviderForUser(
  userId: string,
  task: AiProviderTask,
  requestedProviderId?: string
): DecryptedAiProvider {
  const db = getDb();
  const access = getUserAiAccessFlags(userId);

  if (requestedProviderId) {
    const row = getAiProviderRow(requestedProviderId);
    if (!row || !row.isEnabled) {
      throw new AiServiceError("所选 AI 渠道不存在或已停用", 400, "PROVIDER_UNAVAILABLE");
    }
    if (row.scope === "USER" && row.ownerId !== userId) {
      throw new AiServiceError("无权使用该个人 AI 渠道", 403, "FORBIDDEN");
    }
    if (row.scope === "USER" && !access.allowPersonal) {
      throw new AiServiceError("当前账号无权使用个人 AI 渠道", 403, "PERMISSION_DENIED");
    }
    if (row.scope === "GLOBAL" && !access.allowShared) {
      throw new AiServiceError("当前账号无权使用站点共享 AI 渠道", 403, "PERMISSION_DENIED");
    }
    const capability = row.capability ?? "BOTH";
    if (!providerMatchesTask(capability, task)) {
      throw new AiServiceError(
        task === "IMAGE"
          ? `所选渠道「${row.name}」仅用于对话/润色，不支持生图任务`
          : `所选渠道「${row.name}」仅用于生图，不支持对话/润色任务`,
        400,
        "PROVIDER_CAPABILITY_MISMATCH"
      );
    }
    return decryptAiProvider(row);
  }

  // Prefer user's personal providers (dedicated default > dedicated > BOTH default > BOTH), then global
  if (access.allowPersonal) {
    const personalRows = db
      .select()
      .from(aiProviders)
      .where(
        and(
          eq(aiProviders.scope, "USER"),
          eq(aiProviders.ownerId, userId),
          eq(aiProviders.isEnabled, true)
        )
      )
      .orderBy(desc(aiProviders.isDefault), aiProviders.createdAt)
      .all();

    const personalMatch = pickBestProviderForTask(personalRows, task);
    if (personalMatch) {
      return personalMatch;
    }
  }

  if (access.allowShared) {
    const globalRows = db
      .select()
      .from(aiProviders)
      .where(and(eq(aiProviders.scope, "GLOBAL"), eq(aiProviders.isEnabled, true)))
      .orderBy(desc(aiProviders.isDefault), aiProviders.createdAt)
      .all();

    const globalMatch = pickBestProviderForTask(globalRows, task);
    if (globalMatch) {
      return globalMatch;
    }
  }

  throw new AiServiceError(
    task === "IMAGE"
      ? "尚未配置可用的 AI 生图渠道。请管理员在「管理后台 -> AI 渠道」配置生图渠道，或在「个人资料」中添加个人渠道。"
      : "尚未配置可用的对话/润色 AI 渠道。请管理员在「管理后台 -> AI 渠道」配置对话/润色渠道，或在「个人资料」中添加个人对话渠道。",
    400,
    "NO_AI_PROVIDER"
  );
}

async function saveGeneratedMediaAsset(params: {
  rawBuffer: Buffer;
  ownerId: string;
}): Promise<typeof mediaAssets.$inferSelect> {
  let meta: Metadata;
  try {
    meta = await sharp(params.rawBuffer, { limitInputPixels: MAX_IMAGE_PIXELS }).metadata();
    if ((meta.width ?? 0) * (meta.height ?? 0) > MAX_IMAGE_PIXELS) {
      throw new Error("图片超过像素限制");
    }
  } catch {
    throw new AiServiceError("上游返回的图片数据无法解析", 502, "INVALID_AI_IMAGE");
  }

  let finalBuffer = params.rawBuffer;
  let detected = meta.format ? FORMAT_TO_MIME[meta.format] : null;
  if (!detected) {
    finalBuffer = await sharp(params.rawBuffer, { limitInputPixels: MAX_IMAGE_PIXELS }).png().toBuffer();
    meta = await sharp(finalBuffer).metadata();
    detected = { mime: "image/png", ext: "png" };
  }

  const targetSource = getDefaultStorageSource();
  ensureDataDirs();
  const now = new Date();
  const yearMonth = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  const id = generateId();
  const origRelPath = `generated/${yearMonth}/${id}.${detected.ext}`;
  const sourceSlug = targetSource.id.replace(/[^a-zA-Z0-9_-]/g, "_");
  const thumbRelPath = `${sourceSlug}/generated/${yearMonth}/${id}-thumb.webp`;

  const driver = await createDriverForSource(targetSource);
  await driver.putObject(origRelPath, finalBuffer, detected.mime);

  let savedThumbPath: string | null = null;
  try {
    const thumbAbsPath = safeResolveUnder(getThumbsDir(), thumbRelPath);
    if (thumbAbsPath) {
      const thumbBytes = await generateWebpThumbnail(finalBuffer);
      fs.mkdirSync(path.dirname(thumbAbsPath), { recursive: true });
      fs.writeFileSync(thumbAbsPath, thumbBytes);
      savedThumbPath = thumbRelPath;
    }
  } catch {
    // Non-fatal: /api/media/[id]?variant=thumb rebuilds on demand
  }

  const db = getDb();
  const row = {
    id,
    storageSourceId: targetSource.id,
    remotePath: origRelPath,
    thumbPath: savedThumbPath,
    mimeType: detected.mime,
    sizeBytes: finalBuffer.length,
    width: meta.width ?? null,
    height: meta.height ?? null,
    sha256: sha256Hex(finalBuffer),
    visibility: "PRIVATE" as const,
    ownerId: params.ownerId,
    createdAt: Date.now(),
  };

  db.insert(mediaAssets).values(row).run();
  return row;
}

async function loadReferenceMediaForAi(
  user: SafeUser,
  mediaId: string,
  slot: string,
  roleLabel: string
): Promise<InputReferenceImage> {
  const db = getDb();
  const asset = db
    .select()
    .from(mediaAssets)
    .where(eq(mediaAssets.id, mediaId))
    .get();
  if (!asset) {
    throw new AiServiceError(
      `参考图资源不存在 (${roleLabel || slot})`,
      400,
      "MEDIA_NOT_FOUND"
    );
  }
  if (!canViewMedia(user, asset)) {
    throw new AiServiceError(
      `无权使用该参考图 (${roleLabel || slot})`,
      403,
      "FORBIDDEN"
    );
  }

  const { bytes, contentType } = await readOriginalMediaBytes(asset);
  // Downscale huge images before base64 upload so upstream latency stays low
  try {
    const image = sharp(bytes, { limitInputPixels: MAX_IMAGE_PIXELS });
    const meta = await image.metadata();
    const maxDim = Math.max(meta.width ?? 0, meta.height ?? 0);
    if (
      maxDim > 2048 ||
      bytes.length > 2 * 1024 * 1024 ||
      (meta.format !== "png" && meta.format !== "jpeg" && meta.format !== "webp")
    ) {
      const resized = await image
        .rotate()
        .resize({ width: 2048, height: 2048, fit: "inside", withoutEnlargement: true })
        .jpeg({ quality: 92 })
        .toBuffer();
      return { slot, roleLabel, buffer: resized, mimeType: "image/jpeg" };
    }
  } catch {
    throw new AiServiceError("参考图无法处理或超过大小限制", 400, "INVALID_REFERENCE_IMAGE");
  }

  return {
    slot,
    roleLabel,
    buffer: bytes,
    mimeType: contentType.startsWith("image/") ? contentType : "image/png",
  };
}

// --- Generation Jobs ---

interface StoredRefMeta {
  mediaId: string;
  roleKey: string;
  roleLabel: string;
  label?: string;
  promptId?: string | null;
}

function extractStoredReferences(row: GenerationJobRow): StoredRefMeta[] {
  if (row.paramsJson) {
    try {
      const parsed = JSON.parse(row.paramsJson) as {
        references?: Array<{
          mediaId?: unknown;
          roleKey?: unknown;
          roleLabel?: unknown;
          label?: unknown;
          promptId?: unknown;
        }>;
      };
      if (Array.isArray(parsed.references) && parsed.references.length > 0) {
        const list: StoredRefMeta[] = [];
        for (const item of parsed.references) {
          if (typeof item?.mediaId === "string" && item.mediaId.trim()) {
            const roleKey =
              typeof item.roleKey === "string" && item.roleKey.trim()
                ? item.roleKey.trim()
                : "custom";
            const preset = getReferenceRolePreset(roleKey);
            list.push({
              mediaId: item.mediaId.trim(),
              roleKey,
              roleLabel:
                typeof item.roleLabel === "string" && item.roleLabel.trim()
                  ? item.roleLabel.trim()
                  : (preset?.label ?? "参考"),
              label:
                typeof item.label === "string" ? item.label : undefined,
              promptId:
                typeof item.promptId === "string" ? item.promptId : null,
            });
          }
        }
        if (list.length > 0) return list;
      }
    } catch {
      // ignore malformed paramsJson
    }
  }

  // Fallback for legacy jobs created before dynamic references
  const legacy: StoredRefMeta[] = [];
  if (row.sourceMediaId) {
    legacy.push({ mediaId: row.sourceMediaId, roleKey: "source", roleLabel: "基准原图" });
  }
  if (row.subjectMediaId) {
    legacy.push({ mediaId: row.subjectMediaId, roleKey: "subject", roleLabel: "人物" });
  }
  if (row.poseMediaId) {
    legacy.push({ mediaId: row.poseMediaId, roleKey: "pose", roleLabel: "姿势" });
  }
  if (row.outfitMediaId) {
    legacy.push({ mediaId: row.outfitMediaId, roleKey: "outfit", roleLabel: "服装" });
  }
  return legacy;
}

interface StoredCandidateMeta {
  index: number;
  status: "SUCCEEDED" | "FAILED";
  mediaId: string | null;
  width: number | null;
  height: number | null;
  mimeType: string | null;
  revisedPrompt?: string | null;
  errorMessage?: string | null;
}

function parseCandidatesJson(raw: string | null | undefined): StoredCandidateMeta[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is StoredCandidateMeta => Boolean(item && typeof item === "object"))
      .map((item, idx) => ({
        index: typeof item.index === "number" ? item.index : idx,
        status: item.status === "FAILED" ? "FAILED" : "SUCCEEDED",
        mediaId: typeof item.mediaId === "string" ? item.mediaId : null,
        width: typeof item.width === "number" ? item.width : null,
        height: typeof item.height === "number" ? item.height : null,
        mimeType: typeof item.mimeType === "string" ? item.mimeType : null,
        revisedPrompt: typeof item.revisedPrompt === "string" ? item.revisedPrompt : null,
        errorMessage: typeof item.errorMessage === "string" ? item.errorMessage : null,
      }));
  } catch {
    return [];
  }
}

export function hydrateGenerationJobs(rows: GenerationJobRow[]): GenerationJobDTO[] {
  if (rows.length === 0) return [];
  const db = getDb();

  const mediaIdSet = new Set<string>();
  const providerIdSet = new Set<string>();
  const refsByJobId = new Map<string, StoredRefMeta[]>();
  const rawCandidatesByJobId = new Map<string, StoredCandidateMeta[]>();

  for (const r of rows) {
    if (r.providerId) providerIdSet.add(r.providerId);
    if (r.subjectMediaId) mediaIdSet.add(r.subjectMediaId);
    if (r.poseMediaId) mediaIdSet.add(r.poseMediaId);
    if (r.outfitMediaId) mediaIdSet.add(r.outfitMediaId);
    if (r.sourceMediaId) mediaIdSet.add(r.sourceMediaId);
    if (r.parentMediaId) mediaIdSet.add(r.parentMediaId);
    if (r.outputMediaId) mediaIdSet.add(r.outputMediaId);

    const refs = extractStoredReferences(r);
    refsByJobId.set(r.id, refs);
    for (const ref of refs) mediaIdSet.add(ref.mediaId);

    const storedCandidates = parseCandidatesJson(r.candidatesJson);
    rawCandidatesByJobId.set(r.id, storedCandidates);
    for (const c of storedCandidates) {
      if (c.mediaId) mediaIdSet.add(c.mediaId);
    }
  }

  const mediaMap = new Map<string, MediaAssetDTO>();
  const mediaIds = Array.from(mediaIdSet);
  if (mediaIds.length > 0) {
    const assetRows = db
      .select()
      .from(mediaAssets)
      .where(inArray(mediaAssets.id, mediaIds))
      .all();
    for (const a of assetRows) {
      mediaMap.set(a.id, toMediaAssetDTO(a));
    }
  }

  const providerMap = new Map<
    string,
    { name: string; scope: AiProviderScope }
  >();
  const providerIds = Array.from(providerIdSet);
  if (providerIds.length > 0) {
    const pRows = db
      .select({
        id: aiProviders.id,
        name: aiProviders.name,
        scope: aiProviders.scope,
      })
      .from(aiProviders)
      .where(inArray(aiProviders.id, providerIds))
      .all();
    for (const p of pRows) {
      providerMap.set(p.id, { name: p.name, scope: p.scope });
    }
  }

  return rows.map((r) => {
    let providerName: string | null = r.providerId
      ? (providerMap.get(r.providerId)?.name ?? null)
      : null;
    let providerScope: AiProviderScope | null = r.providerId
      ? (providerMap.get(r.providerId)?.scope ?? null)
      : null;
    let imageSettings: AppliedImageSettings | undefined;
    let requestedN = 1;
    let selectedCandidateIndex = 0;

    if (r.paramsJson) {
      try {
        const parsed = JSON.parse(r.paramsJson) as {
          providerName?: string;
          providerScope?: AiProviderScope;
          imageSettings?: AppliedImageSettings;
          requestedN?: number;
          selectedCandidateIndex?: number;
        };
        imageSettings = parsed.imageSettings;
        if (typeof parsed.requestedN === "number" && parsed.requestedN >= 1) {
          requestedN = parsed.requestedN;
        }
        if (typeof parsed.selectedCandidateIndex === "number" && parsed.selectedCandidateIndex >= 0) {
          selectedCandidateIndex = parsed.selectedCandidateIndex;
        }
        if (!providerName && parsed.providerName) providerName = parsed.providerName;
        if (!providerScope && parsed.providerScope) providerScope = parsed.providerScope;
      } catch {
        // ignore
      }
    }

    const hydratedRefs: GenerationReferenceDTO[] = (refsByJobId.get(r.id) ?? [])
      .map((ref) => {
        const media = mediaMap.get(ref.mediaId);
        if (!media) return null;
        return {
          mediaId: ref.mediaId,
          roleKey: ref.roleKey,
          roleLabel: ref.roleLabel,
          ...(ref.label ? { label: ref.label } : {}),
          media,
        };
      })
      .filter((x): x is GenerationReferenceDTO => x !== null);

    const storedCandidates = rawCandidatesByJobId.get(r.id) ?? [];
    const outputMedia = r.outputMediaId ? (mediaMap.get(r.outputMediaId) ?? null) : null;

    let candidates: GenerationCandidateDTO[] = storedCandidates.map((c) => {
      const media = c.mediaId ? (mediaMap.get(c.mediaId) ?? null) : null;
      return {
        index: c.index,
        status: c.status,
        mediaId: c.mediaId,
        media,
        width: c.width ?? media?.width ?? null,
        height: c.height ?? media?.height ?? null,
        mimeType: c.mimeType ?? media?.mimeType ?? null,
        revisedPrompt: c.revisedPrompt ?? null,
        errorMessage: c.errorMessage ?? null,
      };
    });

    if (candidates.length === 0 && r.outputMediaId && outputMedia) {
      candidates = [
        {
          index: 0,
          status: "SUCCEEDED",
          mediaId: r.outputMediaId,
          media: outputMedia,
          width: outputMedia.width ?? null,
          height: outputMedia.height ?? null,
          mimeType: outputMedia.mimeType ?? null,
          revisedPrompt: null,
          errorMessage: null,
        },
      ];
    }

    if (r.outputMediaId && candidates.length > 0) {
      const matchedIdx = candidates.findIndex((c) => c.mediaId === r.outputMediaId);
      if (matchedIdx >= 0) selectedCandidateIndex = candidates[matchedIdx].index;
    }

    const returnedCount = candidates.filter((c) => c.status === "SUCCEEDED").length;

    return {
      id: r.id,
      userId: r.userId,
      groupId: r.groupId ?? r.id,
      parentJobId: r.parentJobId ?? null,
      parentMediaId: r.parentMediaId ?? null,
      providerId: r.providerId ?? null,
      providerName,
      providerScope,
      modelId: r.modelId,
      mode: r.mode,
      prompt: r.prompt,
      negativePrompt: r.negativePrompt,
      aspectRatio: r.aspectRatio ?? null,
      imageSettings,
      requestedN,
      returnedCount,
      selectedCandidateIndex,
      candidates,
      references: hydratedRefs,
      subjectMediaId: r.subjectMediaId ?? null,
      subjectMedia: r.subjectMediaId ? (mediaMap.get(r.subjectMediaId) ?? null) : null,
      poseMediaId: r.poseMediaId ?? null,
      poseMedia: r.poseMediaId ? (mediaMap.get(r.poseMediaId) ?? null) : null,
      outfitMediaId: r.outfitMediaId ?? null,
      outfitMedia: r.outfitMediaId ? (mediaMap.get(r.outfitMediaId) ?? null) : null,
      sourceMediaId: r.sourceMediaId ?? null,
      sourceMedia: r.sourceMediaId ? (mediaMap.get(r.sourceMediaId) ?? null) : null,
      outputMediaId: r.outputMediaId ?? null,
      outputMedia,
      status: r.status,
      errorMessage: r.errorMessage ?? null,
      durationMs: r.durationMs ?? null,
      createdAt: r.createdAt,
      completedAt: r.completedAt ?? null,
    };
  });
}

function resolveImageGenerationOptions(
  provider: DecryptedAiProvider,
  modelId: string,
  referenceCount: number,
  aspectRatio?: string | null,
  options?: ImageGenerationSettings,
  requestedN?: number,
  extraParams?: Record<string, string | number | boolean>
): (NonNullable<DriverGenerateInput["configuredImage"]> & { aspectRatio: string }) | undefined {
  const profiles = provider.imageModelProfiles;
  const profile = profiles && Object.hasOwn(profiles, modelId) ? profiles[modelId] : undefined;
  const { resolution, quality } = options ?? {};
  if (!profile) {
    if (resolution || quality) {
      throw new AiServiceError("此模型未配置分辨率或质量选项", 400, "IMAGE_SETTINGS_UNAVAILABLE");
    }
    return undefined;
  }
  if (referenceCount > profile.maxReferences) {
    const message = profile.maxReferences === 0
      ? "此模型不支持参考图"
      : `此模型最多支持 ${profile.maxReferences} 张参考图`;
    throw new AiServiceError(message, 400, "MODEL_REFERENCE_LIMIT");
  }
  const selected = pickImageSize(profile, aspectRatio, resolution);
  if ((aspectRatio && selected.aspectRatio !== aspectRatio) || (resolution && selected.resolution !== resolution)) {
    throw new AiServiceError("此模型不支持所选分辨率和比例组合", 400, "INVALID_IMAGE_SIZE_OPTION");
  }
  if (quality && !profile.qualities.includes(quality)) {
    throw new AiServiceError("此模型不支持所选质量", 400, "INVALID_IMAGE_QUALITY");
  }
  const maxN = profile.maxN ?? 1;
  const effectiveN = Math.min(maxN, Math.max(1, requestedN ?? options?.n ?? profile.defaultN ?? 1));
  const mergedExtra = extraParams ?? options?.extraParams;
  const cleanedExtra: Record<string, string | number | boolean> = {};
  if (mergedExtra && profile.extraParams) {
    const allowedMap = new Map(profile.extraParams.map((p) => [p.key, p]));
    for (const [k, v] of Object.entries(mergedExtra)) {
      const def = allowedMap.get(k);
      if (!def) continue;
      if (def.type === "enum" && def.options && !def.options.includes(String(v))) {
        throw new AiServiceError(`扩展参数 ${k} 取值不在允许范围内`, 400, "INVALID_EXTRA_PARAM");
      }
      if ((def.type === "number" || def.type === "integer") && typeof v === "number") {
        if (def.min !== undefined && v < def.min) {
          throw new AiServiceError(`扩展参数 ${k} 不能小于 ${def.min}`, 400, "INVALID_EXTRA_PARAM");
        }
        if (def.max !== undefined && v > def.max) {
          throw new AiServiceError(`扩展参数 ${k} 不能大于 ${def.max}`, 400, "INVALID_EXTRA_PARAM");
        }
      }
      cleanedExtra[k] = v;
    }
  }

  return {
    profile,
    aspectRatio: selected.aspectRatio,
    settings: {
      size: selected.size,
      resolution: selected.resolution,
      quality: quality ?? profile.defaultQuality,
      ...(requestedN !== undefined || options?.n !== undefined ? { n: effectiveN } : {}),
      ...(Object.keys(cleanedExtra).length > 0 ? { extraParams: cleanedExtra } : {}),
    },
  };
}

interface PreparedGenerationJob {
  jobId: string;
  job: GenerationJobDTO;
  quota: UserQuotaSummary;
  execute: () => Promise<GenerateImageResponse>;
}

async function prepareGenerationJob(params: {
  user: SafeUser;
  input: GenerateImageRequest;
  ipAddress?: string | null;
}): Promise<PreparedGenerationJob> {
  const { user, input } = params;
  const promptText = (input.prompt ?? "").trim();
  const negativePrompt = (input.negativePrompt ?? "").trim();
  let aspectRatio = input.aspectRatio?.trim() || null;

  if (!promptText) {
    throw new AiServiceError("请输入画面提示词", 400, "PROMPT_REQUIRED");
  }

  // Normalize references: prefer dynamic `references[]`, fallback to legacy 4-slot fields
  const normalizedRefs: GenerationReferenceInput[] = [];
  if (Array.isArray(input.references) && input.references.length > 0) {
    for (const ref of input.references.slice(0, 8)) {
      const mid = ref.mediaId?.trim();
      if (!mid) continue;
      const roleKey = (ref.roleKey || "custom").trim();
      const preset = getReferenceRolePreset(roleKey);
      normalizedRefs.push({
        mediaId: mid,
        roleKey,
        roleLabel: (ref.roleLabel || preset?.label || "参考").trim(),
        ...(ref.label?.trim() ? { label: ref.label.trim() } : {}),
        promptId: ref.promptId ?? null,
      });
    }
  } else {
    const legacyPairs: Array<[string | null | undefined, string, string]> = [
      [input.sourceMediaId, "source", "基准原图"],
      [input.subjectMediaId, "subject", "人物"],
      [input.poseMediaId, "pose", "姿势"],
      [input.outfitMediaId, "outfit", "服装"],
    ];
    for (const [id, key, label] of legacyPairs) {
      const clean = id?.trim();
      if (clean) {
        normalizedRefs.push({ mediaId: clean, roleKey: key, roleLabel: label });
      }
    }
  }

  const effectiveMode: GenerationMode = normalizedRefs.some(
    (r) => r.roleKey === "source"
  )
    ? "EDIT"
    : normalizedRefs.length > 0
      ? "COMPOSE"
      : "TEXT2IMG";

  const sourceMediaId =
    normalizedRefs.find((r) => r.roleKey === "source")?.mediaId ?? null;
  const subjectMediaId =
    normalizedRefs.find((r) => r.roleKey === "subject")?.mediaId ?? null;
  const poseMediaId =
    normalizedRefs.find((r) => r.roleKey === "pose")?.mediaId ?? null;
  const outfitMediaId =
    normalizedRefs.find((r) => r.roleKey === "outfit")?.mediaId ?? null;

  const provider = resolveProviderForUser(user.id, "IMAGE", input.providerId);
  const modelId =
    input.modelId?.trim() ||
    provider.defaultModel ||
    provider.models[0] ||
    (provider.providerType === "GEMINI" ? "gemini-2.5-flash-image" : "gpt-image-1");
  checkProviderModel(provider, modelId);

  const configuredImage = resolveImageGenerationOptions(
    provider,
    modelId,
    normalizedRefs.length,
    aspectRatio,
    input.imageSettings,
    input.n,
    input.extraParams
  );
  if (configuredImage) aspectRatio = configuredImage.aspectRatio;
  const requestedN = configuredImage?.settings.n ?? Math.max(1, input.n ?? input.imageSettings?.n ?? 1);

  const continuation = input.continuationJobId ? getOwnedGenerationSeries(user.id, input.continuationJobId) : undefined;
  if (input.continuationJobId && !continuation) {
    throw new AiServiceError("当前生成已不存在，请重新开始一组生成", 404, "GENERATION_SERIES_NOT_FOUND");
  }

  let explicitParentJobId: string | null = null;
  let explicitParentGroupId: string | undefined;
  if (input.parentJobId) {
    const parentRow = getDb()
      .select({ id: generationJobs.id, groupId: generationJobs.groupId })
      .from(generationJobs)
      .where(and(eq(generationJobs.id, input.parentJobId), eq(generationJobs.userId, user.id)))
      .get();
    if (parentRow) {
      explicitParentJobId = parentRow.id;
      explicitParentGroupId = parentRow.groupId ?? parentRow.id;
    }
  }

  // Load all dynamic reference images with RBAC check
  const references: InputReferenceImage[] = [];
  for (const ref of normalizedRefs) {
    references.push(
      await loadReferenceMediaForAi(user, ref.mediaId, ref.roleKey, ref.roleLabel)
    );
  }

  const db = getDb();
  const jobId = generateId();
  const startedAt = Date.now();
  const paramsJson = JSON.stringify({
    providerId: provider.id,
    providerName: provider.name,
    providerScope: provider.scope,
    providerType: provider.providerType,
    references: normalizedRefs,
    imageSettings: configuredImage?.settings,
    requestedN,
    selectedCandidateIndex: 0,
  });

  getSqlite().transaction(() => {
    const previousTurn = sourceMediaId && !continuation && !explicitParentGroupId && !input.startNewSeries ? db.select({
      id: generationJobs.id, groupId: generationJobs.groupId,
    }).from(generationJobs).where(and(
      eq(generationJobs.userId, user.id),
      eq(generationJobs.outputMediaId, sourceMediaId),
      eq(generationJobs.status, "SUCCEEDED")
    )).orderBy(desc(generationJobs.createdAt), desc(generationJobs.id)).get() : undefined;
    const resolvedParentJobId = explicitParentJobId ?? previousTurn?.id ?? null;
    const resolvedParentMediaId = input.parentMediaId?.trim() || sourceMediaId || null;
    if (provider.scope === "GLOBAL") reserveAiUsage(user.id, jobId, startedAt);
    db.insert(generationJobs)
      .values({
        id: jobId,
        userId: user.id,
        groupId: continuation ?? explicitParentGroupId ?? previousTurn?.groupId ?? previousTurn?.id ?? jobId,
        parentJobId: resolvedParentJobId,
        parentMediaId: resolvedParentMediaId,
        providerId: provider.id,
        modelId,
        mode: effectiveMode,
        prompt: promptText,
        negativePrompt,
        aspectRatio,
        subjectMediaId,
        poseMediaId,
        outfitMediaId,
        sourceMediaId,
        outputMediaId: null,
        candidatesJson: null,
        status: "RUNNING",
        errorMessage: null,
        paramsJson,
        durationMs: null,
        createdAt: startedAt,
        completedAt: null,
      })
      .run();
  }).immediate();

  const initialRow = db
    .select()
    .from(generationJobs)
    .where(eq(generationJobs.id, jobId))
    .get();
  if (!initialRow) throw new AiServiceError("创建生成任务失败", 500, "JOB_MISSING");

  const quota = getUserQuotaSummary(user);

  updateCurrentRequestContext({ relatedJobId: jobId });
  const bgTask = createBackgroundTask({
    kind: effectiveMode === "EDIT" ? "AI_EDIT" : "AI_GENERATE",
    stage: "VALIDATING",
    actorId: user.id,
    targetType: "generation_job",
    targetId: jobId,
    relatedJobId: jobId,
    totalItems: requestedN,
    initialLog: `${provider.name} · ${modelId} (n=${requestedN})`,
  });

  const execute = async (): Promise<GenerateImageResponse> => {
    let currentStage: "VALIDATING" | "CALLING_UPSTREAM" | "SAVING_RESULT" = "CALLING_UPSTREAM";
    try {
      updateBackgroundTaskProgress(bgTask.id, {
        stage: "CALLING_UPSTREAM",
        currentItem: modelId,
        log: { stage: "CALLING_UPSTREAM", message: `调用 ${provider.name} (${modelId})` },
      });

      const driverResult =
        provider.providerType === "GEMINI"
          ? await generateWithGemini(provider, {
              modelId,
              mode: effectiveMode,
              prompt: promptText,
              negativePrompt,
              aspectRatio,
              n: requestedN,
              references,
            })
          : await generateWithOpenAi(provider, {
              modelId,
              mode: effectiveMode,
              prompt: promptText,
              negativePrompt,
              aspectRatio,
              n: requestedN,
              extraParams: configuredImage?.settings.extraParams,
              references,
              configuredImage,
            });

      currentStage = "SAVING_RESULT";
      const rawCandidates =
        driverResult.candidates && driverResult.candidates.length > 0
          ? driverResult.candidates
          : [
              {
                imageBuffer: driverResult.imageBuffer,
                mimeType: driverResult.mimeType,
                revisedPrompt: driverResult.revisedPrompt,
              },
            ];

      updateBackgroundTaskProgress(bgTask.id, {
        stage: "SAVING_RESULT",
        totalItems: rawCandidates.length,
        log: { stage: "SAVING_RESULT", message: `正在保存 ${rawCandidates.length} 个候选结果…` },
      });

      const storedCandidates: StoredCandidateMeta[] = [];
      let firstSucceededMediaId: string | null = null;
      let firstSucceededIndex = 0;
      let succeededCount = 0;
      let failedCount = 0;

      for (let idx = 0; idx < rawCandidates.length; idx += 1) {
        const cand = rawCandidates[idx];
        if (!cand.imageBuffer) {
          failedCount += 1;
          storedCandidates.push({
            index: idx,
            status: "FAILED",
            mediaId: null,
            width: null,
            height: null,
            mimeType: null,
            revisedPrompt: cand.revisedPrompt ?? null,
            errorMessage: cand.errorMessage || "未返回图像内容",
          });
          continue;
        }
        try {
          const saved = await saveGeneratedMediaAsset({
            rawBuffer: cand.imageBuffer,
            ownerId: user.id,
          });
          succeededCount += 1;
          if (!firstSucceededMediaId) {
            firstSucceededMediaId = saved.id;
            firstSucceededIndex = idx;
          }
          storedCandidates.push({
            index: idx,
            status: "SUCCEEDED",
            mediaId: saved.id,
            width: saved.width ?? null,
            height: saved.height ?? null,
            mimeType: saved.mimeType,
            revisedPrompt: cand.revisedPrompt ?? null,
            errorMessage: null,
          });
        } catch (saveErr) {
          failedCount += 1;
          storedCandidates.push({
            index: idx,
            status: "FAILED",
            mediaId: null,
            width: null,
            height: null,
            mimeType: null,
            revisedPrompt: cand.revisedPrompt ?? null,
            errorMessage: formatAiError(saveErr),
          });
        }
      }

      if (!firstSucceededMediaId) {
        throw new AiServiceError(
          storedCandidates[0]?.errorMessage || "所有候选图片均保存失败",
          502,
          "INVALID_AI_IMAGE"
        );
      }

      const completedAt = Date.now();
      const durationMs = completedAt - startedAt;
      const updatedParamsJson = JSON.stringify({
        providerId: provider.id,
        providerName: provider.name,
        providerScope: provider.scope,
        providerType: provider.providerType,
        references: normalizedRefs,
        imageSettings: configuredImage?.settings,
        requestedN,
        returnedCount: succeededCount,
        selectedCandidateIndex: firstSucceededIndex,
      });

      db.update(generationJobs)
        .set({
          outputMediaId: firstSucceededMediaId,
          candidatesJson: JSON.stringify(storedCandidates),
          paramsJson: updatedParamsJson,
          status: "SUCCEEDED",
          durationMs,
          completedAt,
        })
        .where(eq(generationJobs.id, jobId))
        .run();

      completeBackgroundTask(bgTask.id, {
        stage: "DONE",
        totalItems: rawCandidates.length,
        processedItems: rawCandidates.length,
        succeededItems: succeededCount,
        failedItems: failedCount,
        summary: {
          jobId,
          modelId,
          providerName: provider.name,
          durationMs,
          outputMediaId: firstSucceededMediaId,
          requestedN,
          returnedCount: succeededCount,
          failedCount,
        },
        log: `生成成功（${succeededCount}/${rawCandidates.length} 候选），耗时 ${(durationMs / 1000).toFixed(1)}s`,
      });

      logAudit({
        actorId: user.id,
        action: "ai.generate",
        targetType: "generation_job",
        targetId: jobId,
        detail: {
          mode: effectiveMode,
          referenceCount: normalizedRefs.length,
          providerName: provider.name,
          providerScope: provider.scope,
          modelId,
          durationMs,
          outputMediaId: firstSucceededMediaId,
          requestedN,
          returnedCount: succeededCount,
        },
        ipAddress: params.ipAddress,
      });

      const row = db
        .select()
        .from(generationJobs)
        .where(eq(generationJobs.id, jobId))
        .get();
      if (!row) throw new AiServiceError("读取生成任务失败", 500, "JOB_MISSING");

      return {
        job: hydrateGenerationJobs([row])[0],
        quota: getUserQuotaSummary(user),
      };
    } catch (err) {
      const completedAt = Date.now();
      const errMsg = formatAiError(err);
      db.update(generationJobs)
        .set({
          status: "FAILED",
          errorMessage: errMsg.slice(0, 1000),
          durationMs: completedAt - startedAt,
          completedAt,
        })
        .where(eq(generationJobs.id, jobId))
        .run();

      failBackgroundTask(bgTask.id, {
        errorStage: currentStage,
        errorMessage: errMsg,
        summary: { jobId, modelId, providerName: provider.name },
      });

      if (err instanceof AiServiceError) throw err;
      throw new AiServiceError(errMsg, 502, "GENERATION_FAILED");
    }
  };

  return {
    jobId,
    job: hydrateGenerationJobs([initialRow])[0],
    quota,
    execute,
  };
}

export async function runGenerationJob(params: {
  user: SafeUser;
  input: GenerateImageRequest;
  ipAddress?: string | null;
}): Promise<GenerateImageResponse> {
  const prepared = await prepareGenerationJob(params);
  return prepared.execute();
}

export async function startGenerationJob(params: {
  user: SafeUser;
  input: GenerateImageRequest;
  ipAddress?: string | null;
}): Promise<GenerateImageResponse> {
  const release = acquireOperationSlot("ai");
  let prepared: PreparedGenerationJob;
  try {
    prepared = await prepareGenerationJob(params);
  } catch (err) {
    release();
    throw err;
  }

  void prepared
    .execute()
    .catch((err) => {
      console.error("[RefBox AI] Async generation job failed", prepared.jobId, err);
    })
    .finally(() => {
      release();
    });

  return {
    job: prepared.job,
    quota: prepared.quota,
  };
}

export function getUserGenerationJob(
  user: SafeUser,
  jobId: string
): GenerateImageResponse {
  const db = getDb();
  const row = db
    .select()
    .from(generationJobs)
    .where(eq(generationJobs.id, jobId))
    .get();
  if (!row || (row.userId !== user.id && user.role !== "ADMIN")) {
    throw new AiServiceError("生成任务不存在", 404, "NOT_FOUND");
  }
  return {
    job: hydrateGenerationJobs([row])[0],
    quota: getUserQuotaSummary(user),
  };
}

export function selectGenerationJobCandidate(
  user: SafeUser,
  jobId: string,
  candidateIndex: number
): GenerateImageResponse {
  const db = getDb();
  const row = db
    .select()
    .from(generationJobs)
    .where(eq(generationJobs.id, jobId))
    .get();
  if (!row || (row.userId !== user.id && user.role !== "ADMIN")) {
    throw new AiServiceError("生成任务不存在", 404, "NOT_FOUND");
  }

  const hydrated = hydrateGenerationJobs([row])[0];
  const candidate = hydrated.candidates.find((c) => c.index === candidateIndex);
  if (!candidate || candidate.status !== "SUCCEEDED" || !candidate.mediaId) {
    throw new AiServiceError("所选候选图不存在或未生成成功", 400, "INVALID_CANDIDATE");
  }

  let parsedParams: Record<string, unknown> = {};
  if (row.paramsJson) {
    try {
      parsedParams = JSON.parse(row.paramsJson) as Record<string, unknown>;
    } catch {
      parsedParams = {};
    }
  }
  parsedParams.selectedCandidateIndex = candidateIndex;

  db.update(generationJobs)
    .set({
      outputMediaId: candidate.mediaId,
      paramsJson: JSON.stringify(parsedParams),
    })
    .where(eq(generationJobs.id, jobId))
    .run();

  const updated = db
    .select()
    .from(generationJobs)
    .where(eq(generationJobs.id, jobId))
    .get()!;
  return {
    job: hydrateGenerationJobs([updated])[0],
    quota: getUserQuotaSummary(user),
  };
}

function getOwnedGenerationSeries(userId: string, jobId: string): string | undefined {
  return getDb().select({
    groupId: sql<string>`coalesce(${generationJobs.groupId}, ${generationJobs.id})`,
  }).from(generationJobs).where(and(
    eq(generationJobs.userId, userId), eq(generationJobs.id, jobId),
  )).get()?.groupId;
}

export function listUserGenerationJobs(params: {
  userId: string;
  page?: number;
  pageSize?: number;
  mode?: GenerationMode;
  groupId?: string;
  excludeGroupId?: string;
}): GenerationJobsListResponse {
  const db = getDb();
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(50, Math.max(1, params.pageSize ?? 16));

  const group = sql<string>`coalesce(${generationJobs.groupId}, ${generationJobs.id})`;
  const whereClause = and(
    eq(generationJobs.userId, params.userId),
    params.mode ? eq(generationJobs.mode, params.mode) : undefined,
    params.groupId ? eq(group, params.groupId) : undefined,
    params.excludeGroupId ? ne(group, params.excludeGroupId) : undefined,
  );

  const totalRow = db
    .select({ count: sql<number>`count(*)` })
    .from(generationJobs)
    .where(whereClause)
    .get();
  const total = Number(totalRow?.count ?? 0);
  const totalPages = total === 0 ? 0 : Math.ceil(total / pageSize);

  const rows = db
    .select()
    .from(generationJobs)
    .where(whereClause)
    .orderBy(desc(generationJobs.createdAt), desc(generationJobs.id))
    .limit(pageSize)
    .offset((page - 1) * pageSize)
    .all();

  return {
    items: hydrateGenerationJobs(rows),
    total,
    page,
    pageSize,
    totalPages,
  };
}

export function deleteUserGenerationJob(
  user: SafeUser,
  jobId: string
): void {
  const db = getDb();
  const row = db
    .select()
    .from(generationJobs)
    .where(eq(generationJobs.id, jobId))
    .get();
  if (!row) {
    throw new AiServiceError("生成记录不存在", 404, "NOT_FOUND");
  }
  if (row.userId !== user.id && user.role !== "ADMIN") {
    throw new AiServiceError("无权删除此生成记录", 403, "FORBIDDEN");
  }
  db.delete(generationJobs).where(eq(generationJobs.id, jobId)).run();
}

// --- In-App AI Assist (Enhance / Translate / Caption) ---

function providerSupportsAssist(p: DecryptedAiProvider): boolean {
  if (p.providerType === "GEMINI") {
    return p.models.some((m) => !m.toLowerCase().startsWith("imagen-"));
  }
  return p.models.some((m) => !isLikelyImageOnlyModel(m));
}

async function resolveAssistImageInput(
  user: SafeUser,
  mediaId?: string,
  imageDataUrl?: string
): Promise<{ buffer: Buffer; mimeType: string } | undefined> {
  const cleanMediaId = mediaId?.trim();
  const cleanDataUrl = imageDataUrl?.trim();
  if (cleanMediaId) {
    const loaded = await loadReferenceMediaForAi(user, cleanMediaId, "source", "参考图");
    return { buffer: loaded.buffer, mimeType: loaded.mimeType };
  }
  if (cleanDataUrl) {
    const match = /^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=]+)$/i.exec(
      cleanDataUrl
    );
    if (!match) {
      throw new AiServiceError(
        "参考图片数据格式无效，请重新选择图片",
        400,
        "INVALID_IMAGE_DATA"
      );
    }
    const mimeType =
      match[1].toLowerCase() === "image/jpg"
        ? "image/jpeg"
        : match[1].toLowerCase();
    const buffer = Buffer.from(match[2], "base64");
    if (buffer.length === 0 || buffer.length > 15 * 1024 * 1024) {
      throw new AiServiceError(
        "参考图片不能为空且不能超过 15 MB",
        400,
        "INVALID_IMAGE_SIZE"
      );
    }
    return { buffer, mimeType };
  }
  return undefined;
}

export function readWorkbenchAssistHistory(
  user: SafeUser,
  input: WorkbenchAssistContext,
  message: string,
) {
  const indexedIds = new Set(input.jobIds);
  const detailedIds = new Set([
    ...input.readJobIds,
    input.activeJobId,
    input.editTargetJobId,
    input.image?.jobId,
  ].filter((id): id is string => Boolean(id)));
  const jobIds = [...new Set([...indexedIds, ...detailedIds])];
  const mentioned = mentionedWorkbenchRounds(message);

  const groupId = input.currentSeriesJobId
    ? getOwnedGenerationSeries(user.id, input.currentSeriesJobId)
    : undefined;
  const records = jobIds.length || (groupId && mentioned.length)
    ? getSqlite().prepare(`
        WITH numbered AS (
          SELECT id, row_number() OVER (ORDER BY created_at, id) AS round
          FROM generation_jobs WHERE user_id = @userId AND coalesce(group_id, id) = @groupId
        )
        SELECT j.id, numbered.round
        FROM generation_jobs AS j LEFT JOIN numbered ON numbered.id = j.id
        WHERE j.user_id = @userId AND (
          j.id IN (${jobIds.map((_, i) => `@job${i}`).join(",") || "NULL"})
          OR numbered.round IN (${mentioned.map((_, i) => `@round${i}`).join(",") || "NULL"})
        )
        ORDER BY j.created_at, j.id
      `).all({
        userId: user.id, groupId: groupId ?? null,
        ...Object.fromEntries(jobIds.map((id, i) => [`job${i}`, id])),
        ...Object.fromEntries(mentioned.map((round, i) => [`round${i}`, round])),
      }) as Array<{ id: string; round: number | null }>
    : [];
  const roundById = new Map(records.flatMap(({ id, round }) => round === null ? [] : [[id, round] as const]));
  const scopeForId = (id: string) => {
    const round = roundById.get(id);
    return round === undefined ? { jobId: id, scope: "history" } : { jobId: id, scope: "current", round };
  };
  for (const { id, round } of records) {
    if (round !== null && mentioned.includes(round)) detailedIds.add(id);
  }

  const referenceChoices = new Map<string, GenerationReferenceDTO>();
  const readIds = records.filter(({ id }) => detailedIds.has(id)).map(({ id }) => id);
  const db = getDb();
  const rows = readIds.length
    ? db.select().from(generationJobs).where(and(
        eq(generationJobs.userId, user.id), inArray(generationJobs.id, readIds)
      )).all()
    : [];
  const rowsById = new Map(rows.map((row) => [row.id, row]));
  const storedRefs = new Map(rows.map((row) => [row.id, extractStoredReferences(row)]));
  const mediaIds = [...new Set(rows.flatMap((row) => [
    ...(storedRefs.get(row.id) ?? []).map((ref) => ref.mediaId),
    ...(row.outputMediaId ? [row.outputMediaId] : []),
  ]))];
  const readable = new Set(mediaIds.length
    ? db.select().from(mediaAssets).where(inArray(mediaAssets.id, mediaIds)).all()
        .filter((asset) => canViewMedia(user, asset)).map((asset) => asset.id)
    : []);
  const describeMedia = (id: string | null) => id
    ? { mediaId: id, available: readable.has(id) }
    : null;

  let imageForInspection: { scope: string; round?: number; mediaId: string } | undefined;
  const details = hydrateGenerationJobs(rows).map((job) => {
    const scope = scopeForId(job.id);
    const selected = input.image?.jobId === job.id ? input.image.mediaId : undefined;
    const references = storedRefs.get(job.id) ?? [];
    if (selected && readable.has(selected) && (
      job.outputMediaId === selected || references.some((ref) => ref.mediaId === selected)
    )) {
      imageForInspection = { ...scope, mediaId: selected };
    }

    for (const ref of job.references) {
      if (ref.roleKey !== "source" && readable.has(ref.mediaId)) {
        referenceChoices.set(workbenchReferenceKey(job.id, ref), ref);
      }
    }
    const savedProvider = rowsById.get(job.id)?.paramsJson;
    let providerName = job.providerName;
    try {
      if (savedProvider) providerName = JSON.parse(savedProvider).providerName || providerName;
    } catch {
      // Older jobs may lack a valid provider snapshot.
    }
    return {
      ...scope,
      createdAt: job.createdAt,
      status: job.status,
      mode: job.mode,
      prompt: job.prompt,
      negativePrompt: job.negativePrompt,
      providerName,
      modelId: job.modelId,
      aspectRatio: job.aspectRatio,
      imageSettings: job.imageSettings,
      source: describeMedia(job.sourceMediaId),
      output: describeMedia(job.outputMediaId),
      references: references.map((ref) => {
        const key = workbenchReferenceKey(job.id, ref);
        return {
          ...describeMedia(ref.mediaId),
          roleKey: ref.roleKey,
          roleLabel: ref.roleLabel,
          label: ref.label,
          key: referenceChoices.has(key) ? key : undefined,
        };
      }),
    };
  });

  if (input.image && !imageForInspection) {
    throw new AiServiceError("所选图片不属于该轮记录或已不可用，请重新选图", 400, "INVALID_WORKBENCH_IMAGE");
  }
  if (input.editTargetJobId) {
    const target = rowsById.get(input.editTargetJobId);
    if (target?.status !== "SUCCEEDED" || !target.outputMediaId || !readable.has(target.outputMediaId)) {
      throw new AiServiceError("改图目标已不可用，请重新选择成图", 400, "INVALID_WORKBENCH_TARGET");
    }
  }

  const manuallySelectedReferenceKeys = [...new Set(input.referenceKeys)].filter((key) => referenceChoices.has(key));
  if (manuallySelectedReferenceKeys.length !== new Set(input.referenceKeys).size) {
    throw new AiServiceError("所选历史参考图已不可用，请重新选择", 400, "INVALID_WORKBENCH_REFERENCE");
  }
  const summaries = records.filter(({ id }) => indexedIds.has(id) && !detailedIds.has(id));
  const summaryRows = summaries.length
    ? db.select({
        id: generationJobs.id, modelId: generationJobs.modelId, status: generationJobs.status,
        createdAt: generationJobs.createdAt, prompt: sql<string>`substr(${generationJobs.prompt}, 1, 100)`,
      }).from(generationJobs).where(and(
        eq(generationJobs.userId, user.id),
        inArray(generationJobs.id, summaries.map(({ id }) => id)),
      )).all()
    : [];

  return {
    imageMediaId: imageForInspection?.mediaId,
    referenceChoices,
    manuallySelectedReferenceKeys,
    context: JSON.stringify({
      currentRound: input.activeJobId ? roundById.get(input.activeJobId) : undefined,
      editTargetRound: input.editTargetJobId ? roundById.get(input.editTargetJobId) : undefined,
      imageForInspection,
      manuallySelectedReferenceKeys,
      focusedRecord: input.activeJobId && rowsById.has(input.activeJobId) ? scopeForId(input.activeJobId) : undefined,
      editTarget: input.editTargetJobId ? scopeForId(input.editTargetJobId) : undefined,
      details: details.sort((a, b) => a.createdAt - b.createdAt),
      index: summaryRows.map(({ id, ...row }) => ({ ...scopeForId(id), ...row }))
        .sort((a, b) => a.createdAt - b.createdAt),
      unavailableRounds: mentioned.filter((round) => !records.some((entry) => entry.round === round)),
      recentMessages: input.messages,
    }),
  };
}

function parseRefSlotsSummary(rawJson: string): Array<{
  roleKey: string;
  roleLabel: string;
  label?: string;
}> {
  try {
    const parsed = JSON.parse(rawJson);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === "object"))
      .map((r) => ({
        roleKey: typeof r.roleKey === "string" ? r.roleKey : "",
        roleLabel: typeof r.roleLabel === "string" ? r.roleLabel : "",
        ...(typeof r.label === "string" && r.label.trim() ? { label: r.label.trim() } : {}),
      }))
      .filter((r) => r.roleKey || r.roleLabel);
  } catch {
    return [];
  }
}

function readBatchWorkbenchAssistContext(
  user: SafeUser,
  input: BatchWorkbenchAssistContext
): {
  context: string;
  imageMediaId?: string;
} {
  const db = getDb();
  const batch = db
    .select()
    .from(generationBatches)
    .where(and(eq(generationBatches.id, input.batchId), eq(generationBatches.userId, user.id)))
    .get();
  if (!batch) {
    throw new AiServiceError("未找到对应的分镜批次", 404, "BATCH_NOT_FOUND");
  }

  const items = db
    .select()
    .from(generationBatchItems)
    .where(eq(generationBatchItems.batchId, batch.id))
    .orderBy(asc(generationBatchItems.sortOrder), asc(generationBatchItems.createdAt))
    .all();

  let imageMediaId: string | undefined;
  let inspectedPanel: { itemId: string; code: string; mediaId: string } | undefined;

  if (input.inspectItemId) {
    const targetItem = items.find((it) => it.id === input.inspectItemId);
    if (targetItem?.jobId) {
      const job = db
        .select({
          id: generationJobs.id,
          status: generationJobs.status,
          outputMediaId: generationJobs.outputMediaId,
        })
        .from(generationJobs)
        .where(and(eq(generationJobs.id, targetItem.jobId), eq(generationJobs.userId, user.id)))
        .get();
      if (job?.status === "SUCCEEDED" && job.outputMediaId) {
        const asset = db
          .select()
          .from(mediaAssets)
          .where(eq(mediaAssets.id, job.outputMediaId))
          .get();
        if (asset && canViewMedia(user, asset)) {
          imageMediaId = asset.id;
          inspectedPanel = {
            itemId: targetItem.id,
            code: targetItem.code,
            mediaId: asset.id,
          };
        }
      }
    }
  }

  return {
    imageMediaId,
    context: JSON.stringify({
      batchId: batch.id,
      batchTitle: batch.title,
      aspectRatio: batch.aspectRatio,
      globalStylePrompt: batch.globalStylePrompt,
      globalBubbleStyle: batch.globalBubbleStyle,
      globalRefs: parseRefSlotsSummary(batch.globalRefsJson),
      scope: input.scope,
      activeItemId: input.activeItemId,
      inspectedPanel,
      panels: items.map((it) => ({
        itemId: it.id,
        code: it.code,
        title: it.title,
        shotSize: it.shotSize,
        cameraAngle: it.cameraAngle,
        prompt: it.prompt,
        negativePrompt: it.negativePrompt,
        dialogue: it.dialogue,
        chainPrev: Boolean(it.chainPrev),
        status: it.status,
        hasOutputImage: Boolean(it.jobId),
        panelRefs: parseRefSlotsSummary(it.panelRefsJson),
      })),
      recentMessages: input.messages,
    }),
  };
}

function formatAssistResponse(
  action: AiAssistAction,
  res: DriverAssistResult,
  providerName: string
): AiAssistResponse {
  return {
    fragmentPatches: res.fragmentPatches,
    batchSuggestion: res.batchSuggestion,
    title: res.title,
    category:
      action === "prepare" ? resolveCategory(res.category ?? "FULL") : res.category,
    promptZh: res.promptZh,
    promptEn: res.promptEn,
    negativePrompt: res.negativePrompt,
    tags: res.tags,
    insight: res.insight,
    needsClarification: res.needsClarification,
    clarificationQuestion: res.clarificationQuestion,
    clarificationCandidates: res.clarificationCandidates,
    providerName,
    modelId: res.modelId,
  };
}

export async function runAiAssist(params: {
  user: SafeUser;
  input: AiAssistRequest;
}): Promise<AiAssistResponse> {
  const { user, input } = params;
  const provider = resolveProviderForUser(user.id, "CHAT", input.providerId);
  const modelId =
    input.modelId?.trim() ||
    provider.defaultModel ||
    provider.models[0] ||
    (provider.providerType === "GEMINI" ? "gemini-2.5-flash" : "gpt-4o-mini");
  checkProviderModel(provider, modelId);

  const hasText = [input.prompt, input.promptZh, input.promptEn].some((value) =>
    Boolean(value?.trim())
  );
  const batchWorkbench = input.action === "enhance" && input.batchWorkbench
    ? readBatchWorkbenchAssistContext(user, input.batchWorkbench)
    : undefined;
  const image = batchWorkbench?.imageMediaId
    ? await resolveAssistImageInput(user, batchWorkbench.imageMediaId)
    : input.action === "caption" || input.action === "prepare"
      ? await resolveAssistImageInput(user, input.mediaId, input.imageDataUrl)
      : undefined;

  if (input.action === "caption" && !image) {
    throw new AiServiceError("请先上传或选择图片后再执行反推", 400, "MEDIA_REQUIRED");
  }
  if (input.action !== "caption" && !hasText && !image) {
    const message =
      input.action === "prepare"
        ? "请填写画面描述或选择一张参考图"
        : input.action === "translate"
          ? "请输入需要互译的中文或英文提示词"
          : "请先输入简短灵感或提示词再进行 AI 润色";
    throw new AiServiceError(message, 400, "PROMPT_REQUIRED");
  }

  if (provider.scope === "GLOBAL") {
    getSqlite()
      .transaction(() => reserveAiUsage(user.id, generateId(), Date.now()))
      .immediate();
  }
  let res: DriverAssistResult;
  try {
    const driverInput = {
      action: input.action,
      modelId,
      prompt: input.prompt,
      promptZh: input.promptZh,
      promptEn: input.promptEn,
      category: input.category,
      image,
      extractMode: input.extractMode,
      targetPoint: input.targetPoint,
      targetHint: input.targetHint,
      existingFields: input.existingFields,
      contextFragments: input.contextFragments,
      batchWorkbenchContext: batchWorkbench?.context,
    };
    res =
      provider.providerType === "GEMINI"
        ? await assistWithGemini(provider, driverInput)
        : await assistWithOpenAi(provider, driverInput);
  } catch (err) {
    throw new AiServiceError(formatAiError(err), 502, "AI_ASSIST_FAILED");
  }

  return formatAssistResponse(input.action, res, provider.name);
}

export async function runAiAssistStream(params: {
  user: SafeUser;
  input: AiAssistRequest;
  signal?: AbortSignal;
  onEvent: (event: AiAssistStreamEvent) => void;
}): Promise<void> {
  const { user, input, signal, onEvent } = params;
  const provider = resolveProviderForUser(user.id, "CHAT", input.providerId);
  const modelId =
    input.modelId?.trim() ||
    provider.defaultModel ||
    provider.models[0] ||
    (provider.providerType === "GEMINI" ? "gemini-2.5-flash" : "gpt-4o-mini");
  checkProviderModel(provider, modelId);

  const hasText = [input.prompt, input.promptZh, input.promptEn].some((value) =>
    Boolean(value?.trim())
  );
  const workbench = input.action === "enhance" && input.workbench
    ? readWorkbenchAssistHistory(user, input.workbench, input.prompt ?? "")
    : undefined;
  const batchWorkbench = input.action === "enhance" && input.batchWorkbench
    ? readBatchWorkbenchAssistContext(user, input.batchWorkbench)
    : undefined;
  const needsImage = input.action === "caption" || input.action === "prepare";
  if (
    workbench?.imageMediaId ||
    batchWorkbench?.imageMediaId ||
    (needsImage && (input.mediaId?.trim() || input.imageDataUrl?.trim()))
  ) {
    onEvent({
      type: "step",
      step: batchWorkbench?.imageMediaId
        ? "正在加载并校验当前格成图…"
        : "正在加载并校验参考图…",
    });
  }
  const image = workbench?.imageMediaId
    ? await resolveAssistImageInput(user, workbench.imageMediaId)
    : batchWorkbench?.imageMediaId
      ? await resolveAssistImageInput(user, batchWorkbench.imageMediaId)
      : needsImage
        ? await resolveAssistImageInput(user, input.mediaId, input.imageDataUrl)
        : undefined;

  if (input.action === "caption" && !image) {
    throw new AiServiceError("请先上传或选择图片后再执行反推", 400, "MEDIA_REQUIRED");
  }
  if (input.action !== "caption" && !hasText && !image) {
    const message =
      input.action === "prepare"
        ? "请填写画面描述或选择一张参考图"
        : input.action === "translate"
          ? "请输入需要互译的中文或英文提示词"
          : "请先输入简短灵感或提示词再进行 AI 润色";
    throw new AiServiceError(message, 400, "PROMPT_REQUIRED");
  }

  if (provider.scope === "GLOBAL") {
    getSqlite()
      .transaction(() => reserveAiUsage(user.id, generateId(), Date.now()))
      .immediate();
  }

  onEvent({
    type: "step",
    step: image
      ? input.extractMode === "PERSON"
        ? "正在分析参考图中的目标人物…"
        : input.extractMode === "OBJECT"
          ? "正在分析参考图中的目标物体…"
          : batchWorkbench
            ? "正在结合当前格成图分析并润色…"
            : "正在分析参考图内容…"
      : batchWorkbench
        ? "正在结合全话分镜上下文生成建议…"
        : input.action === "translate"
          ? "正在进行双语专业术语对齐…"
          : "正在结合上下文润色画面提示词…",
    detail: `${provider.name} · ${modelId}`,
  });

  let accumulated = "";
  let emittedInsight: string | undefined;
  let emittedDraftStep = false;

  const onDelta = (chunk: string) => {
    accumulated += chunk;
    if (!emittedDraftStep) {
      emittedDraftStep = true;
      onEvent({ type: "step", step: "正在流式生成建议稿…" });
    }
    onEvent({ type: "delta", text: chunk });
    if (!emittedInsight) {
      const partial = extractPartialInsightFromStream(accumulated);
      if (partial) {
        emittedInsight = partial;
        onEvent({ type: "insight", insight: partial });
      }
    }
  };

  let res: DriverAssistResult;
  try {
    const driverInput = {
      action: input.action,
      modelId,
      prompt: input.prompt,
      promptZh: input.promptZh,
      promptEn: input.promptEn,
      category: input.category,
      image,
      extractMode: input.extractMode,
      targetPoint: input.targetPoint,
      targetHint: input.targetHint,
      existingFields: input.existingFields,
      contextFragments: input.contextFragments,
      workbenchContext: workbench?.context,
      batchWorkbenchContext: batchWorkbench?.context,
      signal,
      onDelta,
    };
    res =
      provider.providerType === "GEMINI"
        ? await assistWithGeminiStream(provider, driverInput)
        : await assistWithOpenAiStream(provider, driverInput);
  } catch (err) {
    if (signal?.aborted) {
      return;
    }
    throw new AiServiceError(formatAiError(err), 502, "AI_ASSIST_FAILED");
  }

  if (signal?.aborted) return;

  if (!emittedInsight && res.insight) {
    onEvent({ type: "insight", insight: res.insight });
  }

  if (res.needsClarification) {
    onEvent({
      type: "clarify",
      question:
        res.clarificationQuestion ||
        (workbench
          ? "你希望修改哪一轮的画面？"
          : batchWorkbench
            ? "你希望调整哪一格分镜或希望拆分成多少格？"
            : "图中存在多个可能目标，请点选目标位置或补充文字描述后重试"),
      candidates: res.clarificationCandidates ?? [],
      insight: res.insight,
    });
    return;
  }

  const data = formatAssistResponse(input.action, res, provider.name);
  if (
    workbench &&
    (data.promptZh || data.promptEn || (data.fragmentPatches && data.fragmentPatches.length > 0))
  ) {
    const keys = [...new Set([...workbench.manuallySelectedReferenceKeys, ...res.referenceKeys ?? []])];
    data.workbenchReferences = keys.flatMap((key) => {
      const reference = workbench.referenceChoices.get(key);
      return reference ? [reference] : [];
    }).slice(0, 8);
  }
  onEvent({ type: "result", data });
}

export async function runSubjectExtract(params: {
  user: SafeUser;
  input: ExtractSubjectRequest;
}): Promise<ExtractSubjectResponse> {
  const { user, input } = params;
  const image = await resolveAssistImageInput(
    user,
    input.mediaId,
    input.imageDataUrl
  );
  if (!image) {
    throw new AiServiceError("请先上传或选择参考图后再提取主体", 400, "MEDIA_REQUIRED");
  }

  const provider = resolveProviderForUser(user.id, "IMAGE", input.providerId);
  const modelId =
    input.modelId?.trim() ||
    provider.defaultModel ||
    provider.models[0] ||
    (provider.providerType === "GEMINI" ? "gemini-2.5-flash-image" : "gpt-image-1");
  checkProviderModel(provider, modelId);
  const configuredImage = resolveImageGenerationOptions(provider, modelId, 1);

  if (provider.scope === "GLOBAL") {
    getSqlite()
      .transaction(() => reserveAiUsage(user.id, generateId(), Date.now()))
      .immediate();
  }

  const targetNoun =
    input.extractMode === "PERSON" ? "target person" : "target object";
  const locationParts: string[] = [];
  if (input.targetPoint) {
    locationParts.push(
      `located around x=${Math.round(input.targetPoint.x * 100)}%, y=${Math.round(input.targetPoint.y * 100)}% of the frame`
    );
  }
  if (input.targetHint?.trim()) {
    locationParts.push(`described as "${input.targetHint.trim()}"`);
  }
  const locationText =
    locationParts.length > 0 ? ` (${locationParts.join(", ")})` : "";

  const extractPrompt = [
    `Isolate and extract ONLY the ${targetNoun}${locationText} from the source reference image.`,
    "Place the extracted subject cleanly centered on a pure solid flat #FFFFFF white studio background.",
    "Strictly remove all background scenery, shadows, floor textures, and any other people or unrelated objects.",
    "Preserve the exact pose, anatomy, proportions, facial features, hairstyle, clothing details, textures, and colors of the extracted subject without restyling.",
  ].join(" ");

  try {
    const genInput = {
      modelId,
      mode: "EDIT" as const,
      prompt: extractPrompt,
      aspectRatio: configuredImage?.aspectRatio,
      configuredImage,
      references: [
        {
          slot: "source",
          roleLabel: "原图",
          buffer: image.buffer,
          mimeType: image.mimeType,
        },
      ],
    };
    const out =
      provider.providerType === "GEMINI"
        ? await generateWithGemini(provider, genInput)
        : await generateWithOpenAi(provider, genInput);
    const mimeType = out.mimeType || "image/png";
    return {
      imageDataUrl: `data:${mimeType};base64,${out.imageBuffer.toString("base64")}`,
      mimeType,
      modelId,
      providerName: provider.name,
    };
  } catch (err) {
    throw new AiServiceError(formatAiError(err), 502, "AI_SUBJECT_EXTRACT_FAILED");
  }
}

/**
 * Best-effort AI auto-captioning used during WebDAV batch import when `autoTagWithAi` is checked.
 * Returns null if no AI provider is configured or if the upstream call fails.
 */
export function hasAvailableAiProviderForUser(
  userId: string,
  task: AiProviderTask = "CHAT"
): boolean {
  return listAvailableProvidersForUser(userId, task).length > 0;
}

export async function captionBufferForBatch(params: {
  actorUserId: string;
  imageBuffer: Buffer;
  mimeType: string;
  providerId?: string;
  modelId?: string;
  extractMode?: "FULL" | "PERSON" | "OBJECT";
  availableCategories?: Array<{ key: string; label: string }>;
  preferredTags?: string[];
  extraInstruction?: string;
}): Promise<DriverAssistResult> {
  return await withOperationLimit("ai", async () => {
    const provider = resolveProviderForUser(
      params.actorUserId,
      "CHAT",
      params.providerId
    );
    const modelId =
      params.modelId?.trim() ||
      provider.defaultModel ||
      provider.models[0] ||
      (provider.providerType === "GEMINI" ? "gemini-2.5-flash" : "gpt-4o-mini");
    checkProviderModel(provider, modelId);

    let prepared = params.imageBuffer;
    let preparedMime = params.mimeType;
    try {
      const resized = await sharp(params.imageBuffer, {
        limitInputPixels: MAX_IMAGE_PIXELS,
      })
        .rotate()
        .resize({
          width: 1280,
          height: 1280,
          fit: "inside",
          withoutEnlargement: true,
        })
        .jpeg({ quality: 86 })
        .toBuffer();
      prepared = resized;
      preparedMime = "image/jpeg";
    } catch {
      // keep original
    }

    if (provider.scope === "GLOBAL") {
      getSqlite()
        .transaction(() =>
          reserveAiUsage(params.actorUserId, generateId(), Date.now())
        )
        .immediate();
    }

    const driverInput = {
      action: "caption" as const,
      modelId,
      image: { buffer: prepared, mimeType: preparedMime },
      extractMode: params.extractMode ?? "FULL",
      availableCategories: params.availableCategories,
      preferredTags: params.preferredTags,
      extraInstruction: params.extraInstruction,
    };

    try {
      if (provider.providerType === "GEMINI") {
        return await assistWithGemini(provider, driverInput);
      }
      return await assistWithOpenAi(provider, driverInput);
    } catch (err) {
      throw new AiServiceError(formatAiError(err), 502, "AI_ASSIST_FAILED");
    }
  });
}

export async function tryAutoCaptionBufferForImport(params: {
  actorUserId: string;
  imageBuffer: Buffer;
  mimeType: string;
}): Promise<DriverAssistResult | null> {
  try {
    return await withOperationLimit("ai", async () => {
      const provider = resolveProviderForUser(params.actorUserId, "CHAT");
      let prepared = params.imageBuffer;
      let preparedMime = params.mimeType;
      try {
        const resized = await sharp(params.imageBuffer, { limitInputPixels: MAX_IMAGE_PIXELS })
          .rotate()
          .resize({ width: 1280, height: 1280, fit: "inside", withoutEnlargement: true })
          .jpeg({ quality: 86 })
          .toBuffer();
        prepared = resized;
        preparedMime = "image/jpeg";
      } catch {
        // keep original
      }

      const modelId = provider.defaultModel || provider.models[0] || "";
      if (provider.scope === "GLOBAL") {
        getSqlite()
          .transaction(() => reserveAiUsage(params.actorUserId, generateId(), Date.now()))
          .immediate();
      }
      if (provider.providerType === "GEMINI") {
        return await assistWithGemini(provider, {
          action: "caption",
          modelId,
          image: { buffer: prepared, mimeType: preparedMime },
        });
      }
      return await assistWithOpenAi(provider, {
        action: "caption",
        modelId,
        image: { buffer: prepared, mimeType: preparedMime },
      });
    });
  } catch {
    return null;
  }
}

function formatRatioFromSize(w: number, h: number): string {
  const r = w / h;
  if (Math.abs(r - 1) < 0.06) return "1:1";
  if (Math.abs(r - 3 / 4) < 0.06) return "3:4";
  if (Math.abs(r - 4 / 3) < 0.06) return "4:3";
  if (Math.abs(r - 2 / 3) < 0.06) return "2:3";
  if (Math.abs(r - 3 / 2) < 0.06) return "3:2";
  if (Math.abs(r - 9 / 16) < 0.06) return "9:16";
  if (Math.abs(r - 16 / 9) < 0.06) return "16:9";
  return `${w}:${h}`;
}

export function buildGenerationParamsFill(
  user: SafeUser,
  jobIdOrLatest: string
): GenerationParamsFillResponse {
  const db = getDb();

  let job: GenerationJobRow | undefined;
  if (jobIdOrLatest === "latest") {
    job =
      db
        .select()
        .from(generationJobs)
        .where(
          and(
            eq(generationJobs.userId, user.id),
            eq(generationJobs.status, "SUCCEEDED")
          )
        )
        .orderBy(desc(generationJobs.createdAt))
        .get() ??
      db
        .select()
        .from(generationJobs)
        .where(eq(generationJobs.userId, user.id))
        .orderBy(desc(generationJobs.createdAt))
        .get();
  } else {
    job = db
      .select()
      .from(generationJobs)
      .where(eq(generationJobs.id, jobIdOrLatest))
      .get();
    if (job && job.userId !== user.id && user.role !== "ADMIN") {
      throw new AiServiceError("无权读取该生图记录参数", 403, "FORBIDDEN");
    }
  }

  if (!job) {
    throw new AiServiceError("暂无可用的生图记录", 404, "JOB_NOT_FOUND");
  }

  const slotEntries = extractStoredReferences(job).map((ref) => {
    const preset = getReferenceRolePreset(ref.roleKey);
    return {
      key: ref.roleKey,
      zhLabel: ref.roleLabel,
      enLabel: preset?.enLabel ?? ref.roleLabel,
      mediaId: ref.mediaId,
      label: ref.label,
    };
  });

  const slotMediaIds = Array.from(
    new Set(slotEntries.map((s) => s.mediaId).filter(Boolean))
  );

  type PromptRow = typeof prompts.$inferSelect;
  const promptByMedia = new Map<string, PromptRow>();
  const tagsByPromptId = new Map<string, string[]>();

  if (slotMediaIds.length > 0) {
    const candidatePrompts = db
      .select()
      .from(prompts)
      .where(inArray(prompts.coverMediaId, slotMediaIds))
      .orderBy(desc(prompts.updatedAt))
      .all()
      .filter((p) => canViewPrompt(user, p));

    for (const p of candidatePrompts) {
      if (p.coverMediaId && !promptByMedia.has(p.coverMediaId)) {
        promptByMedia.set(p.coverMediaId, p);
      }
    }

    const matchedPromptIds = Array.from(
      new Set(Array.from(promptByMedia.values()).map((p) => p.id))
    );
    if (matchedPromptIds.length > 0) {
      const tagRows = db
        .select({
          promptId: promptTags.promptId,
          name: tags.name,
        })
        .from(promptTags)
        .innerJoin(tags, eq(promptTags.tagId, tags.id))
        .where(inArray(promptTags.promptId, matchedPromptIds))
        .all();
      for (const tr of tagRows) {
        const list = tagsByPromptId.get(tr.promptId) ?? [];
        list.push(tr.name);
        tagsByPromptId.set(tr.promptId, list);
      }
    }
  }

  let providerName: string | null = null;
  if (job.paramsJson) {
    try {
      const parsed = JSON.parse(job.paramsJson) as { providerName?: string };
      if (parsed.providerName) providerName = parsed.providerName;
    } catch {
      // ignore
    }
  }
  if (!providerName && job.providerId) {
    providerName = getAiProviderRow(job.providerId)?.name ?? null;
  }

  let outputMeta: { width: number | null; height: number | null } | null = null;
  if (job.outputMediaId) {
    const outAsset = db
      .select({ width: mediaAssets.width, height: mediaAssets.height })
      .from(mediaAssets)
      .where(eq(mediaAssets.id, job.outputMediaId))
      .get();
    if (outAsset) outputMeta = outAsset;
  }

  const aspectRatio =
    job.aspectRatio ||
    (outputMeta?.width && outputMeta?.height
      ? formatRatioFromSize(outputMeta.width, outputMeta.height)
      : null);

  const zhLines: string[] = [];
  const enLines: string[] = [];
  const negParts: string[] = [];
  const tagSet = new Set<string>();
  const matchedTitles: string[] = [];
  const slotSummaryLines: string[] = [];
  let matchedSlotCount = 0;

  for (const slot of slotEntries) {
    if (!slot.mediaId) continue;
    const matched = promptByMedia.get(slot.mediaId);
    if (matched) {
      matchedSlotCount += 1;
      matchedTitles.push(matched.title);
      slotSummaryLines.push(`- ${slot.zhLabel}参考：${matched.title}`);
      if (matched.promptZh.trim()) {
        zhLines.push(`【${slot.zhLabel}】${matched.promptZh.trim()}`);
      }
      if (matched.promptEn.trim()) {
        enLines.push(`${slot.enLabel}: ${matched.promptEn.trim()}`);
      }
      if (matched.negativePrompt.trim()) {
        negParts.push(matched.negativePrompt.trim());
      }
      for (const t of tagsByPromptId.get(matched.id) ?? []) {
        tagSet.add(t);
      }
    } else {
      slotSummaryLines.push(
        `- ${slot.zhLabel}参考：${slot.label || "本地上传/媒体资源"}`
      );
    }
  }

  const jobPrompt = job.prompt.trim();
  if (jobPrompt) {
    const hasCjk = /[\u4e00-\u9fa5]/.test(jobPrompt);
    const hasLatin = /[a-zA-Z]{2,}/.test(jobPrompt);
    if (hasCjk || zhLines.length === 0) {
      zhLines.push(zhLines.length > 0 ? `【补充指令】${jobPrompt}` : jobPrompt);
    }
    if (hasLatin || !hasCjk || enLines.length === 0) {
      enLines.push(enLines.length > 0 ? `Direction: ${jobPrompt}` : jobPrompt);
    }
  }

  if (job.negativePrompt.trim()) {
    negParts.unshift(job.negativePrompt.trim());
  }
  const negativePrompt = Array.from(
    new Set(
      negParts
        .flatMap((chunk) => chunk.split(/[,，\n]/))
        .map((s) => s.trim())
        .filter(Boolean)
    )
  ).join(", ");

  const modeLabel =
    job.mode === "COMPOSE"
      ? "多图融合"
      : job.mode === "EDIT"
        ? "原图精修"
        : "纯文生图";
  tagSet.add(modeLabel);
  if (job.modelId && job.modelId.length <= 36) {
    tagSet.add(job.modelId);
  }

  const title = jobPrompt
    ? jobPrompt.split(/[\n。；;]/)[0]!.trim().slice(0, 48)
    : matchedTitles.length > 0
      ? matchedTitles.slice(0, 3).join(" × ").slice(0, 80)
      : `工作台生成作品 · ${job.modelId}`;

  const noteLines = [
    `生成模式：${modeLabel}`,
    `使用模型：${job.modelId}${providerName ? `（渠道：${providerName}）` : ""}`,
    aspectRatio ? `画面比例：${aspectRatio}` : null,
    outputMeta?.width && outputMeta?.height
      ? `输出尺寸：${outputMeta.width}×${outputMeta.height}`
      : null,
    job.durationMs != null
      ? `生成耗时：${(job.durationMs / 1000).toFixed(1)} 秒`
      : null,
    ...slotSummaryLines,
    jobPrompt ? `原始指令：${jobPrompt}` : null,
  ].filter((x): x is string => Boolean(x));

  const hydratedJob = hydrateGenerationJobs([job])[0];
  const hydratedRefIds = new Set(hydratedJob.references.map((r) => r.mediaId));
  const missingReferenceIds = slotEntries
    .map((s) => s.mediaId)
    .filter((mid) => mid && !hydratedRefIds.has(mid));

  const availableProviders = listAvailableProvidersForUser(user.id);
  const currentProvider = job.providerId
    ? availableProviders.find((p) => p.id === job.providerId)
    : undefined;
  const replayWarnings: string[] = [];
  let modelChanged = false;
  let paramsChanged = false;

  if (missingReferenceIds.length > 0) {
    replayWarnings.push(`有 ${missingReferenceIds.length} 张历史参考图已丢失或无权访问`);
  }
  if (!currentProvider) {
    modelChanged = true;
    replayWarnings.push(`原渠道${providerName ? `「${providerName}」` : ""}已不可用，将改用当前默认渠道`);
  } else if (!currentProvider.models.includes(job.modelId) && currentProvider.defaultModel !== job.modelId) {
    modelChanged = true;
    replayWarnings.push(`原模型「${job.modelId}」已不在渠道可用列表中`);
  } else if (hydratedJob.imageSettings) {
    const currentProfile = currentProvider.imageModelProfiles?.[job.modelId];
    if (currentProfile) {
      const sizeValid = currentProfile.sizes.some(
        (s) =>
          s.resolution === hydratedJob.imageSettings?.resolution &&
          (!aspectRatio || s.aspectRatio === aspectRatio)
      );
      const qualityValid =
        !hydratedJob.imageSettings.quality ||
        currentProfile.qualities.includes(hydratedJob.imageSettings.quality);
      if (!sizeValid || !qualityValid) {
        paramsChanged = true;
        replayWarnings.push("原分辨率、比例或质量配置与当前模型规则不一致，回填时将按当前配置调整");
      }
    }
  }

  return {
    jobId: job.id,
    groupId: hydratedJob.groupId,
    parentJobId: hydratedJob.parentJobId,
    providerId: job.providerId ?? null,
    providerName,
    modelId: job.modelId,
    aspectRatio,
    imageSettings: hydratedJob.imageSettings,
    references: hydratedJob.references,
    missingReferenceIds,
    modelChanged,
    paramsChanged,
    replayWarnings,
    title,
    category: "FULL",
    promptZh: zhLines.join("\n"),
    promptEn: enLines.join("\n"),
    negativePrompt,
    modelHint: job.modelId,
    tags: Array.from(tagSet).slice(0, 12),
    notes: noteLines.join("\n"),
    matchedSlotCount,
  };
}
