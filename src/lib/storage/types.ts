import type { Readable } from "node:stream";
import type {
  LocalStorageConfigMasked,
  S3StorageConfigMasked,
  StorageSourceType,
  WebDavAuthType,
  WebDavStorageConfigMasked,
} from "@/types/api";

export interface LocalStorageConfig {
  root: string;
}

export interface S3StorageConfig {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  prefix: string;
  forcePathStyle: boolean;
  publicBaseUrl: string;
}

export interface WebDavStorageConfig {
  url: string;
  username: string;
  password: string;
  authType: WebDavAuthType;
  basePath: string;
}

export type DecryptedStorageConfig =
  | LocalStorageConfig
  | S3StorageConfig
  | WebDavStorageConfig;

export interface RemoteFileStat {
  sizeBytes: number;
  mimeType: string | null;
  lastModified: number | null;
}

export interface StorageReadStream {
  stream: Readable;
  contentType: string | null;
  sizeBytes?: number;
}

export interface DriverListEntry {
  name: string;
  /** Relative path within the storage source (leading "/" for directories/browse display normalized without leading "/" for remotePath) */
  path: string;
  kind: "directory" | "file";
  sizeBytes: number;
  mimeType: string | null;
  lastModified: number | null;
}

export interface DriverTestResult {
  ok: boolean;
  message: string;
  latencyMs: number;
}

export interface StorageDriver {
  readonly type: StorageSourceType;
  putObject(remotePath: string, data: Buffer, contentType: string): Promise<void>;
  getObject(remotePath: string): Promise<{ data: Buffer; contentType: string | null }>;
  openObject(remotePath: string, signal?: AbortSignal): Promise<StorageReadStream>;
  deleteObject(remotePath: string): Promise<void>;
  statObject(remotePath: string): Promise<RemoteFileStat | null>;
  listDirectory(dirPath: string): Promise<DriverListEntry[]>;
  testConnection(): Promise<DriverTestResult>;
}

export function maskLocalConfig(cfg: LocalStorageConfig): LocalStorageConfigMasked {
  return {
    root: cfg.root || "uploads",
  };
}

export function maskS3Config(cfg: S3StorageConfig): S3StorageConfigMasked {
  return {
    endpoint: cfg.endpoint,
    region: cfg.region,
    bucket: cfg.bucket,
    accessKeyId: cfg.accessKeyId,
    hasSecretAccessKey: Boolean(cfg.secretAccessKey),
    prefix: cfg.prefix,
    forcePathStyle: Boolean(cfg.forcePathStyle),
    publicBaseUrl: cfg.publicBaseUrl,
  };
}

export function maskWebDavConfig(cfg: WebDavStorageConfig): WebDavStorageConfigMasked {
  return {
    url: cfg.url,
    username: cfg.username,
    hasPassword: Boolean(cfg.password),
    authType: cfg.authType || "auto",
    basePath: cfg.basePath || "/",
  };
}
