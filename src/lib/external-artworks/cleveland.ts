import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";

const artworksUrl = "https://openaccess-api.clevelandart.org/api/artworks/";
const imageOrigin = "https://openaccess-cdn.clevelandart.org";
const fields = "id,title,creators,share_license_status,url,images";
const pageSize = 12;
const maxImageBytes = 4 * 1024 * 1024;

export const CLEVELAND_COLLECTION = "克利夫兰艺术博物馆";
export const MAX_EXTERNAL_ARTWORK_PAGE = 1000;

export class ExternalArtworkError extends Error {
  constructor(message: string, readonly status: number, readonly code: string) {
    super(message);
  }
}

function checkedUrl(value: string, origins: string[], pathPattern: RegExp): boolean {
  const url = URL.parse(value);
  return !!url && origins.includes(url.origin)
    && !url.username && !url.password && !url.search && !url.hash
    && pathPattern.test(url.pathname);
}

const originalUrl = z.string().refine((value) =>
  checkedUrl(value, ["https://clevelandart.org", "https://www.clevelandart.org"], /^\/art\/[^/]+\/?$/)
);
const imageUrl = z.string().refine((value) =>
  checkedUrl(value, [imageOrigin], /^\/[^/]+\/[^/]+_web\.jpg$/i)
);
const artworkSchema = z.object({
  id: z.number().int().positive(),
  title: z.string().trim().min(1),
  creators: z.array(z.object({ description: z.string().nullish() })).nullish(),
  share_license_status: z.literal("CC0"),
  url: originalUrl,
  images: z.object({ web: z.object({ url: imageUrl }) }),
}).transform((item) => ({
  id: item.id,
  title: item.title,
  creator: item.creators?.map(({ description }) => description?.trim()).filter(Boolean).join("、") || null,
  originalUrl: item.url,
  previewUrl: item.images.web.url,
}));

export const clevelandCreditSchema = z.object({
  collection: z.literal(CLEVELAND_COLLECTION),
  creator: z.string().nullable(),
  originalUrl,
  license: z.literal("CC0"),
  checkedAt: z.number().int().positive(),
});

const searchSchema = z.object({
  data: z.array(z.unknown()),
  info: z.object({ total: z.number().int().nonnegative() }),
});
const detailSchema = z.object({ data: z.unknown() });

function artworkUnavailable() {
  return new ExternalArtworkError("该作品不存在、已下架或没有可导入的 CC0 图片", 422, "ARTWORK_UNAVAILABLE");
}

async function request(url: string | URL, accept: string, isArtworkDetail = false) {
  const fetchWithTimeout = () => fetch(url, {
    cache: "no-store",
    redirect: "error",
    headers: { Accept: accept },
    signal: AbortSignal.timeout(10_000),
  });
  let response: Response;
  try {
    response = await fetchWithTimeout().catch(async () => {
      await delay(350);
      return fetchWithTimeout();
    });
  } catch {
    throw new ExternalArtworkError("博物馆服务暂时无法连接，请稍后重试", 502, "EXTERNAL_UNAVAILABLE");
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    if (response.status === 404 && isArtworkDetail) throw artworkUnavailable();
    if (response.status === 429) {
      throw new ExternalArtworkError("博物馆正在限制请求频率，请稍后重试", 429, "EXTERNAL_RATE_LIMIT");
    }
    throw new ExternalArtworkError("博物馆暂时无法提供该资源，请稍后重试", 502, "EXTERNAL_UNAVAILABLE");
  }
  return response;
}

async function readMetadata<T>(response: Response, schema: z.ZodType<T>): Promise<T> {
  try {
    return schema.parse(await response.json());
  } catch {
    throw new ExternalArtworkError("无法读取博物馆返回的数据", 502, "INVALID_EXTERNAL_RESPONSE");
  }
}

export async function searchClevelandArtworks(query: string, page: number) {
  const url = new URL(artworksUrl);
  url.search = new URLSearchParams({
    q: query,
    cc0: "1",
    has_image: "1",
    limit: String(pageSize),
    skip: String((page - 1) * pageSize),
    fields,
  }).toString();
  const { data, info } = await readMetadata(await request(url, "application/json"), searchSchema);
  return {
    items: data.flatMap((entry) => {
      const result = artworkSchema.safeParse(entry);
      return result.success ? [result.data] : [];
    }),
    page,
    hasNext: page < MAX_EXTERNAL_ARTWORK_PAGE && page * pageSize < info.total,
  };
}

export async function getClevelandArtwork(id: number) {
  const url = new URL(String(id), artworksUrl);
  url.searchParams.set("fields", fields);
  const res = await request(url, "application/json", true);
  const { data } = await readMetadata(res, detailSchema);
  const result = artworkSchema.safeParse(data);
  if (result.success && result.data.id === id) return result.data;
  throw artworkUnavailable();
}

export async function downloadClevelandImage(url: string): Promise<Buffer> {
  const response = await request(imageUrl.parse(url), "image/jpeg");
  if (!response.body) {
    throw new ExternalArtworkError("博物馆未返回图片", 502, "INVALID_EXTERNAL_IMAGE");
  }
  const contentType = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (contentType !== "image/jpeg" || Number(response.headers.get("content-length")) > maxImageBytes) {
    await response.body.cancel().catch(() => {});
    throw new ExternalArtworkError("仅支持 4 MB 以内的 JPEG 图片", 422, "INVALID_EXTERNAL_IMAGE");
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxImageBytes) {
        await reader.cancel().catch(() => {});
        throw new ExternalArtworkError("博物馆图片超过 4 MB", 422, "INVALID_EXTERNAL_IMAGE");
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof ExternalArtworkError) throw error;
    throw new ExternalArtworkError("图片下载中断，请稍后重试", 502, "EXTERNAL_UNAVAILABLE");
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, size);
}
