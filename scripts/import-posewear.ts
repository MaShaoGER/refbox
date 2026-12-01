import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { mediaAssets, prompts, users } from "@/db/schema";
import { generateId, sha256Hex } from "@/lib/crypto";
import { ensureDataDirs, getThumbsDir, getUploadsDir } from "@/lib/paths";
import { setPromptTags } from "@/lib/prompts-service";
import type { PromptCategory } from "@/types/api";

const POSEWEAR_ORIGIN = "https://posewear.pages.dev";
const REQUEST_HEADERS = {
  "User-Agent": "Mozilla/5.0 (compatible; RefBoxImporter/1.0)",
  Referer: `${POSEWEAR_ORIGIN}/`,
};

const BLOCKED_OUTFIT_CATS = new Set(["内衣", "性感", "泳装"]);

type CollectionKey = "pose" | "depth" | "costume" | "dyn" | "anime" | "portrait" | "scene" | "expr" | "hair" | "light" | "prop" | "furn";

interface PoseWearAngle {
  zh: string;
  en: string;
  t?: string;
  i?: string;
  o?: string;
}

interface PoseWearItem {
  id: string;
  no?: string;
  a?: unknown;
  cat?: string;
  catEn?: string;
  ti?: string;
  zh?: string;
  en?: string;
  ja?: string;
  line?: string;
  lineEn?: string;
  kw?: string;
  era?: string;
  eraEn?: string;
  gender?: string;
  sec?: string;
  len?: string;
  st?: string;
  light?: string;
  t?: string;
  m?: string;
  i?: string;
  o?: string;
  angles?: PoseWearAngle[];
}

interface ImportCounts {
  poses: number;
  costumes: number;
  dynasties: number;
  anime: number;
  portraits: number;
  scenes: number;
  other: number;
  dryRun: boolean;
}

interface ImageTarget {
  suffix: string;
  remoteRelPath: string;
  angleZh?: string;
  angleEn?: string;
}

interface PreparedImportItem {
  collection: CollectionKey;
  posewearId: string;
  posewearKey: string;
  category: PromptCategory;
  title: string;
  promptZh: string;
  promptEn: string;
  notes: string;
  tags: string[];
  coverImage: ImageTarget;
  extraImages: ImageTarget[];
}

function parseCliArgs(argv: string[]): ImportCounts {
  const counts: ImportCounts = {
    poses: 12,
    costumes: 10,
    dynasties: 4,
    anime: 4,
    portraits: 10,
    scenes: 10,
    other: 0,
    dryRun: false,
  };

  for (const arg of argv) {
    if (arg === "--dry-run") {
      counts.dryRun = true;
      continue;
    }
    const match = /^--(poses|costumes|dynasties|anime|portraits|scenes|other)=(\d+)$/.exec(
      arg
    );
    if (match) {
      const key = match[1] as Exclude<keyof ImportCounts, "dryRun">;
      counts[key] = Math.max(0, Number.parseInt(match[2], 10));
    }
  }
  return counts;
}

async function fetchTextWithRetry(url: string, retries = 2): Promise<string> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: REQUEST_HEADERS,
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} for ${url}`);
      }
      return await res.text();
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
      }
    }
  }
  throw lastErr;
}

async function fetchBufferWithRetry(url: string, retries = 2): Promise<Buffer> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: REQUEST_HEADERS,
        signal: AbortSignal.timeout(25_000),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} for ${url}`);
      }
      const arr = await res.arrayBuffer();
      return Buffer.from(arr);
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
      }
    }
  }
  throw lastErr;
}

