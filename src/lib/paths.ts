import fs from "node:fs";
import path from "node:path";

export function getDataDir(): string {
  return path.resolve(
    process.env.REFBOX_DATA_DIR || path.join(process.cwd(), "data")
  );
}

export function getDbPath(): string {
  if (process.env.REFBOX_DB_PATH) {
    return path.resolve(process.env.REFBOX_DB_PATH);
  }
  return path.join(getDataDir(), "refbox.db");
}

export function getUploadsDir(): string {
  return path.join(getDataDir(), "uploads");
}

export function getThumbsDir(): string {
  return path.join(getDataDir(), "thumbs");
}

export function getSecretKeyPath(): string {
  return path.join(getDataDir(), ".secret");
}

export function ensureDataDirs(): void {
  const dirs = [getDataDir(), getUploadsDir(), getThumbsDir()];
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
}

/**
 * Safely resolves a relative path inside a root directory, preventing path
 * traversal (`..`, null bytes, absolute path escape, or referencing root itself).
 * Returns null if the resulting path is outside rootDir.
 */
export function safeResolveUnder(
  rootDir: string,
  relPath: string
): string | null {
  if (!relPath || relPath.includes("\0")) {
    return null;
  }
  const normalizedRel = relPath.replace(/\\/g, "/");
  if (path.isAbsolute(normalizedRel) || normalizedRel.startsWith("/")) {
    return null;
  }
  const absRoot = path.resolve(rootDir);
  const resolved = path.resolve(absRoot, normalizedRel);
  const rootPrefix = absRoot.endsWith(path.sep)
    ? absRoot
    : absRoot + path.sep;
  if (!resolved.startsWith(rootPrefix)) {
    return null;
  }
  return resolved;
}
