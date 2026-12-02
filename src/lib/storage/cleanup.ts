import fs from "node:fs";
import path from "node:path";
import { eq, inArray, or, sql } from "drizzle-orm";
import { getDb } from "@/db";
import {
  batchImportItems,
  collections,
  generationJobs,
  mediaAssets,
  prompts,
} from "@/db/schema";
import { getThumbsDir, safeResolveUnder } from "@/lib/paths";
import {
  createDriverForSource,
  getStorageSourceRow,
} from "@/lib/storage/service";

export interface OrphanMediaItem {
  id: string;
  storageSourceId: string;
  remotePath: string;
  thumbPath: string | null;
  mimeType: string;
  sizeBytes: number;
  ownerId: string | null;
  createdAt: number;
}

export interface OrphanScanResult {
  orphanMedia: OrphanMediaItem[];
  orphanThumbFiles: string[];
  reclaimableMediaBytes: number;
  reclaimableThumbBytes: number;
}

export interface OrphanCleanupResult {
  deletedMediaCount: number;
  deletedThumbFilesCount: number;
  reclaimedBytes: number;
  errors: string[];
}

export function isMediaReferenced(mediaId: string): boolean {
  const db = getDb();

  const promptRef = db
    .select({ id: prompts.id })
    .from(prompts)
    .where(
      or(
        eq(prompts.coverMediaId, mediaId),
        sql`(
          ${prompts.extraMediaIds} != '[]'
          AND json_valid(${prompts.extraMediaIds}) = 1
          AND EXISTS (
            SELECT 1 FROM json_each(${prompts.extraMediaIds})
            WHERE json_each.value = ${mediaId}
          )
        )`
      )
    )
    .limit(1)
    .get();
  if (promptRef) return true;

  const colRef = db
    .select({ id: collections.id })
    .from(collections)
    .where(eq(collections.coverMediaId, mediaId))
    .limit(1)
    .get();
  if (colRef) return true;

  const jobRef = db
    .select({ id: generationJobs.id })
    .from(generationJobs)
    .where(
      or(
        eq(generationJobs.subjectMediaId, mediaId),
        eq(generationJobs.poseMediaId, mediaId),
        eq(generationJobs.outfitMediaId, mediaId),
        eq(generationJobs.sourceMediaId, mediaId),
        eq(generationJobs.outputMediaId, mediaId)
      )
    )
    .limit(1)
    .get();
  if (jobRef) return true;

  const batchRef = db
    .select({ id: batchImportItems.id })
    .from(batchImportItems)
    .where(eq(batchImportItems.mediaId, mediaId))
    .limit(1)
    .get();
  if (batchRef) return true;

  return false;
}

export function collectReferencedMediaIdSet(): Set<string> {
  const db = getDb();
  const referenced = new Set<string>();

  const promptRows = db
    .select({
      coverMediaId: prompts.coverMediaId,
      extraMediaIds: prompts.extraMediaIds,
    })
    .from(prompts)
    .all();
  for (const p of promptRows) {
    if (p.coverMediaId) referenced.add(p.coverMediaId);
    if (p.extraMediaIds && p.extraMediaIds !== "[]") {
      try {
        const arr = JSON.parse(p.extraMediaIds) as unknown;
        if (Array.isArray(arr)) {
          for (const id of arr) {
            if (typeof id === "string" && id) referenced.add(id);
          }
        }
      } catch {
        /* ignore */
      }
    }
  }

  for (const c of db
    .select({ coverMediaId: collections.coverMediaId })
    .from(collections)
    .all()) {
    if (c.coverMediaId) referenced.add(c.coverMediaId);
  }

  for (const j of db
    .select({
      subjectMediaId: generationJobs.subjectMediaId,
      poseMediaId: generationJobs.poseMediaId,
      outfitMediaId: generationJobs.outfitMediaId,
      sourceMediaId: generationJobs.sourceMediaId,
      outputMediaId: generationJobs.outputMediaId,
    })
    .from(generationJobs)
    .all()) {
    if (j.subjectMediaId) referenced.add(j.subjectMediaId);
    if (j.poseMediaId) referenced.add(j.poseMediaId);
    if (j.outfitMediaId) referenced.add(j.outfitMediaId);
    if (j.sourceMediaId) referenced.add(j.sourceMediaId);
    if (j.outputMediaId) referenced.add(j.outputMediaId);
  }

  for (const b of db
    .select({ mediaId: batchImportItems.mediaId })
    .from(batchImportItems)
    .all()) {
    if (b.mediaId) referenced.add(b.mediaId);
  }

  return referenced;
}

function removeLocalThumbFile(thumbRelPath: string | null): number {
  if (!thumbRelPath) return 0;
  const thumbsDir = getThumbsDir();
  const abs = safeResolveUnder(thumbsDir, thumbRelPath);
  if (!abs) return 0;
  try {
    const stat = fs.statSync(abs);
    fs.unlinkSync(abs);
    return stat.size;
  } catch {
    return 0;
  }
}