async function discoverCatalogUrls(): Promise<Record<CollectionKey, string>> {
  const html = await fetchTextWithRetry(`${POSEWEAR_ORIGIN}/`);
  const appMatch = /\/?assets\/app\.[a-zA-Z0-9]+\.js/.exec(html);
  if (!appMatch) {
    throw new Error("Could not locate PoseWear app.<hash>.js in index HTML");
  }
  const appPath = appMatch[0].startsWith("/") ? appMatch[0] : `/${appMatch[0]}`;
  const appJs = await fetchTextWithRetry(`${POSEWEAR_ORIGIN}${appPath}`);

  const blockMatch = /const\s+CATALOG_FILES\s*=\s*\{([\s\S]*?)\};/.exec(appJs);
  if (!blockMatch) {
    throw new Error("Could not parse CATALOG_FILES from PoseWear app.js");
  }

  const needed: CollectionKey[] = [
    "pose",
    "costume",
    "dyn",
    "anime",
    "portrait",
    "scene",
    "depth", "expr", "hair", "light", "prop", "furn",
  ];
  const result = {} as Record<CollectionKey, string>;
  for (const key of needed) {
    const entryMatch = new RegExp(
      `${key}\\s*:\\s*['"]([^'"]+\\.json)['"]`
    ).exec(blockMatch[1]);
    if (!entryMatch) {
      throw new Error(`Missing catalog entry for "${key}" in CATALOG_FILES`);
    }
    const rel = entryMatch[1].startsWith("/")
      ? entryMatch[1]
      : `/${entryMatch[1]}`;
    result[key] = `${POSEWEAR_ORIGIN}${rel}`;
  }
  return result;
}

async function fetchCatalog(url: string): Promise<PoseWearItem[]> {
  const text = await fetchTextWithRetry(url);
  const parsed = JSON.parse(text);
  if (Array.isArray(parsed?.items)) return parsed.items as PoseWearItem[];
  if (!Array.isArray(parsed)) {
    throw new Error(`Unexpected catalog JSON format at ${url}`);
  }
  return parsed as PoseWearItem[];
}

function roundRobinSelect<T>(
  groups: Map<string, T[]>,
  limit: number,
  groupOrder?: string[]
): T[] {
  if (limit <= 0) return [];
  const keys = groupOrder
    ? [
        ...groupOrder.filter((k) => (groups.get(k)?.length ?? 0) > 0),
        ...Array.from(groups.keys()).filter(
          (k) => !groupOrder.includes(k) && (groups.get(k)?.length ?? 0) > 0
        ),
      ]
    : Array.from(groups.keys()).filter((k) => (groups.get(k)?.length ?? 0) > 0);

  const cursors = new Map<string, number>(keys.map((k) => [k, 0]));
  const selected: T[] = [];

  while (selected.length < limit) {
    let progressed = false;
    for (const k of keys) {
      if (selected.length >= limit) break;
      const arr = groups.get(k) ?? [];
      const idx = cursors.get(k) ?? 0;
      if (idx < arr.length) {
        selected.push(arr[idx]);
        cursors.set(k, idx + 1);
        progressed = true;
      }
    }
    if (!progressed) break;
  }

  return selected;
}

function groupBy<T>(items: T[], getKey: (item: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const key = getKey(item) || "其他";
    const bucket = map.get(key);
    if (bucket) {
      bucket.push(item);
    } else {
      map.set(key, [item]);
    }
  }
  return map;
}

function pickAngles(
  item: PoseWearItem,
  preferredZh: string,
  maxExtras: number
): { cover: ImageTarget | null; extras: ImageTarget[] } {
  const validAngles = (item.angles ?? []).filter(
    (a): a is PoseWearAngle & { i: string } => typeof a.i === "string" && a.i.length > 0
  );
  if (validAngles.length === 0) return { cover: null, extras: [] };

  const coverIdx = Math.max(
    0,
    validAngles.findIndex((a) => a.zh === preferredZh)
  );
  const coverAngle = validAngles[coverIdx];
  const restAngles = validAngles.filter((_, idx) => idx !== coverIdx).slice(0, maxExtras);

  const toTarget = (a: PoseWearAngle & { i: string }, idx: number): ImageTarget => {
    const base = path.basename(a.i, path.extname(a.i));
    const suffixParts = base.split("_");
    const angleSlug = suffixParts[suffixParts.length - 1] || `ang${idx}`;
    return {
      suffix: angleSlug.replace(/[^a-zA-Z0-9_-]/g, ""),
      remoteRelPath: a.i,
      angleZh: a.zh,
      angleEn: a.en,
    };
  };

  return {
    cover: toTarget(coverAngle, 0),
    extras: restAngles.map((a, idx) => toTarget(a, idx + 1)),
  };
}

