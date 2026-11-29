import path from "node:path";
import { Readable } from "node:stream";
import { ReadableStream } from "node:stream/web";
import { AuthType, createClient, type FileStat, type WebDAVClient } from "webdav";
import {
  formatStorageError,
  guessMimeFromFilename,
  normalizePrefix,
  normalizeSafeDirPath,
  normalizeSafeRelativePath,
} from "./path-utils";
import type {
  DriverListEntry,
  DriverTestResult,
  RemoteFileStat,
  StorageDriver,
  StorageReadStream,
  WebDavStorageConfig,
} from "./types";

function mapAuthType(config: WebDavStorageConfig): AuthType {
  if (config.authType === "none") return AuthType.None;
  if (config.authType === "password") return AuthType.Password;
  if (config.authType === "digest") return AuthType.Digest;
  if (!config.username && !config.password) return AuthType.None;
  return AuthType.Auto;
}

function toBuffer(payload: unknown): Buffer {
  if (Buffer.isBuffer(payload)) return payload;
  if (payload instanceof Uint8Array) return Buffer.from(payload);
  if (payload instanceof ArrayBuffer) return Buffer.from(new Uint8Array(payload));
  if (typeof payload === "string") return Buffer.from(payload, "utf8");
  throw new Error("无法解析 WebDAV 返回的二进制内容");
}

