import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { desc, eq, sql } from "drizzle-orm";
import { getDb, getSqlite } from "@/db";
import { mediaAssets, storageSources } from "@/db/schema";
import { decryptSecret, encryptSecret, generateId } from "@/lib/crypto";
import { ensureDataDirs, getThumbsDir, safeResolveUnder } from "@/lib/paths";
import type {
  S3StorageConfigInput,
  StorageSourceConfigMasked,
  StorageSourceDTO,
  StorageSourceType,
  StorageSyncConfig,
  WebDavAuthType,
  WebDavStorageConfigInput,
} from "@/types/api";
import { LocalStorageDriver } from "./local-driver";
import { openLocalFile } from "./open-local-file";
import {
  formatStorageError,
  normalizePrefix,
  normalizeSafeDirPath,
  normalizeSafeRelativePath,
} from "./path-utils";
import {
  maskLocalConfig,
  maskS3Config,
  maskWebDavConfig,
  type DecryptedStorageConfig,
  type DriverTestResult,
  type LocalStorageConfig,
  type S3StorageConfig,
  type StorageDriver,
  type StorageReadStream,
  type WebDavStorageConfig,
} from "./types";

export type StorageSourceRow = typeof storageSources.$inferSelect;
export type MediaAssetRow = typeof mediaAssets.$inferSelect;

const VALID_WEBDAV_AUTH = new Set<WebDavAuthType>([
  "auto",
  "password",
  "digest",
  "none",
]);

export const DEFAULT_STORAGE_SYNC_CONFIG: StorageSyncConfig = {
  onlyTaggedSidecars: false,
  autoSyncEnabled: false,
  syncPaths: ["/"],
  recursive: true,
  intervalMinutes: 60,
};

export function parseStorageSyncConfig(raw: string | null | undefined): StorageSyncConfig {
  if (!raw) return { ...DEFAULT_STORAGE_SYNC_CONFIG, syncPaths: ["/"] };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ...DEFAULT_STORAGE_SYNC_CONFIG, syncPaths: ["/"] };
    }
    const rec = parsed as Record<string, unknown>;
    const rawPaths = Array.isArray(rec.syncPaths)
      ? rec.syncPaths
          .filter((p): p is string => typeof p === "string")
          .map((p) => normalizeSafeDirPath(p))
          .filter((p): p is string => Boolean(p))
      : [];
    const syncPaths = Array.from(new Set(rawPaths)).slice(0, 20);
    const interval =
      typeof rec.intervalMinutes === "number" && Number.isFinite(rec.intervalMinutes)
        ? Math.max(5, Math.min(10080, Math.round(rec.intervalMinutes)))
        : 60;
    return {
      onlyTaggedSidecars: Boolean(rec.onlyTaggedSidecars),
      autoSyncEnabled: Boolean(rec.autoSyncEnabled),
      syncPaths: syncPaths.length > 0 ? syncPaths : ["/"],
      recursive: rec.recursive !== false,
      intervalMinutes: interval,
    };
  } catch {
    return { ...DEFAULT_STORAGE_SYNC_CONFIG, syncPaths: ["/"] };
  }
}

export function normalizeStorageSyncConfig(
  input: Partial<StorageSyncConfig> | undefined,
  existing?: StorageSyncConfig
): StorageSyncConfig {
  const base = existing ?? DEFAULT_STORAGE_SYNC_CONFIG;
  if (!input) return { ...base, syncPaths: [...base.syncPaths] };
  const rawPaths =
    input.syncPaths !== undefined
      ? input.syncPaths
          .map((p) => normalizeSafeDirPath(p))
          .filter((p): p is string => Boolean(p))
      : base.syncPaths;
  const syncPaths = Array.from(new Set(rawPaths)).slice(0, 20);
  const rawInterval = input.intervalMinutes ?? base.intervalMinutes;
  const intervalMinutes = Number.isFinite(rawInterval)
    ? Math.max(5, Math.min(10080, Math.round(rawInterval)))
    : 60;
  return {
    onlyTaggedSidecars: input.onlyTaggedSidecars ?? base.onlyTaggedSidecars,
    autoSyncEnabled: input.autoSyncEnabled ?? base.autoSyncEnabled,
    syncPaths: syncPaths.length > 0 ? syncPaths : ["/"],
    recursive: input.recursive ?? base.recursive,
    intervalMinutes,
  };
}