function uniqueTags(raw: Array<string | undefined | null>): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const t of raw) {
    const trimmed = t?.trim();
    if (!trimmed || trimmed.length > 40) continue;
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
    }
  }
  return out;
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

function computeAspectRatio(width?: number | null, height?: number | null): string | null {
  if (!width || !height || width <= 0 || height <= 0) return null;
  const ratio = width / height;
  const candidates: Array<[string, number]> = [
    ["1:1", 1],
    ["2:3", 2 / 3],
    ["3:4", 3 / 4],
    ["4:5", 4 / 5],
    ["3:2", 3 / 2],
    ["4:3", 4 / 3],
    ["16:9", 16 / 9],
    ["9:16", 9 / 16],
  ];
  for (const [label, target] of candidates) {
    if (Math.abs(ratio - target) / target <= 0.06) {
      return label;
    }
  }
  const d = gcd(width, height);
  return `${Math.round(width / d)}:${Math.round(height / d)}`;
}

function buildPoseItem(item: PoseWearItem): PreparedImportItem | null {
  const { cover, extras } = pickAngles(item, "正面", 4);
  if (!cover) return null;

  const angleNames = [cover.angleZh, ...extras.map((e) => e.angleZh)]
    .filter(Boolean)
    .join(" / ");
  const title = item.cat && item.zh ? `${item.cat} · ${item.zh}` : item.zh || item.id;
  const promptZh = [item.zh, item.line, cover.angleZh]
    .filter(Boolean)
    .join("，");
  const promptEn = [item.en, item.lineEn, cover.angleEn]
    .filter(Boolean)
    .join(", ");

  return {
    collection: "pose",
    posewearId: item.id,
    posewearKey: `pose:${item.id}`,
    category: "POSE",
    title,
    promptZh,
    promptEn,
    notes: `搬运自 PoseWear (${POSEWEAR_ORIGIN}/) · 姿势编号 ${item.no || item.id}${
      angleNames ? ` · 包含角度: ${angleNames}` : ""
    }`,
    tags: uniqueTags(["PoseWear", "姿势参考", item.cat, item.line]),
    coverImage: cover,
    extraImages: extras,
  };
}

function buildCostumeItem(
  item: PoseWearItem,
  collection: "costume" | "anime"
): PreparedImportItem | null {
  const rel = item.i || item.m;
  if (!rel) return null;

  const isAnime = collection === "anime";
  const title = item.ti || item.zh || item.id;
  const promptZh = [
    item.cat ? `${item.cat}穿搭` : undefined,
    item.zh || item.ti,
    isAnime ? "二次元动画风格服装参考" : undefined,
  ]
    .filter(Boolean)
    .join("，");
  const promptEn = [
    item.en,
    isAnime ? "anime illustration outfit reference" : undefined,
  ]
    .filter(Boolean)
    .join(", ");

  return {
    collection,
    posewearId: item.id,
    posewearKey: `${collection}:${item.id}`,
    category: "OUTFIT",
    title,
    promptZh,
    promptEn,
    notes: `搬运自 PoseWear (${POSEWEAR_ORIGIN}/) · ${
      isAnime ? "动画服装" : "服装"
    }编号 ${item.id}`,
    tags: uniqueTags([
      "PoseWear",
      isAnime ? "动画服装" : "服装穿搭",
      item.cat,
    ]),
    coverImage: { suffix: "main", remoteRelPath: rel },
    extraImages: [],
  };
}

