import path from "node:path";

const IMAGE_EXT_TO_MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

export const SUPPORTED_IMAGE_EXTENSIONS = Object.keys(IMAGE_EXT_TO_MIME);

/**
 * Normalizes a relative object path inside a storage source.
 * Rejects path traversal (".."), null bytes, or empty paths.
 * Returns a clean POSIX path with NO leading or trailing slash (e.g. "2026/11/abc.webp").
 */
export function normalizeSafeRelativePath(raw: string): string | null {
  if (!raw || raw.includes("\0")) return null;
  const cleaned = raw.replace(/\\/g, "/").trim();
  const segments = cleaned.split("/").filter((s) => s.length > 0 && s !== ".");
  if (segments.length === 0) return null;
  for (const seg of segments) {
    if (seg === ".." || seg.includes("..") && seg === "..") {
      return null;
    }
  }
  return segments.join("/");
}

/**
 * Normalizes a directory path for browsing (always starts with "/", never has "..").
 * Root is "/". Non-root has no trailing slash, e.g. "/portraits/street".
 */
export function normalizeSafeDirPath(raw: string | null | undefined): string | null {
  if (!raw || raw.trim() === "" || raw.trim() === "/") return "/";
  if (raw.includes("\0")) return null;
  const cleaned = raw.replace(/\\/g, "/").trim();
  const segments = cleaned.split("/").filter((s) => s.length > 0 && s !== ".");
  for (const seg of segments) {
    if (seg === "..") return null;
  }
  if (segments.length === 0) return "/";
  return "/" + segments.join("/");
}

/**
 * Normalizes an optional prefix / basePath for S3 or WebDAV.
 * Returns "" for root, or "a/b" without leading/trailing slashes.
 */
export function normalizePrefix(raw: string | null | undefined): string {
  if (!raw) return "";
  const cleaned = raw.replace(/\\/g, "/").trim();
  const segments = cleaned
    .split("/")
    .filter((s) => s.length > 0 && s !== "." && s !== "..");
  return segments.join("/");
}

/**
 * Joins a normalized prefix ("a/b" or "") with a relative path ("c/d.png").
 */
export function joinPrefixAndPath(prefix: string, relPath: string): string {
  const normPrefix = normalizePrefix(prefix);
  const normRel = normalizeSafeRelativePath(relPath);
  if (!normRel) {
    throw new Error("非法的远端文件路径");
  }
  return normPrefix ? `${normPrefix}/${normRel}` : normRel;
}

/**
 * Computes parent directory for a normalized browse dirPath ("/a/b" -> "/a", "/" -> null).
 */
export function getParentDirPath(dirPath: string): string | null {
  if (!dirPath || dirPath === "/") return null;
  const segments = dirPath.split("/").filter(Boolean);
  if (segments.length <= 1) return "/";
  return "/" + segments.slice(0, -1).join("/");
}

export function guessMimeFromFilename(filename: string): string | null {
  const ext = path.posix.extname(filename).toLowerCase();
  return IMAGE_EXT_TO_MIME[ext] ?? null;
}

export function isSupportedImageFilename(filename: string): boolean {
  return guessMimeFromFilename(filename) !== null;
}

export function isGeneratedMediaPath(rawPath: string): boolean {
  const norm = normalizeSafeRelativePath(rawPath);
  if (!norm) return false;
  return norm.split("/")[0]?.toLowerCase() === "generated";
}

export function deriveTitleFromFilename(remotePath: string): string {
  const base = path.posix.basename(remotePath);
  const ext = path.posix.extname(base);
  const stem = ext ? base.slice(0, -ext.length) : base;
  const readable = stem
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return (readable || base || "未命名参考图").slice(0, 120);
}

export function formatStorageError(err: unknown): string {
  if (!err) return "未知存储错误";
  if (err instanceof Error) {
    const anyErr = err as Error & {
      status?: number;
      code?: string;
      $metadata?: { httpStatusCode?: number };
    };
    const status = anyErr.status ?? anyErr.$metadata?.httpStatusCode;
    const code = anyErr.code ? `[${anyErr.code}] ` : "";
    const statusPart = status ? `(HTTP ${status}) ` : "";
    return `${code}${statusPart}${anyErr.message}`.trim();
  }
  return String(err);
}
