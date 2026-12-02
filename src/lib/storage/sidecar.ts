import { and, eq, inArray, ne } from "drizzle-orm";
import { getDb } from "@/db";
import {
  mediaAssets,
  prompts,
  promptTags,
  storageSources,
  tags,
} from "@/db/schema";
import { parseExtraMediaIds } from "@/lib/prompts-service";
import { createDriverForSource, getStorageSourceRow } from "@/lib/storage/service";
import type { StorageDriver } from "@/lib/storage/types";
import {
  getTagsDetailsByNames,
  sanitizeTagMeta,
  type SidecarTagDetail,
} from "@/lib/tags-service";
import type { PromptSourceType, TagMeta, Visibility } from "@/types/api";

export interface SidecarMediaRef {
  remotePath: string;
  sha256: string | null;
  mimeType: string;
}

export interface RefBoxSidecarV1 {
  schemaVersion: 1;
  promptId: string;
  title: string;
  category: string;
  visibility: Visibility;
  promptZh: string;
  promptEn: string;
  negativePrompt: string;
  notes: string;
  modelHint: string | null;
  aspectRatio: string | null;
  tags: string[];
  tagDetails?: SidecarTagDetail[];
  isNsfw: boolean;
  isFeatured: boolean;
  sourceType: PromptSourceType;
  cover: SidecarMediaRef;
  extraMedia: SidecarMediaRef[];
  createdAt: number;
  updatedAt: number;
}

export function getSidecarPath(imageRemotePath: string): string {
  return `${imageRemotePath}.refbox.json`;
}

export function isRemoteSyncSourceType(type: string): boolean {
  return type === "WEBDAV" || type === "S3";
}

export function buildPromptSidecarPayload(
  promptId: string,
  coverOverride?: SidecarMediaRef
): RefBoxSidecarV1 | null {
  const db = getDb();
  const prompt = db
    .select()
    .from(prompts)
    .where(eq(prompts.id, promptId))
    .get();
  if (!prompt) return null;

  let cover: SidecarMediaRef | null = coverOverride ?? null;
  if (!cover && prompt.coverMediaId) {
    const coverAsset = db
      .select()
      .from(mediaAssets)
      .where(eq(mediaAssets.id, prompt.coverMediaId))
      .get();
    if (coverAsset) {
      cover = {
        remotePath: coverAsset.remotePath,
        sha256: coverAsset.sha256 ?? null,
        mimeType: coverAsset.mimeType,
      };
    }
  }
  if (!cover) return null;

  const tagRows = db
    .select({ name: tags.name })
    .from(promptTags)
    .innerJoin(tags, eq(promptTags.tagId, tags.id))
    .where(eq(promptTags.promptId, prompt.id))
    .all();
  const tagNames = tagRows.map((t) => t.name);
  const tagDetails = getTagsDetailsByNames(tagNames);

  const extraIds = parseExtraMediaIds(prompt.extraMediaIds);
  const extraAssets =
    extraIds.length > 0
      ? db
          .select()
          .from(mediaAssets)
          .where(inArray(mediaAssets.id, extraIds))
          .all()
      : [];
  const extraById = new Map(extraAssets.map((a) => [a.id, a]));
  const extraMedia: SidecarMediaRef[] = extraIds
    .map((id) => extraById.get(id))
    .filter((a): a is NonNullable<typeof a> => Boolean(a))
    .map((a) => ({
      remotePath: a.remotePath,
      sha256: a.sha256 ?? null,
      mimeType: a.mimeType,
    }));

  return {
    schemaVersion: 1,
    promptId: prompt.id,
    title: prompt.title,
    category: prompt.category,
    visibility: prompt.visibility,
    promptZh: prompt.promptZh,
    promptEn: prompt.promptEn,
    negativePrompt: prompt.negativePrompt,
    notes: prompt.notes,
    modelHint: prompt.modelHint ?? null,
    aspectRatio: prompt.aspectRatio ?? null,
    tags: tagNames,
    ...(tagDetails.length > 0 ? { tagDetails } : {}),
    isNsfw: Boolean(prompt.isNsfw),
    isFeatured: Boolean(prompt.isFeatured),
    sourceType: prompt.sourceType,
    cover,
    extraMedia,
    createdAt: prompt.createdAt,
    updatedAt: prompt.updatedAt,
  };
}