function buildDynastyItem(item: PoseWearItem): PreparedImportItem | null {
  const { cover, extras } = pickAngles(item, "正面", 4);
  if (!cover) return null;

  const eraLabel = item.era ? `${item.era}代` : item.line;
  const angleNames = [cover.angleZh, ...extras.map((e) => e.angleZh)]
    .filter(Boolean)
    .join(" / ");
  const title = eraLabel && item.ti ? `${eraLabel} · ${item.ti}` : item.ti || item.id;
  const promptZh = [
    eraLabel ? `${eraLabel}传统服饰` : "中国历代服饰",
    item.zh || item.ti,
    cover.angleZh,
  ]
    .filter(Boolean)
    .join("，");
  const promptEn = [item.en, item.lineEn, cover.angleEn]
    .filter(Boolean)
    .join(", ");

  return {
    collection: "dyn",
    posewearId: item.id,
    posewearKey: `dyn:${item.id}`,
    category: "OUTFIT",
    title,
    promptZh,
    promptEn,
    notes: `搬运自 PoseWear (${POSEWEAR_ORIGIN}/) · 历代服饰编号 ${
      item.no || item.id
    }${angleNames ? ` · 包含角度: ${angleNames}` : ""}`,
    tags: uniqueTags(["PoseWear", "历代服饰", "汉服", eraLabel]),
    coverImage: cover,
    extraImages: extras,
  };
}

function buildPortraitItem(item: PoseWearItem): PreparedImportItem | null {
  const rel = item.m || item.i;
  if (!rel) return null;

  const title = item.ti || [item.len, item.sec].filter(Boolean).join(" · ") || item.id;
  const promptZh = item.zh || title;
  const promptEn = item.en || "";

  return {
    collection: "portrait",
    posewearId: item.id,
    posewearKey: `portrait:${item.id}`,
    category: "SUBJECT",
    title,
    promptZh,
    promptEn,
    notes: `搬运自 PoseWear (${POSEWEAR_ORIGIN}/) · 人像编号 ${item.no || item.id} (CC0)`,
    tags: uniqueTags(["PoseWear", "人像参考", item.sec, item.len]),
    coverImage: { suffix: "main", remoteRelPath: rel },
    extraImages: [],
  };
}

function buildSceneItem(item: PoseWearItem): PreparedImportItem | null {
  const { cover, extras } = pickAngles(item, "平视", 4);
  if (!cover) return null;

  const angleNames = [cover.angleZh, ...extras.map((e) => e.angleZh)]
    .filter(Boolean)
    .join(" / ");
  const title = item.ti || item.zh || item.id;
  const promptZh = [
    item.cat ? `${item.cat}场景` : undefined,
    item.zh || item.ti,
    item.line,
    cover.angleZh,
  ]
    .filter(Boolean)
    .join("，");
  const promptEn = [item.en, item.light, cover.angleEn]
    .filter(Boolean)
    .join(", ");

  return {
    collection: "scene",
    posewearId: item.id,
    posewearKey: `scene:${item.id}`,
    category: "SCENE",
    title,
    promptZh,
    promptEn,
    notes: `搬运自 PoseWear (${POSEWEAR_ORIGIN}/) · 场景编号 ${
      item.no || item.id
    }${angleNames ? ` · 包含机位: ${angleNames}` : ""}`,
    tags: uniqueTags(["PoseWear", "场景参考", item.cat, item.line]),
    coverImage: cover,
    extraImages: extras,
  };
}

function loadExistingPoseWearKeys(): Set<string> {
  const db = getDb();
  const rows = db
    .select({ sourceMeta: prompts.sourceMeta })
    .from(prompts)
    .all();
  const existing = new Set<string>();
  for (const r of rows) {
    if (!r.sourceMeta) continue;
    try {
      const parsed = JSON.parse(r.sourceMeta) as { posewearKey?: string };
      if (typeof parsed.posewearKey === "string") {
        existing.add(parsed.posewearKey);
      }
    } catch {
      // ignore non-json metadata
    }
  }
  return existing;
}