function safeDecodePath(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export class WebDavStorageDriver implements StorageDriver {
  readonly type = "WEBDAV" as const;
  private readonly config: WebDavStorageConfig;
  private readonly basePrefix: string; // "" or "sub/dir"
  private readonly client: WebDAVClient;

  constructor(config: WebDavStorageConfig) {
    this.config = config;
    this.basePrefix = normalizePrefix(config.basePath);
    const authType = mapAuthType(config);
    this.client = createClient(config.url.trim(), {
      authType,
      username: config.username || undefined,
      password: config.password || undefined,
    });
  }

  private toDavFilePath(remotePath: string): string {
    const norm = normalizeSafeRelativePath(remotePath);
    if (!norm) {
      throw new Error("非法的 WebDAV 文件路径");
    }
    return this.basePrefix ? `/${this.basePrefix}/${norm}` : `/${norm}`;
  }

  private toDavDirPath(dirPath: string): string {
    const normDir = normalizeSafeDirPath(dirPath);
    if (!normDir) {
      throw new Error("非法的 WebDAV 目录路径");
    }
    const rel = normDir === "/" ? "" : normDir.slice(1);
    if (this.basePrefix && rel) return `/${this.basePrefix}/${rel}`;
    if (this.basePrefix) return `/${this.basePrefix}`;
    if (rel) return `/${rel}`;
    return "/";
  }

  private fromDavPath(davFilename: string): string | null {
    const decoded = safeDecodePath(davFilename).replace(/\\/g, "/");
    const trimmed = decoded.replace(/^\/+/, "").replace(/\/+$/, "");
    if (!this.basePrefix) {
      return trimmed || null;
    }
    if (trimmed === this.basePrefix) return null;
    const prefixWithSlash = `${this.basePrefix}/`;
    if (trimmed.startsWith(prefixWithSlash)) {
      return trimmed.slice(prefixWithSlash.length) || null;
    }
    // Some WebDAV servers return paths relative to mount point without basePrefix
    return trimmed || null;
  }

  private async ensureParentDir(davFilePath: string): Promise<void> {
    const dir = path.posix.dirname(davFilePath);
    if (!dir || dir === "/" || dir === ".") return;
    const segments = dir.split("/").filter(Boolean);
    let current = "";
    for (const seg of segments) {
      current += `/${seg}`;
      try {
        const exists = await this.client.exists(current);
        if (!exists) {
          await this.client.createDirectory(current);
        }
      } catch (err) {
        // 405 Method Not Allowed / 409 Conflict often mean directory already exists on WebDAV servers
        const status = (err as { status?: number })?.status;
        if (status !== 405 && status !== 409) {
          try {
            await this.client.createDirectory(current);
          } catch (innerErr) {
            const innerStatus = (innerErr as { status?: number })?.status;
            if (innerStatus !== 405 && innerStatus !== 409) {
              throw innerErr;
            }
          }
        }
      }
    }
  }

  async putObject(
    remotePath: string,
    data: Buffer,
    contentType: string
  ): Promise<void> {
    const davPath = this.toDavFilePath(remotePath);
    await this.ensureParentDir(davPath);
    await this.client.putFileContents(davPath, data, {
      overwrite: true,
      contentLength: data.length,
      headers: {
        "Content-Type": contentType,
      },
    });
  }

  async getObject(
    remotePath: string
  ): Promise<{ data: Buffer; contentType: string | null }> {
    const davPath = this.toDavFilePath(remotePath);
    const raw = await this.client.getFileContents(davPath, {
      format: "binary",
    });
    return {
      data: toBuffer(raw),
      contentType: guessMimeFromFilename(remotePath),
    };
  }

  async openObject(remotePath: string, signal?: AbortSignal): Promise<StorageReadStream> {
    const response = await this.client.customRequest(this.toDavFilePath(remotePath), {
      method: "GET",
      signal,
    });
    const body = (response as { body?: unknown }).body;
    const contentType = guessMimeFromFilename(remotePath);
    if (body instanceof Readable || body instanceof ReadableStream) {
      const stream = body instanceof Readable ? body : Readable.fromWeb(body);
      const length = response.headers.get("content-length");
      const size = length && !response.headers.get("content-encoding") ? Number(length) : NaN;
      return {
        stream,
        contentType,
        sizeBytes: Number.isSafeInteger(size) && size >= 0 ? size : undefined,
      };
    }
    const data = Buffer.from(await response.arrayBuffer());
    return { stream: Readable.from([data], { objectMode: false }), contentType, sizeBytes: data.length };
  }

  async deleteObject(remotePath: string): Promise<void> {
    const davPath = this.toDavFilePath(remotePath);
    try {
      await this.client.deleteFile(davPath);
    } catch (err) {
      const status = (err as { status?: number })?.status;
      if (status === 404) return;
      throw err;
    }
  }

  async statObject(remotePath: string): Promise<RemoteFileStat | null> {
    const davPath = this.toDavFilePath(remotePath);
    try {
      const res = (await this.client.stat(davPath)) as FileStat;
      if (res.type === "directory") return null;
      return {
        sizeBytes: Number(res.size ?? 0),
        mimeType: res.mime ?? guessMimeFromFilename(remotePath),
        lastModified: res.lastmod ? Date.parse(res.lastmod) || null : null,
      };
    } catch (err) {
      const status = (err as { status?: number })?.status;
      if (status === 404) return null;
      throw err;
    }
  }

  async listDirectory(dirPath: string): Promise<DriverListEntry[]> {
    const davDir = this.toDavDirPath(dirPath);
    const rawItems = (await this.client.getDirectoryContents(davDir)) as FileStat[];
    const entries: DriverListEntry[] = [];
    const seen = new Set<string>();

    const normalizedSelf = davDir.replace(/\/+$/, "") || "/";

    for (const item of rawItems) {
      const itemFull = safeDecodePath(item.filename).replace(/\/+$/, "") || "/";
      if (itemFull === normalizedSelf) continue;

      const rel = this.fromDavPath(item.filename);
      if (!rel) continue;
      const name = item.basename || path.posix.basename(rel);
      if (!name || name.startsWith(".")) continue;

      const kind = item.type === "directory" ? "directory" : "file";
      const entryPath = kind === "directory" ? `/${rel}` : rel;
      const dedupeKey = `${kind}:${entryPath}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      entries.push({
        name,
        path: entryPath,
        kind,
        sizeBytes: kind === "file" ? Number(item.size ?? 0) : 0,
        mimeType:
          kind === "file"
            ? item.mime || guessMimeFromFilename(name)
            : null,
        lastModified: item.lastmod ? Date.parse(item.lastmod) || null : null,
      });
    }

    entries.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === "directory" ? -1 : 1;
      return a.name.localeCompare(b.name, "zh-CN");
    });

    return entries;
  }

  async testConnection(): Promise<DriverTestResult> {
    const start = Date.now();
    try {
      const targetDir = this.toDavDirPath("/");
      const contents = (await this.client.getDirectoryContents(
        targetDir
      )) as FileStat[];
      return {
        ok: true,
        message: `WebDAV 连接成功，目录 ${targetDir} 下发现 ${contents.length} 个条目`,
        latencyMs: Date.now() - start,
      };
    } catch (err) {
      return {
        ok: false,
        message: formatStorageError(err),
        latencyMs: Date.now() - start,
      };
    }
  }
}