function normalizeHttpUrl(raw: string, label: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error(`${label}不能为空`);
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`${label}格式无效，请提供完整的 http:// 或 https:// 地址`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`${label}仅支持 http:// 或 https:// 协议`);
  }
  return trimmed.replace(/\/+$/, "");
}

export function normalizeS3Config(
  input: S3StorageConfigInput,
  existing?: S3StorageConfig | null
): S3StorageConfig {
  const endpoint = normalizeHttpUrl(input.endpoint, "S3 Endpoint");
  const bucket = input.bucket.trim();
  if (!bucket) throw new Error("S3 Bucket 名称不能为空");
  const accessKeyId = input.accessKeyId.trim();
  if (!accessKeyId) throw new Error("Access Key ID 不能为空");

  const secretAccessKey =
    input.secretAccessKey !== undefined && input.secretAccessKey.trim() !== ""
      ? input.secretAccessKey.trim()
      : existing?.secretAccessKey ?? "";

  if (!secretAccessKey) {
    throw new Error("Secret Access Key 不能为空");
  }

  let publicBaseUrl = "";
  if (input.publicBaseUrl?.trim()) {
    publicBaseUrl = normalizeHttpUrl(input.publicBaseUrl, "公开访问基础 URL");
  }

  return {
    endpoint,
    region: input.region?.trim() || "auto",
    bucket,
    accessKeyId,
    secretAccessKey,
    prefix: normalizePrefix(input.prefix),
    forcePathStyle: Boolean(input.forcePathStyle),
    publicBaseUrl,
  };
}

export function normalizeWebDavConfig(
  input: WebDavStorageConfigInput,
  existing?: WebDavStorageConfig | null
): WebDavStorageConfig {
  const url = normalizeHttpUrl(input.url, "WebDAV 服务地址");
  const username = input.username?.trim() ?? "";
  const password =
    input.password !== undefined && input.password !== ""
      ? input.password
      : existing?.password ?? "";

  const rawAuth = input.authType ?? existing?.authType ?? "auto";
  const authType: WebDavAuthType = VALID_WEBDAV_AUTH.has(rawAuth)
    ? rawAuth
    : "auto";

  const normBase = normalizePrefix(input.basePath);
  const basePath = normBase ? `/${normBase}` : "/";

  return {
    url,
    username,
    password,
    authType,
    basePath,
  };
}

export function decryptStorageConfig(row: StorageSourceRow): DecryptedStorageConfig {
  const rawJson = decryptSecret(row.configEncrypted);
  const parsed = JSON.parse(rawJson) as Record<string, unknown>;

  if (row.type === "LOCAL") {
    return {
      root: typeof parsed.root === "string" && parsed.root ? parsed.root : "uploads",
    } satisfies LocalStorageConfig;
  }

  if (row.type === "S3") {
    return {
      endpoint: String(parsed.endpoint ?? ""),
      region: String(parsed.region ?? "auto"),
      bucket: String(parsed.bucket ?? ""),
      accessKeyId: String(parsed.accessKeyId ?? ""),
      secretAccessKey: String(parsed.secretAccessKey ?? ""),
      prefix: typeof parsed.prefix === "string" ? parsed.prefix : "",
      forcePathStyle: Boolean(parsed.forcePathStyle),
      publicBaseUrl:
        typeof parsed.publicBaseUrl === "string" ? parsed.publicBaseUrl : "",
    } satisfies S3StorageConfig;
  }

  return {
    url: String(parsed.url ?? ""),
    username: typeof parsed.username === "string" ? parsed.username : "",
    password: typeof parsed.password === "string" ? parsed.password : "",
    authType:
      typeof parsed.authType === "string" &&
      VALID_WEBDAV_AUTH.has(parsed.authType as WebDavAuthType)
        ? (parsed.authType as WebDavAuthType)
        : "auto",
    basePath: typeof parsed.basePath === "string" && parsed.basePath ? parsed.basePath : "/",
  } satisfies WebDavStorageConfig;
}