async function downloadAndStoreMedia(
  item: PreparedImportItem,
  target: ImageTarget,
  ownerId: string,
  createdAt: number
): Promise<{ mediaId: string; width: number | null; height: number | null }> {
  const cleanRel = target.remoteRelPath.replace(/^\/+/, "");
  const url =
    cleanRel.startsWith("http://") || cleanRel.startsWith("https://")
      ? cleanRel
      : `${POSEWEAR_ORIGIN}/${cleanRel}`;
  const rawBuf = await fetchBufferWithRetry(url);

  const parsedMeta = await sharp(rawBuf).metadata();
  const isWebp = parsedMeta.format === "webp";
  const origBuf = isWebp
    ? rawBuf
    : await sharp(rawBuf).rotate().webp({ quality: 88 }).toBuffer();
  const finalMeta = isWebp ? parsedMeta : await sharp(origBuf).metadata();

  const thumbBuf = await sharp(origBuf)
    .rotate()
    .resize({ width: 640, withoutEnlargement: true })
    .webp({ quality: 82 })
    .toBuffer();

  const safeId = item.posewearId.replace(/[^a-zA-Z0-9_-]/g, "_");
  const safeSuffix = target.suffix.replace(/[^a-zA-Z0-9_-]/g, "_");
  const mediaId = generateId();
  const origRelPath = `posewear/${item.collection}/${safeId}-${safeSuffix}.webp`;
  const thumbRelPath = `posewear/${item.collection}/${safeId}-${safeSuffix}-thumb.webp`;

  const origAbs = path.join(getUploadsDir(), origRelPath);
  const thumbAbs = path.join(getThumbsDir(), thumbRelPath);
  fs.mkdirSync(path.dirname(origAbs), { recursive: true });
  fs.mkdirSync(path.dirname(thumbAbs), { recursive: true });
  fs.writeFileSync(origAbs, origBuf);
  fs.writeFileSync(thumbAbs, thumbBuf);

  const db = getDb();
  db.insert(mediaAssets)
    .values({
      id: mediaId,
      storageSourceId: "local",
      remotePath: origRelPath,
      thumbPath: thumbRelPath,
      mimeType: "image/webp",
      sizeBytes: origBuf.length,
      width: finalMeta.width ?? null,
      height: finalMeta.height ?? null,
      sha256: sha256Hex(origBuf),
      visibility: "PUBLIC",
      ownerId,
      createdAt,
    })
    .run();

  return {
    mediaId,
    width: finalMeta.width ?? null,
    height: finalMeta.height ?? null,
  };
}

async function runWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  async function loop() {
    while (true) {
      const idx = nextIndex++;
      if (idx >= items.length) break;
      results[idx] = await worker(items[idx], idx);
    }
  }

  const runners = Array.from(
    { length: Math.min(concurrency, Math.max(1, items.length)) },
    () => loop()
  );
  await Promise.all(runners);
  return results;
}