export async function deleteMediaAssetIfUnreferenced(
  mediaId: string
): Promise<boolean> {
  if (!mediaId || isMediaReferenced(mediaId)) {
    return false;
  }

  const db = getDb();
  const asset = db
    .select()
    .from(mediaAssets)
    .where(eq(mediaAssets.id, mediaId))
    .get();
  if (!asset) return false;

  // Delete DB row first so concurrent references cannot bind while deleting files
  db.delete(mediaAssets).where(eq(mediaAssets.id, mediaId)).run();
  removeLocalThumbFile(asset.thumbPath);

  const source = getStorageSourceRow(asset.storageSourceId);
  if (source) {
    try {
      const driver = await createDriverForSource(source);
      await driver.deleteObject(asset.remotePath);
    } catch {
      // Best-effort remote deletion (ignore missing file or transient remote failure)
    }
  }
  return true;
}

function walkFiles(dir: string, rootDir: string, out: string[]): void {
  if (!fs.existsSync(dir)) return;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(abs, rootDir, out);
    } else if (entry.isFile()) {
      out.push(path.relative(rootDir, abs).split(path.sep).join("/"));
    }
  }
}

export function scanOrphanMedia(): OrphanScanResult {
  const db = getDb();
  const referenced = collectReferencedMediaIdSet();
  const allAssets = db.select().from(mediaAssets).all();

  const orphanMedia: OrphanMediaItem[] = [];
  const activeThumbPaths = new Set<string>();
  let reclaimableMediaBytes = 0;

  for (const a of allAssets) {
    if (!referenced.has(a.id)) {
      orphanMedia.push({
        id: a.id,
        storageSourceId: a.storageSourceId,
        remotePath: a.remotePath,
        thumbPath: a.thumbPath,
        mimeType: a.mimeType,
        sizeBytes: a.sizeBytes,
        ownerId: a.ownerId,
        createdAt: a.createdAt,
      });
      reclaimableMediaBytes += a.sizeBytes;
    } else if (a.thumbPath) {
      activeThumbPaths.add(a.thumbPath.replace(/^\/+/, ""));
    }
  }

  const thumbsDir = getThumbsDir();
  const diskThumbs: string[] = [];
  walkFiles(thumbsDir, thumbsDir, diskThumbs);

  const orphanThumbFiles: string[] = [];
  let reclaimableThumbBytes = 0;
  for (const rel of diskThumbs) {
    if (!activeThumbPaths.has(rel)) {
      orphanThumbFiles.push(rel);
      const abs = safeResolveUnder(thumbsDir, rel);
      if (abs) {
        try {
          reclaimableThumbBytes += fs.statSync(abs).size;
        } catch {
          /* ignore */
        }
      }
    }
  }

  return {
    orphanMedia,
    orphanThumbFiles,
    reclaimableMediaBytes,
    reclaimableThumbBytes,
  };
}

export async function cleanupOrphanMedia(
  targetMediaIds?: string[]
): Promise<OrphanCleanupResult> {
  const scan = scanOrphanMedia();
  const filterSet =
    targetMediaIds && targetMediaIds.length > 0
      ? new Set(targetMediaIds)
      : null;

  const toDelete = filterSet
    ? scan.orphanMedia.filter((m) => filterSet.has(m.id))
    : scan.orphanMedia;

  const db = getDb();
  let deletedMediaCount = 0;
  let deletedThumbFilesCount = 0;
  let reclaimedBytes = 0;
  const errors: string[] = [];

  // Re-verify reference before deleting
  const ids = toDelete.map((m) => m.id);
  const assetsById = new Map(
    ids.length > 0
      ? db
          .select()
          .from(mediaAssets)
          .where(inArray(mediaAssets.id, ids))
          .all()
          .map((a) => [a.id, a])
      : []
  );

  for (const item of toDelete) {
    const asset = assetsById.get(item.id);
    if (!asset || isMediaReferenced(asset.id)) continue;
    try {
      db.delete(mediaAssets).where(eq(mediaAssets.id, asset.id)).run();
      reclaimedBytes += asset.sizeBytes;
      deletedMediaCount += 1;

      const thumbFreed = removeLocalThumbFile(asset.thumbPath);
      if (thumbFreed > 0) {
        reclaimedBytes += thumbFreed;
        deletedThumbFilesCount += 1;
      }

      const source = getStorageSourceRow(asset.storageSourceId);
      if (source) {
        try {
          const driver = await createDriverForSource(source);
          await driver.deleteObject(asset.remotePath);
        } catch (err) {
          errors.push(
            `${asset.remotePath}: ${err instanceof Error ? err.message : String(err)}`
          );
        }
      }
    } catch (err) {
      errors.push(
        `${asset.id}: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  if (!filterSet) {
    const postScan = scanOrphanMedia();
    for (const rel of postScan.orphanThumbFiles) {
      const freed = removeLocalThumbFile(rel);
      if (freed > 0) {
        reclaimedBytes += freed;
        deletedThumbFilesCount += 1;
      }
    }
  }

  return {
    deletedMediaCount,
    deletedThumbFilesCount,
    reclaimedBytes,
    errors,
  };
}
