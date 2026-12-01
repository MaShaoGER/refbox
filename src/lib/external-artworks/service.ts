import { eq, inArray } from "drizzle-orm";
import sharp from "sharp";
import { getDb, getSqlite } from "@/db";
import { mediaAssets, prompts } from "@/db/schema";
import { listCategories, resolveCategory } from "@/lib/categories";
import { generateId, sha256Hex } from "@/lib/crypto";
import { withOperationLimit } from "@/lib/http";
import {
  buildAndCacheThumbnail,
  createDriverForSource,
  getStorageSourceRow,
  MAX_IMAGE_PIXELS,
} from "@/lib/storage/service";
import type { ExternalArtworkCredit, ExternalArtworkSearchResponse } from "@/types/api";
import {
  CLEVELAND_COLLECTION,
  downloadClevelandImage,
  ExternalArtworkError,
  getClevelandArtwork,
  searchClevelandArtworks,
} from "./cleveland";

function externalKey(id: number) {
  return `cleveland:${id}`;
}

export async function searchExternalArtworks(query: string, page: number): Promise<ExternalArtworkSearchResponse> {
  const result = await searchClevelandArtworks(query, page);
  const matches = result.items.length === 0 ? [] : getDb()
    .select({ id: prompts.id, key: prompts.externalSourceKey })
    .from(prompts)
    .where(inArray(prompts.externalSourceKey, result.items.map(({ id }) => externalKey(id))))
    .all();
  const imported = new Map(matches.map(({ id, key }) => [key, id]));
  return {
    ...result,
    items: result.items.map((item) => ({
      ...item,
      importedPromptId: imported.get(externalKey(item.id)) ?? null,
    })),
  };
}

export async function importExternalArtwork(params: {
  artworkId: number;
  storageSourceId: string;
  category: string;
  actorId: string;
}) {
  return withOperationLimit("import", async () => {
    const db = getDb();
    const key = externalKey(params.artworkId);
    const findExisting = () => db.select({ id: prompts.id }).from(prompts)
      .where(eq(prompts.externalSourceKey, key)).get();
    const existing = findExisting();
    if (existing) return { promptId: existing.id, status: "EXISTS" as const };

    const source = getStorageSourceRow(params.storageSourceId);
    if (!source?.isEnabled) {
      throw new ExternalArtworkError("目标存储源不存在或未启用", 400, "INVALID_STORAGE_SOURCE");
    }
    const getCategory = () => {
      const key = resolveCategory(params.category);
      if (!listCategories(true).some((category) => category.key === key)) {
        throw new ExternalArtworkError("目标分类不存在，请重新选择", 400, "INVALID_CATEGORY");
      }
      return key;
    };
    getCategory();

    const artwork = await getClevelandArtwork(params.artworkId);
    const bytes = await downloadClevelandImage(artwork.previewUrl);
    const image = sharp(bytes, { limitInputPixels: MAX_IMAGE_PIXELS });
    const metadata = await image.metadata().catch(() => null);
    if (metadata?.format !== "jpeg" || !metadata.width || !metadata.height
      || metadata.width * metadata.height > MAX_IMAGE_PIXELS) {
      throw new ExternalArtworkError("博物馆图片格式无效或像素过大", 422, "INVALID_EXTERNAL_IMAGE");
    }
    // Decode the selected JPEG before persisting it so a truncated file cannot become a reference.
    try {
      await image.stats();
    } catch {
      throw new ExternalArtworkError("博物馆图片损坏，请重新下载", 422, "INVALID_EXTERNAL_IMAGE");
    }

    const promptId = generateId();
    const mediaId = generateId();
    const remotePath = `external/cleveland/${mediaId}.jpg`;
    const createdAt = Date.now();
    const credit: ExternalArtworkCredit = {
      collection: CLEVELAND_COLLECTION,
      creator: artwork.creator,
      originalUrl: artwork.originalUrl,
      license: "CC0",
      checkedAt: createdAt,
    };
    const asset = {
      id: mediaId,
      storageSourceId: source.id,
      remotePath,
      thumbPath: null,
      mimeType: "image/jpeg",
      sizeBytes: bytes.length,
      width: metadata.width,
      height: metadata.height,
      sha256: sha256Hex(bytes),
      visibility: "PRIVATE" as const,
      ownerId: params.actorId,
      createdAt,
    };
    const driver = await createDriverForSource(source).catch(() => {
      throw new ExternalArtworkError("无法连接目标存储源", 502, "STORAGE_UPLOAD_FAILED");
    });
    const cleanup = async () => {
      try {
        await driver.deleteObject(remotePath);
      } catch (error) {
        console.error("[RefBox] External artwork cleanup failed", { storageSourceId: source.id, remotePath, error });
      }
    };
    try {
      await driver.putObject(remotePath, bytes, asset.mimeType);
    } catch {
      await cleanup();
      throw new ExternalArtworkError("写入目标存储失败，请检查存储源后重试", 502, "STORAGE_UPLOAD_FAILED");
    }

    try {
      getSqlite().transaction(() => {
        const currentSource = getStorageSourceRow(source.id);
        if (!currentSource?.isEnabled || currentSource.configEncrypted !== source.configEncrypted) {
          throw new ExternalArtworkError("目标存储源已变化，请重新选择", 409, "STORAGE_SOURCE_CHANGED");
        }
        const category = getCategory();
        db.insert(mediaAssets).values(asset).run();
        db.insert(prompts).values({
          id: promptId,
          title: artwork.title.slice(0, 120).trimEnd(),
          category,
          visibility: "PRIVATE",
          coverMediaId: mediaId,
          authorId: params.actorId,
          sourceType: "EXTERNAL_IMPORT",
          externalSourceKey: key,
          sourceMeta: JSON.stringify(credit),
          createdAt,
          updatedAt: createdAt,
        }).run();
      }).immediate();
    } catch (error) {
      await cleanup();
      const existing = findExisting();
      if (existing) return { promptId: existing.id, status: "EXISTS" as const };
      throw error;
    }

    await buildAndCacheThumbnail(asset, bytes).catch((error) => {
      console.warn("[RefBox] External artwork thumbnail will be retried on access", { mediaId, error });
    });
    return { promptId, status: "IMPORTED" as const };
  });
}