async function main(): Promise<void> {
  const counts = parseCliArgs(process.argv.slice(2));
  console.log("PoseWear import configuration:", counts);

  ensureDataDirs();
  const db = getDb();
  const admin = db
    .select({ id: users.id, username: users.username })
    .from(users)
    .where(eq(users.role, "ADMIN"))
    .get();

  if (!admin) {
    throw new Error("No ADMIN user found in database. Complete setup first.");
  }

  const catalogUrls = await discoverCatalogUrls();
  console.log("Discovered PoseWear catalog manifests:", catalogUrls);

  const [posesRaw, costumesRaw, dynRaw, animeRaw, portraitsRaw, scenesRaw] =
    await Promise.all([
      fetchCatalog(catalogUrls.pose),
      fetchCatalog(catalogUrls.costume),
      fetchCatalog(catalogUrls.dyn),
      fetchCatalog(catalogUrls.anime),
      fetchCatalog(catalogUrls.portrait),
      fetchCatalog(catalogUrls.scene),
    ]);

  // 1. Poses (SFW only, balanced across categories)
  const sfwPoses = posesRaw.filter((d) => !d.a);
  const selectedPoses = roundRobinSelect(
    groupBy(sfwPoses, (d) => d.cat || "其他"),
    counts.poses,
    ["站姿", "坐姿", "蹲姿", "跪立", "躺卧", "前倾", "后仰", "扭身", "可爱", "侧坐·鸭子坐"]
  )
    .map(buildPoseItem)
    .filter((x): x is PreparedImportItem => x !== null);

  // 2. Costumes (SFW only + exclude lingerie/sexy/swimsuit)
  const sfwCostumes = costumesRaw.filter(
    (d) => !d.a && !BLOCKED_OUTFIT_CATS.has(d.cat || "")
  );
  const selectedCostumes = roundRobinSelect(
    groupBy(sfwCostumes, (d) => d.cat || "其他"),
    counts.costumes,
    ["春季", "夏季", "秋季", "冬季", "派对礼服"]
  )
    .map((d) => buildCostumeItem(d, "costume"))
    .filter((x): x is PreparedImportItem => x !== null);

  // 3. Dynasties (prefer 汉/唐/宋/明)
  const sfwDyn = dynRaw.filter((d) => !d.a);
  const selectedDyn = roundRobinSelect(
    groupBy(sfwDyn, (d) => d.era || "其他"),
    counts.dynasties,
    ["汉", "唐", "宋", "明", "清", "民国", "魏晋", "商", "元", "婚服"]
  )
    .map(buildDynastyItem)
    .filter((x): x is PreparedImportItem => x !== null);

  // 4. Anime costumes (1 each from distinct SFW sub-styles)
  const sfwAnime = animeRaw.filter(
    (d) => !d.a && !BLOCKED_OUTFIT_CATS.has(d.cat || "")
  );
  const selectedAnime = roundRobinSelect(
    groupBy(sfwAnime, (d) => d.cat || "其他"),
    counts.anime,
    ["制服与校园风", "和服", "奇幻", "洛丽塔与地雷系", "春夏休闲", "秋冬休闲", "通勤与职场"]
  )
    .map((d) => buildCostumeItem(d, "anime"))
    .filter((x): x is PreparedImportItem => x !== null);

  // 5. Portraits (60% 正脸 + 40% 生活照, round-robin across hair lengths)
  const sfwPortraits = portraitsRaw.filter((d) => !d.a);
  const frontCount = Math.ceil(counts.portraits * 0.6);
  const lifeCount = Math.max(0, counts.portraits - frontCount);
  const frontPortraits = roundRobinSelect(
    groupBy(
      sfwPortraits.filter((d) => d.sec === "正脸"),
      (d) => d.len || "其他"
    ),
    frontCount,
    ["短发", "中长发", "半长发", "长发"]
  );
  const lifePortraits = roundRobinSelect(
    groupBy(
      sfwPortraits.filter((d) => d.sec === "生活照"),
      (d) => d.len || "其他"
    ),
    lifeCount,
    ["短发", "中长发", "半长发", "长发"]
  );
  const selectedPortraits = [...frontPortraits, ...lifePortraits]
    .map(buildPortraitItem)
    .filter((x): x is PreparedImportItem => x !== null);

  // 6. Scenes (round-robin across all 5 categories)
  const sfwScenes = scenesRaw.filter((d) => !d.a);
  const selectedScenes = roundRobinSelect(
    groupBy(sfwScenes, (d) => d.cat || "其他"),
    counts.scenes,
    ["室内", "城市", "自然", "历史奇幻", "影棚"]
  )
    .map(buildSceneItem)
    .filter((x): x is PreparedImportItem => x !== null);

  const otherTypes = ["depth", "expr", "hair", "light", "prop", "furn"] as const;
  const otherLabels = { depth: "深度姿势", expr: "表情", hair: "发型", light: "光影", prop: "道具", furn: "家具" };
  const selectedOther: PreparedImportItem[] = [];
  if (counts.other > 0) {
    for (const collection of otherTypes) {
      const catalog = await fetchCatalog(catalogUrls[collection]);
      for (const item of catalog.filter((entry) => !entry.a).slice(0, counts.other)) {
        const { cover, extras } = pickAngles(item, "正面", 99);
        if (!cover) continue;
        selectedOther.push({
          collection, posewearId: item.id, posewearKey: `${collection}:${item.id}`,
          category:
            collection === "depth"
              ? "POSE"
              : collection === "expr"
                ? "EXPRESSION"
                : collection === "hair"
                  ? "HAIR"
                  : "SCENE",
          title: item.ti || item.zh || item.id,
          promptZh: item.zh || item.ti || "", promptEn: item.en || "",
          notes: `搬运自 PoseWear (${POSEWEAR_ORIGIN}/) · ${otherLabels[collection]}编号 ${item.no || item.id} · 素材来源及许可详见原站`,
          tags: uniqueTags(["PoseWear", otherLabels[collection], item.cat, item.line]),
          coverImage: cover, extraImages: extras,
        });
      }
    }
  }

  const candidates: PreparedImportItem[] = [
    ...selectedPoses,
    ...selectedCostumes,
    ...selectedDyn,
    ...selectedAnime,
    ...selectedPortraits,
    ...selectedScenes,
    ...selectedOther,
  ];

  const existingKeys = loadExistingPoseWearKeys();
  const toImport = candidates.filter((c) => !existingKeys.has(c.posewearKey));
  const skippedCount = candidates.length - toImport.length;

  console.log(
    `Selected ${candidates.length} candidates (new=${toImport.length}, skipped=${skippedCount})`
  );

  if (counts.dryRun) {
    for (const item of toImport) {
      console.log(
        `[dry-run] ${item.posewearKey} -> [${item.category}] ${item.title} (cover=${item.coverImage.remoteRelPath}, extras=${item.extraImages.length})`
      );
    }
    return;
  }

  let importedCount = 0;
  let failedCount = 0;
  const baseTimestamp = Date.now() - toImport.length * 1000;

  await runWithConcurrency(toImport, 4, async (item, index) => {
    const ts = baseTimestamp + index * 1000;
    try {
      const coverResult = await downloadAndStoreMedia(
        item,
        item.coverImage,
        admin.id,
        ts
      );

      const extraMediaIds: string[] = [];
      for (const extra of item.extraImages) {
        try {
          const extraRes = await downloadAndStoreMedia(item, extra, admin.id, ts);
          extraMediaIds.push(extraRes.mediaId);
        } catch (extraErr) {
          console.warn(
            `[warn] Extra angle download failed for ${item.posewearKey} (${extra.remoteRelPath}):`,
            extraErr instanceof Error ? extraErr.message : extraErr
          );
        }
      }

      const promptId = generateId();
      db.insert(prompts)
        .values({
          id: promptId,
          title: item.title,
          category: item.category,
          visibility: "PUBLIC",
          promptZh: item.promptZh,
          promptEn: item.promptEn,
          negativePrompt: "",
          notes: item.notes,
          modelHint: "PoseWear 参考图库 / Nano Banana Pro / Flux",
          aspectRatio: computeAspectRatio(coverResult.width, coverResult.height),
          coverMediaId: coverResult.mediaId,
          extraMediaIds: JSON.stringify(extraMediaIds),
          sourceType: "API",
          sourceMeta: JSON.stringify({
            source: "posewear",
            collection: item.collection,
            posewearId: item.posewearId,
            posewearKey: item.posewearKey,
            sourceUrl: `${POSEWEAR_ORIGIN}/`,
            license: "来源及许可需按素材核实；详见 PoseWear 素材来源说明",
          }),
          authorId: admin.id,
          isFeatured: false,
          copyCount: 0,
          createdAt: ts,
          updatedAt: ts,
        })
        .run();

      setPromptTags(promptId, item.tags);
      importedCount++;
      console.log(
        `[imported ${importedCount}/${toImport.length}] [${item.category}] ${item.title} (${item.posewearKey}, extras=${extraMediaIds.length})`
      );
    } catch (err) {
      failedCount++;
      console.error(
        `[failed] ${item.posewearKey}:`,
        err instanceof Error ? err.message : err
      );
    }
  });

  console.log(
    `Import complete: imported=${importedCount}, skipped=${skippedCount}, failed=${failedCount}`
  );
}

main().catch((err) => {
  console.error("PoseWear import fatal error:", err);
  process.exit(1);
});