export function maskConfigByType(
  type: StorageSourceType,
  config: DecryptedStorageConfig
): StorageSourceConfigMasked {
  if (type === "LOCAL") {
    return maskLocalConfig(config as LocalStorageConfig);
  }
  if (type === "S3") {
    return maskS3Config(config as S3StorageConfig);
  }
  return maskWebDavConfig(config as WebDavStorageConfig);
}

export async function createDriverFromConfig(
  type: StorageSourceType,
  config: DecryptedStorageConfig
): Promise<StorageDriver> {
  if (type === "LOCAL") {
    return new LocalStorageDriver(config as LocalStorageConfig);
  }
  if (type === "S3") {
    const { S3StorageDriver } = await import("./s3-driver");
    return new S3StorageDriver(config as S3StorageConfig);
  }
  const { WebDavStorageDriver } = await import("./webdav-driver");
  return new WebDavStorageDriver(config as WebDavStorageConfig);
}

export function createDriverForSource(row: StorageSourceRow): Promise<StorageDriver> {
  const config = decryptStorageConfig(row);
  return createDriverFromConfig(row.type, config);
}

function getAssetStatsBySource(): Map<string, { count: number; bytes: number }> {
  const db = getDb();
  const rows = db
    .select({
      storageSourceId: mediaAssets.storageSourceId,
      count: sql<number>`count(*)`,
      bytes: sql<number>`coalesce(sum(${mediaAssets.sizeBytes}), 0)`,
    })
    .from(mediaAssets)
    .groupBy(mediaAssets.storageSourceId)
    .all();

  const map = new Map<string, { count: number; bytes: number }>();
  for (const r of rows) {
    map.set(r.storageSourceId, {
      count: Number(r.count ?? 0),
      bytes: Number(r.bytes ?? 0),
    });
  }
  return map;
}

