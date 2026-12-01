import { and, eq, gt, lte } from "drizzle-orm";
import { fetch } from "undici";
import { z } from "zod";
import { getDb } from "@/db";
import { pixabaySearchCache, siteSettings } from "@/db/schema";
import { decryptSecret, encryptSecret, sha256Hex } from "@/lib/crypto";
import { withOperationLimit } from "@/lib/http";
import type { PixabayConfigStatus, PixabaySearchResponse } from "@/types/api";

const endpoint = "https://pixabay.com/api/";
const pageSize = 20;
const cacheDurationMs = 24 * 60 * 60 * 1000;
const keySetting = "pixabay_api_key_encrypted";
export const MAX_PIXABAY_SEARCH_PAGE = 100;

const pending = new Map<string, Promise<PixabaySearchResponse>>();

export class PixabayError extends Error {
  constructor(message: string, readonly status: number, readonly code: string) {
    super(message);
  }
}

function isPixabayUrl(value: string, origins: string[]): boolean {
  const url = URL.parse(value);
  return !!url && origins.includes(url.origin) && url.pathname !== "/"
    && !url.username && !url.password && !url.search && !url.hash;
}

const hitSchema = z.object({
  id: z.number().int().positive(),
  tags: z.string(),
  user: z.string(),
  pageURL: z.string().refine((value) => isPixabayUrl(value, ["https://pixabay.com", "https://www.pixabay.com"])),
  previewURL: z.string().refine((value) => isPixabayUrl(value, ["https://cdn.pixabay.com"])),
});

const upstreamSchema = z.object({
  totalHits: z.number().int().nonnegative(),
  hits: z.array(z.unknown()).max(pageSize),
});

function keyFromEnvironment() {
  return process.env.REFBOX_PIXABAY_API_KEY?.trim();
}

function encryptedKeyFromSettings() {
  return getDb().select({ value: siteSettings.value }).from(siteSettings)
    .where(eq(siteSettings.key, keySetting)).get()?.value;
}

export function getPixabayConfig(): PixabayConfigStatus {
  const source = encryptedKeyFromSettings() ? "PANEL" : keyFromEnvironment() ? "ENV" : null;
  return { configured: source !== null, source };
}

export function savePixabayKey(input: unknown): PixabayConfigStatus {
  const key = typeof input === "string" ? input.trim() : "";
  if (!key || key.length > 256 || /\s/.test(key)) {
    throw new PixabayError("请输入有效的 Pixabay API Key", 400, "PIXABAY_INVALID_KEY");
  }
  const value = encryptSecret(key);
  const updatedAt = Date.now();
  getDb().insert(siteSettings).values({ key: keySetting, value, updatedAt })
    .onConflictDoUpdate({ target: siteSettings.key, set: { value, updatedAt } }).run();
  return { configured: true, source: "PANEL" };
}

function pixabayKey() {
  const encrypted = encryptedKeyFromSettings();
  if (!encrypted) return keyFromEnvironment();
  try {
    return decryptSecret(encrypted);
  } catch {
    throw new PixabayError("无法读取已保存的 Pixabay Key，请在面板重新设置", 503, "PIXABAY_KEY_UNREADABLE");
  }
}

async function requestPhotos(params: URLSearchParams, key: string, page: number): Promise<PixabaySearchResponse> {
  const url = new URL(endpoint);
  url.search = params.toString();
  url.searchParams.set("key", key);

  // Use undici directly so the API URL and its key stay outside Next.js fetch tracing.
  let response: Awaited<ReturnType<typeof fetch>>;
  try {
    response = await fetch(url, {
      headers: { Accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new PixabayError("暂时无法连接 Pixabay，请稍后重试", 502, "PIXABAY_UNAVAILABLE");
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    if ([400, 401, 403].includes(response.status)) {
      throw new PixabayError("Pixabay 拒绝了请求，请检查服务端 API Key", 502, "PIXABAY_REQUEST_REJECTED");
    }
    if (response.status === 429) {
      throw new PixabayError("已达到 Pixabay 请求限额，请稍后重试", 429, "PIXABAY_RATE_LIMIT");
    }
    throw new PixabayError("Pixabay 暂时无法提供搜索结果，请稍后重试", 502, "PIXABAY_UNAVAILABLE");
  }

  const parsed = upstreamSchema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) {
    throw new PixabayError("无法读取 Pixabay 返回的搜索结果", 502, "PIXABAY_INVALID_RESPONSE");
  }
  const seen = new Set<number>();
  const items = parsed.data.hits.flatMap((hit) => {
    const result = hitSchema.safeParse(hit);
    if (!result.success || seen.has(result.data.id)) return [];
    const { id, tags, user, pageURL, previewURL } = result.data;
    seen.add(id);
    return [{ id, tags, creator: user, originalUrl: pageURL, previewUrl: previewURL }];
  });
  return {
    items,
    page,
    hasNext: page < MAX_PIXABAY_SEARCH_PAGE && page * pageSize < parsed.data.totalHits,
  };
}

export async function searchPixabay(query: string, page: number): Promise<PixabaySearchResponse> {
  const key = pixabayKey();
  if (!key) {
    throw new PixabayError("请先在面板配置 Pixabay API Key", 503, "PIXABAY_NOT_CONFIGURED");
  }
  const q = query.trim().replace(/\s+/g, " ");
  const params = new URLSearchParams({
    q,
    lang: /\p{Script=Han}/u.test(q) ? "zh" : "en",
    image_type: "photo",
    safesearch: "true",
    per_page: String(pageSize),
    page: String(page),
  });
  const queryKey = sha256Hex(params.toString());
  const db = getDb();
  const cached = db.select({ responseJson: pixabaySearchCache.responseJson })
    .from(pixabaySearchCache)
    .where(and(eq(pixabaySearchCache.queryKey, queryKey), gt(pixabaySearchCache.expiresAt, Date.now())))
    .get();
  if (cached) return JSON.parse(cached.responseJson) as PixabaySearchResponse;

  const inFlight = pending.get(queryKey);
  if (inFlight) return inFlight;

  const task = withOperationLimit("pixabaySearch", async () => {
    const result = await requestPhotos(params, key, page);
    const now = Date.now();
    const entry = { queryKey, responseJson: JSON.stringify(result), expiresAt: now + cacheDurationMs };
    db.transaction((transaction) => {
      transaction.delete(pixabaySearchCache).where(lte(pixabaySearchCache.expiresAt, now)).run();
      transaction.insert(pixabaySearchCache).values(entry).onConflictDoNothing().run();
    });
    return result;
  }).finally(() => pending.delete(queryKey));
  pending.set(queryKey, task);
  return task;
}