export async function syncPromptSidecar(promptId: string): Promise<void> {
  try {
    const db = getDb();
    const prompt = db
      .select()
      .from(prompts)
      .where(eq(prompts.id, promptId))
      .get();
    if (!prompt || !prompt.coverMediaId) return;

    const coverAsset = db
      .select()
      .from(mediaAssets)
      .where(eq(mediaAssets.id, prompt.coverMediaId))
      .get();
    if (!coverAsset) return;

    const sourceRow = getStorageSourceRow(coverAsset.storageSourceId);
    if (!sourceRow || !sourceRow.isEnabled || !isRemoteSyncSourceType(sourceRow.type)) {
      return;
    }

    const payload = buildPromptSidecarPayload(promptId, {
      remotePath: coverAsset.remotePath,
      sha256: coverAsset.sha256 ?? null,
      mimeType: coverAsset.mimeType,
    });
    if (!payload) return;

    const driver = await createDriverForSource(sourceRow);
    const sidecarPath = getSidecarPath(coverAsset.remotePath);
    await driver.putObject(
      sidecarPath,
      Buffer.from(JSON.stringify(payload, null, 2), "utf8"),
      "application/json"
    );
  } catch (err) {
    console.warn("[RefBox Sidecar Sync Warning]", {
      promptId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

export async function deletePromptSidecar(
  coverMediaId: string | null | undefined,
  excludePromptId?: string
): Promise<void> {
  if (!coverMediaId) return;
  try {
    const db = getDb();
    const otherRef = db
      .select({ id: prompts.id })
      .from(prompts)
      .where(
        excludePromptId
          ? and(
              eq(prompts.coverMediaId, coverMediaId),
              ne(prompts.id, excludePromptId)
            )
          : eq(prompts.coverMediaId, coverMediaId)
      )
      .limit(1)
      .get();
    if (otherRef) return;

    const coverAsset = db
      .select()
      .from(mediaAssets)
      .where(eq(mediaAssets.id, coverMediaId))
      .get();
    if (!coverAsset) return;

    const sourceRow = db
      .select()
      .from(storageSources)
      .where(eq(storageSources.id, coverAsset.storageSourceId))
      .get();
    if (!sourceRow || !sourceRow.isEnabled || !isRemoteSyncSourceType(sourceRow.type)) {
      return;
    }

    const driver = await createDriverForSource(sourceRow);
    await driver.deleteObject(getSidecarPath(coverAsset.remotePath));
  } catch (err) {
    console.warn("[RefBox Sidecar Delete Warning]", {
      coverMediaId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

function isRecord(val: unknown): val is Record<string, unknown> {
  return Boolean(val) && typeof val === "object" && !Array.isArray(val);
}

export async function readPromptSidecar(
  driver: StorageDriver,
  imageRemotePath: string
): Promise<RefBoxSidecarV1 | null> {
  try {
    const sidecarPath = getSidecarPath(imageRemotePath);
    const { data } = await driver.getObject(sidecarPath);
    const parsed: unknown = JSON.parse(data.toString("utf8"));
    if (!isRecord(parsed) || parsed.schemaVersion !== 1) {
      return null;
    }
    if (typeof parsed.title !== "string" || !parsed.title.trim()) {
      return null;
    }
    const vis = parsed.visibility;
    const visibility: Visibility =
      vis === "PUBLIC" || vis === "AUTH_ONLY" || vis === "PRIVATE"
        ? vis
        : "PRIVATE";

    const tagsArr = Array.isArray(parsed.tags)
      ? parsed.tags
          .filter((t): t is string => typeof t === "string")
          .map((t) => t.trim())
          .filter(Boolean)
          .slice(0, 20)
      : [];

    const tagDetails: SidecarTagDetail[] = Array.isArray(parsed.tagDetails)
      ? parsed.tagDetails
          .filter((d): d is Record<string, unknown> => isRecord(d))
          .filter((d) => typeof d.name === "string" && d.name.trim().length > 0)
          .slice(0, 20)
          .map((d) => ({
            name: String(d.name).trim(),
            ...(typeof d.namespace === "string" && d.namespace.trim()
              ? { namespace: d.namespace.trim().slice(0, 32) }
              : {}),
            ...(Array.isArray(d.aliases)
              ? {
                  aliases: d.aliases
                    .filter((a): a is string => typeof a === "string")
                    .map((a) => a.trim())
                    .filter(Boolean)
                    .slice(0, 30),
                }
              : {}),
            ...(isRecord(d.meta)
              ? { meta: sanitizeTagMeta(d.meta as TagMeta) }
              : {}),
          }))
      : [];

    const extraMedia = Array.isArray(parsed.extraMedia)
      ? parsed.extraMedia
          .filter((m): m is Record<string, unknown> => isRecord(m))
          .filter((m) => typeof m.remotePath === "string" && m.remotePath.length > 0)
          .map((m) => ({
            remotePath: String(m.remotePath),
            sha256: typeof m.sha256 === "string" ? m.sha256 : null,
            mimeType: typeof m.mimeType === "string" ? m.mimeType : "image/png",
          }))
      : [];

    const coverObj = isRecord(parsed.cover) ? parsed.cover : {};
    const now = Date.now();

    return {
      schemaVersion: 1,
      promptId: typeof parsed.promptId === "string" ? parsed.promptId : "",
      title: parsed.title.trim().slice(0, 120),
      category:
        typeof parsed.category === "string" && parsed.category.trim()
          ? parsed.category.trim().slice(0, 40)
          : "FULL",
      visibility,
      promptZh: typeof parsed.promptZh === "string" ? parsed.promptZh : "",
      promptEn: typeof parsed.promptEn === "string" ? parsed.promptEn : "",
      negativePrompt:
        typeof parsed.negativePrompt === "string" ? parsed.negativePrompt : "",
      notes: typeof parsed.notes === "string" ? parsed.notes : "",
      modelHint:
        typeof parsed.modelHint === "string" && parsed.modelHint.trim()
          ? parsed.modelHint.trim()
          : null,
      aspectRatio:
        typeof parsed.aspectRatio === "string" && parsed.aspectRatio.trim()
          ? parsed.aspectRatio.trim()
          : null,
      tags: tagsArr,
      ...(tagDetails.length > 0 ? { tagDetails } : {}),
      isNsfw: Boolean(parsed.isNsfw),
      isFeatured: Boolean(parsed.isFeatured),
      sourceType:
        parsed.sourceType === "MANUAL" ||
        parsed.sourceType === "WEBDAV_IMPORT" ||
        parsed.sourceType === "EXTERNAL_IMPORT" ||
        parsed.sourceType === "GENERATED" ||
        parsed.sourceType === "API"
          ? parsed.sourceType
          : "WEBDAV_IMPORT",
      cover: {
        remotePath:
          typeof coverObj.remotePath === "string"
            ? coverObj.remotePath
            : imageRemotePath,
        sha256: typeof coverObj.sha256 === "string" ? coverObj.sha256 : null,
        mimeType:
          typeof coverObj.mimeType === "string"
            ? coverObj.mimeType
            : "image/png",
      },
      extraMedia,
      createdAt:
        typeof parsed.createdAt === "number" && Number.isFinite(parsed.createdAt)
          ? parsed.createdAt
          : now,
      updatedAt:
        typeof parsed.updatedAt === "number" && Number.isFinite(parsed.updatedAt)
          ? parsed.updatedAt
          : now,
    };
  } catch {
    return null;
  }
}