export function toStorageSourceDTO(
  row: StorageSourceRow,
  stats?: { count: number; bytes: number }
): StorageSourceDTO {
  const config = decryptStorageConfig(row);
  const masked = maskConfigByType(row.type, config);
  const resolvedStats = stats ?? getAssetStatsBySource().get(row.id) ?? {
    count: 0,
    bytes: 0,
  };

  return {
    id: row.id,
    name: row.name,
    type: row.type,
    config: masked,
    isDefault: row.isDefault,
    isEnabled: row.isEnabled,
    syncConfig: parseStorageSyncConfig(row.syncConfigJson),
    lastSyncedAt: row.lastSyncedAt ?? null,
    lastSyncStatus:
      row.lastSyncStatus === "OK" || row.lastSyncStatus === "ERROR"
        ? row.lastSyncStatus
        : null,
    lastSyncSummary: row.lastSyncSummary ?? null,
    lastTestedAt: row.lastTestedAt ?? null,
    lastTestStatus:
      row.lastTestStatus === "OK" || row.lastTestStatus === "ERROR"
        ? row.lastTestStatus
        : null,
    lastTestMessage: row.lastTestMessage ?? null,
    assetCount: resolvedStats.count,
    totalBytes: resolvedStats.bytes,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function listStorageSources(): StorageSourceDTO[] {
  if (process.env.REFBOX_DISABLE_AUTO_SYNC !== "1") {
    void import("./sidecar-sync")
      .then((m) => m.ensureStorageAutoSyncScheduler())
      .catch(() => {});
  }
  const db = getDb();
  const rows = db
    .select()
    .from(storageSources)
    .orderBy(desc(storageSources.isDefault), storageSources.createdAt)
    .all();
  const statsMap = getAssetStatsBySource();

  return rows.map((row) =>
    toStorageSourceDTO(row, statsMap.get(row.id) ?? { count: 0, bytes: 0 })
  );
}

export function getStorageSourceRow(id: string): StorageSourceRow | null {
  const db = getDb();
  return db.select().from(storageSources).where(eq(storageSources.id, id)).get() ?? null;
}

export function getDefaultStorageSource(): StorageSourceRow {
  const db = getDb();
  const preferred = db
    .select()
    .from(storageSources)
    .where(eq(storageSources.isDefault, true))
    .get();
  if (preferred && preferred.isEnabled) {
    return preferred;
  }

  const local = db
    .select()
    .from(storageSources)
    .where(eq(storageSources.id, "local"))
    .get();
  if (local) {
    return local;
  }

  const anyEnabled = db
    .select()
    .from(storageSources)
    .where(eq(storageSources.isEnabled, true))
    .get();
  if (anyEnabled) {
    return anyEnabled;
  }

  throw new Error("未找到可用的存储源");
}

export function createStorageSource(params: {
  name: string;
  type: "S3" | "WEBDAV";
  config: S3StorageConfigInput | WebDavStorageConfigInput;
  isDefault?: boolean;
  isEnabled?: boolean;
  syncConfig?: Partial<StorageSyncConfig>;
}): StorageSourceDTO {
  const name = params.name.trim();
  if (!name || name.length > 80) {
    throw new Error("存储源名称长度需在 1–80 个字符之间");
  }

  const normalized =
    params.type === "S3"
      ? normalizeS3Config(params.config as S3StorageConfigInput)
      : normalizeWebDavConfig(params.config as WebDavStorageConfigInput);

  const encrypted = encryptSecret(JSON.stringify(normalized));
  const syncConfig = normalizeStorageSyncConfig(params.syncConfig);
  const id = generateId();
  const now = Date.now();
  const isDefault = Boolean(params.isDefault);
  const isEnabled = isDefault ? true : params.isEnabled !== false;

  const sqlite = getSqlite();
  const tx = sqlite.transaction(() => {
    const db = getDb();
    if (isDefault) {
      db.update(storageSources)
        .set({ isDefault: false, updatedAt: now })
        .run();
    }
    db.insert(storageSources)
      .values({
        id,
        name,
        type: params.type,
        configEncrypted: encrypted,
        isDefault,
        isEnabled,
        syncConfigJson: JSON.stringify(syncConfig),
        createdAt: now,
        updatedAt: now,
      })
      .run();
  });
  tx();

  const row = getStorageSourceRow(id);
  if (!row) throw new Error("创建存储源失败");
  return toStorageSourceDTO(row, { count: 0, bytes: 0 });
}

export function updateStorageSource(
  id: string,
  params: {
    name?: string;
    config?: S3StorageConfigInput | WebDavStorageConfigInput;
    isDefault?: boolean;
    isEnabled?: boolean;
    syncConfig?: Partial<StorageSyncConfig>;
  }
): StorageSourceDTO {
  const existing = getStorageSourceRow(id);
  if (!existing) {
    throw new Error("NOT_FOUND");
  }

  const now = Date.now();
  const nextName =
    params.name !== undefined ? params.name.trim() : existing.name;
  if (!nextName || nextName.length > 80) {
    throw new Error("存储源名称长度需在 1–80 个字符之间");
  }

  let nextEncrypted = existing.configEncrypted;
  if (params.config !== undefined) {
    if (existing.type === "LOCAL") {
      throw new Error("内置本地存储不支持修改底层配置");
    }
    const currentDecrypted = decryptStorageConfig(existing);
    const normalized =
      existing.type === "S3"
        ? normalizeS3Config(
            params.config as S3StorageConfigInput,
            currentDecrypted as S3StorageConfig
          )
        : normalizeWebDavConfig(
            params.config as WebDavStorageConfigInput,
            currentDecrypted as WebDavStorageConfig
          );
    nextEncrypted = encryptSecret(JSON.stringify(normalized));
  }

  const nextIsDefault =
    params.isDefault !== undefined ? params.isDefault : existing.isDefault;
  const nextIsEnabled =
    params.isEnabled !== undefined ? params.isEnabled : existing.isEnabled;

  if (existing.isDefault && params.isDefault === false) {
    throw new Error("请通过将其他存储源设为默认来切换默认存储源");
  }
  if (nextIsDefault && !nextIsEnabled) {
    throw new Error("不能停用当前默认上传存储源，请先切换默认存储源");
  }
  if (existing.id === "local" && !nextIsEnabled) {
    throw new Error("内置本地存储需保持启用状态作为系统兜底");
  }

  const currentSync = parseStorageSyncConfig(existing.syncConfigJson);
  const nextSync =
    params.syncConfig !== undefined
      ? normalizeStorageSyncConfig(params.syncConfig, currentSync)
      : currentSync;

  const sqlite = getSqlite();
  const tx = sqlite.transaction(() => {
    const db = getDb();
    if (nextIsDefault && !existing.isDefault) {
      db.update(storageSources)
        .set({ isDefault: false, updatedAt: now })
        .run();
    }
    db.update(storageSources)
      .set({
        name: nextName,
        configEncrypted: nextEncrypted,
        isDefault: nextIsDefault,
        isEnabled: nextIsDefault ? true : nextIsEnabled,
        syncConfigJson: JSON.stringify(nextSync),
        updatedAt: now,
      })
      .where(eq(storageSources.id, id))
      .run();
  });
  tx();

  const updated = getStorageSourceRow(id);
  if (!updated) throw new Error("更新存储源失败");
  return toStorageSourceDTO(updated);
}

export function deleteStorageSource(id: string): { deletedName: string } {
  if (id === "local") {
    throw new Error("不能删除内置本地存储源");
  }
  const existing = getStorageSourceRow(id);
  if (!existing) {
    throw new Error("NOT_FOUND");
  }

  const db = getDb();
  const refCountRow = db
    .select({ count: sql<number>`count(*)` })
    .from(mediaAssets)
    .where(eq(mediaAssets.storageSourceId, id))
    .get();
  const refCount = Number(refCountRow?.count ?? 0);
  if (refCount > 0) {
    throw new Error(
      `该存储源仍关联 ${refCount} 个媒体文件，请先删除或迁移相关素材后再删除此存储源`
    );
  }

  const now = Date.now();
  const sqlite = getSqlite();
  const tx = sqlite.transaction(() => {
    const txDb = getDb();
    txDb.delete(storageSources).where(eq(storageSources.id, id)).run();
    if (existing.isDefault) {
      txDb
        .update(storageSources)
        .set({ isDefault: true, isEnabled: true, updatedAt: now })
        .where(eq(storageSources.id, "local"))
        .run();
    }
  });
  tx();

  return { deletedName: existing.name };
}

export async function testSavedStorageSource(id: string): Promise<{
  result: DriverTestResult;
  source: StorageSourceDTO;
}> {
  const row = getStorageSourceRow(id);
  if (!row) {
    throw new Error("NOT_FOUND");
  }

  let result: DriverTestResult;
  try {
    const driver = await createDriverForSource(row);
    result = await driver.testConnection();
  } catch (err) {
    result = {
      ok: false,
      message: formatStorageError(err),
      latencyMs: 0,
    };
  }

  const now = Date.now();
  const db = getDb();
  db.update(storageSources)
    .set({
      lastTestedAt: now,
      lastTestStatus: result.ok ? "OK" : "ERROR",
      lastTestMessage: result.message.slice(0, 500),
      updatedAt: now,
    })
    .where(eq(storageSources.id, id))
    .run();

  const updated = getStorageSourceRow(id);
  if (!updated) throw new Error("NOT_FOUND");
  return {
    result,
    source: toStorageSourceDTO(updated),
  };
}

export async function testAdHocStorageConfig(params: {
  type: "S3" | "WEBDAV";
  sourceId?: string;
  config: S3StorageConfigInput | WebDavStorageConfigInput;
}): Promise<DriverTestResult> {
  const start = Date.now();
  try {
    let existingDecrypted: DecryptedStorageConfig | null = null;
    if (params.sourceId) {
      const existingRow = getStorageSourceRow(params.sourceId);
      if (existingRow && existingRow.type === params.type) {
        existingDecrypted = decryptStorageConfig(existingRow);
      }
    }

    const normalized =
      params.type === "S3"
        ? normalizeS3Config(
            params.config as S3StorageConfigInput,
            existingDecrypted as S3StorageConfig | null
          )
        : normalizeWebDavConfig(
            params.config as WebDavStorageConfigInput,
            existingDecrypted as WebDavStorageConfig | null
          );

    const driver = await createDriverFromConfig(params.type, normalized);
    return await driver.testConnection();
  } catch (err) {
    return {
      ok: false,
      message: formatStorageError(err),
      latencyMs: Date.now() - start,
    };
  }
}

// --- Media Proxy & Thumbnail Cache ---

const inFlightThumbs = new Map<string, Promise<Buffer>>();
export const MAX_IMAGE_PIXELS = 25_000_000;

function atomicWriteFile(absPath: string, data: Buffer): void {
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  const tmpPath = `${absPath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, data);
  fs.renameSync(tmpPath, absPath);
}

export async function generateWebpThumbnail(buffer: Buffer): Promise<Buffer> {
  const { default: sharp } = await import("sharp");
  return sharp(buffer, { animated: false, limitInputPixels: MAX_IMAGE_PIXELS })
    .rotate()
    .resize({ width: 640, height: 640, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 82 })
    .toBuffer();
}

export async function buildAndCacheThumbnail(
  asset: MediaAssetRow,
  providedOriginalBuffer?: Buffer
): Promise<{ bytes: Buffer; thumbRelPath: string }> {
  ensureDataDirs();
  const safeSourceSlug = asset.storageSourceId.replace(/[^a-zA-Z0-9_-]/g, "_");
  const thumbRelPath =
    asset.thumbPath && normalizeSafeRelativePath(asset.thumbPath)
      ? asset.thumbPath
      : `cache/${safeSourceSlug}/${asset.id}-thumb.webp`;

  const thumbAbsPath = safeResolveUnder(getThumbsDir(), thumbRelPath);
  if (!thumbAbsPath) {
    throw new Error("非法的缩略图缓存路径");
  }

  let origBuffer = providedOriginalBuffer;
  if (!origBuffer) {
    const driver = await getMediaDriver(asset);
    const fetched = await driver.getObject(asset.remotePath);
    origBuffer = fetched.data;
  }

  const thumbBytes = await generateWebpThumbnail(origBuffer);
  atomicWriteFile(thumbAbsPath, thumbBytes);

  if (asset.thumbPath !== thumbRelPath || asset.width == null || asset.height == null) {
    try {
      const { default: sharp } = await import("sharp");
      const meta = await sharp(origBuffer).metadata();
      const db = getDb();
      db.update(mediaAssets)
        .set({
          thumbPath: thumbRelPath,
          width: asset.width ?? meta.width ?? null,
          height: asset.height ?? meta.height ?? null,
        })
        .where(eq(mediaAssets.id, asset.id))
        .run();
    } catch {
      const db = getDb();
      db.update(mediaAssets)
        .set({ thumbPath: thumbRelPath })
        .where(eq(mediaAssets.id, asset.id))
        .run();
    }
  }

  return { bytes: thumbBytes, thumbRelPath };
}

export async function openCachedThumbnail(
  asset: MediaAssetRow,
  signal?: AbortSignal
): Promise<StorageReadStream | null> {
  const candidate = asset.thumbPath && safeResolveUnder(getThumbsDir(), asset.thumbPath);
  if (!candidate) return null;
  try {
    const file = await openLocalFile(candidate, signal);
    return { ...file, contentType: "image/webp" };
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}

export async function openMedia(
  asset: MediaAssetRow,
  variant: "thumb" | "original",
  signal?: AbortSignal
): Promise<StorageReadStream> {
  if (variant === "thumb") {
    // Coalesce concurrent thumbnail generation requests for the same asset
    let pending = inFlightThumbs.get(asset.id);
    if (!pending) {
      pending = buildAndCacheThumbnail(asset)
        .then((res) => res.bytes)
        .finally(() => {
          inFlightThumbs.delete(asset.id);
        });
      inFlightThumbs.set(asset.id, pending);
    }

    try {
      const thumbBytes = await pending;
      return {
        stream: Readable.from([thumbBytes], { objectMode: false }),
        sizeBytes: thumbBytes.length,
        contentType: "image/webp",
      };
    } catch {
      // Fall back to the original stream if sharp cannot transcode.
    }
  }

  const driver = await getMediaDriver(asset);
  const original = await driver.openObject(asset.remotePath, signal);
  return { ...original, contentType: asset.mimeType || original.contentType };
}

async function getMediaDriver(asset: MediaAssetRow): Promise<StorageDriver> {
  const source = getStorageSourceRow(asset.storageSourceId);
  if (!source) throw new Error("STORAGE_SOURCE_MISSING");
  return createDriverForSource(source);
}

export async function readOriginalMediaBytes(
  asset: MediaAssetRow
): Promise<{ bytes: Buffer; contentType: string }> {
  const driver = await getMediaDriver(asset);
  const { data, contentType } = await driver.getObject(asset.remotePath);
  return {
    bytes: data,
    contentType: asset.mimeType || contentType || "application/octet-stream",
  };
}
