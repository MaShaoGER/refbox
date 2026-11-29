import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { mediaAssets, prompts } from "@/db/schema";
import { sha256Hex } from "@/lib/crypto";
import { ensureDataDirs, getThumbsDir, getUploadsDir, safeResolveUnder } from "@/lib/paths";

interface DemoSourceMeta {
  demoSeed?: boolean;
  code?: string;
}

function parseDemoMeta(raw: string | null): DemoSourceMeta | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as DemoSourceMeta;
    if (parsed && parsed.demoSeed === true && typeof parsed.code === "string") {
      return parsed;
    }
  } catch {
    // ignore malformed json
  }
  return null;
}

async function main(): Promise<void> {
  ensureDataDirs();
  const db = getDb();
  const seedDir = path.join(process.cwd(), "assets", "demo-seed");

  const rows = db
    .select({
      promptId: prompts.id,
      title: prompts.title,
      sourceMeta: prompts.sourceMeta,
      mediaId: mediaAssets.id,
      remotePath: mediaAssets.remotePath,
      thumbPath: mediaAssets.thumbPath,
    })
    .from(prompts)
    .innerJoin(mediaAssets, eq(prompts.coverMediaId, mediaAssets.id))
    .all();

  let updated = 0;
  let skipped = 0;

  for (const row of rows) {
    const meta = parseDemoMeta(row.sourceMeta);
    if (!meta?.code) continue;

    const seedFile = path.join(seedDir, `${meta.code}.webp`);
    if (!fs.existsSync(seedFile)) {
      console.warn(`[skip] Missing seed image for code ${meta.code}: ${seedFile}`);
      skipped++;
      continue;
    }

    const origAbs = safeResolveUnder(getUploadsDir(), row.remotePath);
    if (!origAbs) {
      console.warn(`[skip] Invalid remotePath for ${row.mediaId}: ${row.remotePath}`);
      skipped++;
      continue;
    }

    const thumbRel = row.thumbPath || `demo/${meta.code}-${row.mediaId.slice(0, 8)}-thumb.webp`;
    const thumbAbs = safeResolveUnder(getThumbsDir(), thumbRel);
    if (!thumbAbs) {
      console.warn(`[skip] Invalid thumbPath for ${row.mediaId}: ${thumbRel}`);
      skipped++;
      continue;
    }

    const origBuffer = fs.readFileSync(seedFile);
    const imgMeta = await sharp(origBuffer).metadata();
    const thumbBuffer = await sharp(origBuffer)
      .rotate()
      .resize({ width: 640, withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer();

    fs.mkdirSync(path.dirname(origAbs), { recursive: true });
    fs.writeFileSync(origAbs, origBuffer);

    fs.mkdirSync(path.dirname(thumbAbs), { recursive: true });
    fs.writeFileSync(thumbAbs, thumbBuffer);

    const sha256 = sha256Hex(origBuffer);
    db.update(mediaAssets)
      .set({
        thumbPath: thumbRel,
        mimeType: "image/webp",
        sizeBytes: origBuffer.length,
        width: imgMeta.width ?? null,
        height: imgMeta.height ?? null,
        sha256,
      })
      .where(eq(mediaAssets.id, row.mediaId))
      .run();

    console.log(
      `[updated] #${meta.code} "${row.title}" -> ${imgMeta.width}x${imgMeta.height} (${origBuffer.length} B)`
    );
    updated++;
  }

  console.log(`Done: updated=${updated}, skipped=${skipped}`);
}

main().catch((err) => {
  console.error("Backfill failed:", err);
  process.exit(1);
});
