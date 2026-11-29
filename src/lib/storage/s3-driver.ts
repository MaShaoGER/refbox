import path from "node:path";
import { Readable } from "node:stream";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import {
  formatStorageError,
  guessMimeFromFilename,
  joinPrefixAndPath,
  normalizePrefix,
  normalizeSafeDirPath,
} from "./path-utils";
import type {
  DriverListEntry,
  DriverTestResult,
  RemoteFileStat,
  S3StorageConfig,
  StorageDriver,
  StorageReadStream,
} from "./types";

export class S3StorageDriver implements StorageDriver {
  readonly type = "S3" as const;
  private readonly config: S3StorageConfig;
  private readonly prefix: string;
  private readonly client: S3Client;

  constructor(config: S3StorageConfig) {
    this.config = config;
    this.prefix = normalizePrefix(config.prefix);
    this.client = new S3Client({
      endpoint: config.endpoint.trim(),
      region: config.region?.trim() || "auto",
      forcePathStyle: Boolean(config.forcePathStyle),
      credentials: {
        accessKeyId: config.accessKeyId.trim(),
        secretAccessKey: config.secretAccessKey,
      },
      // Avoid automatic CRC32 headers that some S3-compatible providers (R2/MinIO/OSS) reject
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
    });
  }

  private toKey(remotePath: string): string {
    return joinPrefixAndPath(this.prefix, remotePath);
  }

  private stripPrefix(key: string): string {
    const clean = key.replace(/^\/+/, "");
    if (!this.prefix) return clean;
    const prefixWithSlash = `${this.prefix}/`;
    if (clean.startsWith(prefixWithSlash)) {
      return clean.slice(prefixWithSlash.length);
    }
    return clean;
  }

  async putObject(
    remotePath: string,
    data: Buffer,
    contentType: string
  ): Promise<void> {
    const key = this.toKey(remotePath);
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.config.bucket,
        Key: key,
        Body: data,
        ContentType: contentType,
      })
    );
  }

  private async requestObject(remotePath: string, signal?: AbortSignal) {
    const key = this.toKey(remotePath);
    const res = await this.client.send(
      new GetObjectCommand({
        Bucket: this.config.bucket,
        Key: key,
      }),
      { abortSignal: signal }
    );
    if (!res.Body) {
      throw new Error("S3 响应体为空");
    }
    return {
      body: res.Body,
      contentType: res.ContentType ?? guessMimeFromFilename(remotePath),
      sizeBytes: res.ContentLength,
    };
  }

  async getObject(remotePath: string): Promise<{ data: Buffer; contentType: string | null }> {
    const { body, contentType } = await this.requestObject(remotePath);
    const bytes = await body.transformToByteArray();
    return { data: Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), contentType };
  }

  async openObject(remotePath: string, signal?: AbortSignal): Promise<StorageReadStream> {
    const { body, contentType, sizeBytes } = await this.requestObject(remotePath, signal);
    if (!(body instanceof Readable)) throw new Error("S3 响应不是 Node.js 可读流");
    return { stream: body, contentType, sizeBytes };
  }

  async deleteObject(remotePath: string): Promise<void> {
    const key = this.toKey(remotePath);
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: this.config.bucket,
        Key: key,
      })
    );
  }

  async statObject(remotePath: string): Promise<RemoteFileStat | null> {
    const key = this.toKey(remotePath);
    try {
      const res = await this.client.send(
        new HeadObjectCommand({
          Bucket: this.config.bucket,
          Key: key,
        })
      );
      return {
        sizeBytes: Number(res.ContentLength ?? 0),
        mimeType: res.ContentType ?? guessMimeFromFilename(remotePath),
        lastModified: res.LastModified ? res.LastModified.getTime() : null,
      };
    } catch (err) {
      const status = (err as { $metadata?: { httpStatusCode?: number } })
        ?.$metadata?.httpStatusCode;
      if (status === 404) return null;
      throw err;
    }
  }

  async listDirectory(dirPath: string): Promise<DriverListEntry[]> {
    const normDir = normalizeSafeDirPath(dirPath);
    if (!normDir) {
      throw new Error("非法的目录路径");
    }
    const relDir = normDir === "/" ? "" : normDir.slice(1);
    const fullPrefix = [this.prefix, relDir].filter(Boolean).join("/");
    const listPrefix = fullPrefix ? `${fullPrefix}/` : "";

    const entries: DriverListEntry[] = [];
    let continuationToken: string | undefined;
    let pages = 0;

    do {
      const res = await this.client.send(
        new ListObjectsV2Command({
          Bucket: this.config.bucket,
          Prefix: listPrefix,
          Delimiter: "/",
          MaxKeys: 500,
          ContinuationToken: continuationToken,
        })
      );

      for (const cp of res.CommonPrefixes ?? []) {
        if (!cp.Prefix) continue;
        const rel = this.stripPrefix(cp.Prefix).replace(/\/+$/, "");
        if (!rel) continue;
        const name = path.posix.basename(rel);
        entries.push({
          name,
          path: `/${rel}`,
          kind: "directory",
          sizeBytes: 0,
          mimeType: null,
          lastModified: null,
        });
      }

      for (const obj of res.Contents ?? []) {
        if (!obj.Key || obj.Key === listPrefix || obj.Key.endsWith("/")) {
          continue;
        }
        const rel = this.stripPrefix(obj.Key);
        if (!rel) continue;
        const name = path.posix.basename(rel);
        entries.push({
          name,
          path: rel,
          kind: "file",
          sizeBytes: Number(obj.Size ?? 0),
          mimeType: guessMimeFromFilename(name),
          lastModified: obj.LastModified ? obj.LastModified.getTime() : null,
        });
      }

      continuationToken = res.IsTruncated ? res.NextContinuationToken : undefined;
      pages += 1;
    } while (continuationToken && pages < 5);

    entries.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === "directory" ? -1 : 1;
      return a.name.localeCompare(b.name, "zh-CN");
    });

    return entries;
  }

  async testConnection(): Promise<DriverTestResult> {
    const start = Date.now();
    try {
      try {
        await this.client.send(
          new HeadBucketCommand({
            Bucket: this.config.bucket,
          })
        );
      } catch {
        // Fallback for restricted bucket tokens that only permit scoped ListObjectsV2
        await this.client.send(
          new ListObjectsV2Command({
            Bucket: this.config.bucket,
            Prefix: this.prefix ? `${this.prefix}/` : undefined,
            MaxKeys: 1,
          })
        );
      }
      return {
        ok: true,
        message: `S3 存储桶 ${this.config.bucket} 连接正常`,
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
