import fs from "node:fs";
import path from "node:path";
import { ensureDataDirs, getUploadsDir, safeResolveUnder } from "@/lib/paths";
import { openLocalFile } from "./open-local-file";
import {
  formatStorageError,
  guessMimeFromFilename,
  normalizeSafeDirPath,
  normalizeSafeRelativePath,
} from "./path-utils";
import type {
  DriverListEntry,
  DriverTestResult,
  LocalStorageConfig,
  RemoteFileStat,
  StorageDriver,
  StorageReadStream,
} from "./types";

export class LocalStorageDriver implements StorageDriver {
  readonly type = "LOCAL" as const;
  private readonly rootDir: string;

  constructor(_config: LocalStorageConfig) {
    ensureDataDirs();
    this.rootDir = getUploadsDir();
  }

  private resolveSafe(remotePath: string): string {
    const norm = normalizeSafeRelativePath(remotePath);
    if (!norm) {
      throw new Error("非法的本地文件路径");
    }
    const resolved = safeResolveUnder(this.rootDir, norm);
    if (!resolved) {
      throw new Error("检测到非法路径穿越");
    }
    return resolved;
  }

  async putObject(remotePath: string, data: Buffer): Promise<void> {
    const target = this.resolveSafe(remotePath);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, data);
  }

  async getObject(
    remotePath: string
  ): Promise<{ data: Buffer; contentType: string | null }> {
    const target = this.resolveSafe(remotePath);
    if (!fs.existsSync(target)) {
      const err = new Error("本地媒体文件不存在") as NodeJS.ErrnoException;
      err.code = "ENOENT";
      throw err;
    }
    const data = fs.readFileSync(target);
    return {
      data,
      contentType: guessMimeFromFilename(remotePath),
    };
  }

  async openObject(remotePath: string, signal?: AbortSignal): Promise<StorageReadStream> {
    const file = await openLocalFile(this.resolveSafe(remotePath), signal);
    return { ...file, contentType: guessMimeFromFilename(remotePath) };
  }

  async deleteObject(remotePath: string): Promise<void> {
    const target = this.resolveSafe(remotePath);
    if (fs.existsSync(target)) {
      fs.unlinkSync(target);
    }
  }

  async statObject(remotePath: string): Promise<RemoteFileStat | null> {
    const target = this.resolveSafe(remotePath);
    if (!fs.existsSync(target)) return null;
    const stat = fs.statSync(target);
    if (!stat.isFile()) return null;
    return {
      sizeBytes: stat.size,
      mimeType: guessMimeFromFilename(remotePath),
      lastModified: Math.floor(stat.mtimeMs),
    };
  }

  async listDirectory(dirPath: string): Promise<DriverListEntry[]> {
    const normDir = normalizeSafeDirPath(dirPath);
    if (!normDir) {
      throw new Error("非法的目录路径");
    }
    const rel = normDir === "/" ? "" : normDir.slice(1);
    const targetDir = rel ? safeResolveUnder(this.rootDir, rel) : this.rootDir;
    if (!targetDir) {
      throw new Error("检测到非法目录路径穿越");
    }
    if (!fs.existsSync(targetDir)) {
      return [];
    }

    const dirents = fs.readdirSync(targetDir, { withFileTypes: true });
    const entries: DriverListEntry[] = [];

    for (const d of dirents) {
      if (d.name.startsWith(".")) continue;
      const fullPath = path.join(targetDir, d.name);
      const childRel = rel ? `${rel}/${d.name}` : d.name;

      if (d.isDirectory()) {
        const st = fs.statSync(fullPath);
        entries.push({
          name: d.name,
          path: `/${childRel}`,
          kind: "directory",
          sizeBytes: 0,
          mimeType: null,
          lastModified: Math.floor(st.mtimeMs),
        });
      } else if (d.isFile()) {
        const st = fs.statSync(fullPath);
        entries.push({
          name: d.name,
          path: childRel,
          kind: "file",
          sizeBytes: st.size,
          mimeType: guessMimeFromFilename(d.name),
          lastModified: Math.floor(st.mtimeMs),
        });
      }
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
      ensureDataDirs();
      fs.accessSync(this.rootDir, fs.constants.R_OK | fs.constants.W_OK);
      return {
        ok: true,
        message: `本地目录可正常读写 (${this.rootDir})`,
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
