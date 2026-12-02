import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

interface CliOptions {
  dir: string;
  url: string;
  token: string;
  mode: "upload" | "local-ai";
  batchName: string;
  category: string;
  visibility: "PUBLIC" | "AUTH_ONLY" | "PRIVATE";
  concurrency: number;
  aiUrl: string;
  aiKey: string;
  aiModel: string;
}

const SUPPORTED_EXTS = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif"]);

function printUsage(): void {
  console.log(`RefBox 本地文件夹同步工具

用法:
  pnpm sync:folder -- --dir ./images --url https://refbox.example.com --token rfb_xxx [选项]

选项:
  --dir <path>           待扫描图片目录（必填）
  --url <url>            RefBox 站点地址（或设 REFBOX_URL）
  --token <pat>          Personal Access Token（或设 REFBOX_TOKEN，需 media:write + batch:write + prompts:read）
  --mode <upload|local-ai>
                         upload: 仅上传至暂存队列由网页端 AI 识图（默认）
                         local-ai: 由本地/外部兼容 OpenAI 视觉模型识图后推入暂存队列
  --batch-name <name>    批次名称（默认目录名）
  --category <key>       默认分类（默认 FULL）
  --visibility <vis>     目标可见性 PUBLIC | AUTH_ONLY | PRIVATE（默认 PRIVATE）
  --concurrency <n>      并发上传/处理数（1-4，默认 2）
  --ai-url <url>         local-ai 模式 OpenAI 兼容接口地址（默认 OPENAI_BASE_URL）
  --ai-key <key>         local-ai 模式 API Key（默认 OPENAI_API_KEY）
  --ai-model <model>     local-ai 模式视觉模型（默认 OPENAI_MODEL 或 gpt-4o-mini）
`);
}

function parseArgs(argv: string[]): CliOptions {
  const map = new Map<string, string>();
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (!arg.startsWith("--")) continue;
    const key = arg.slice(2);
    const next = argv[i + 1];
    if (next && !next.startsWith("--")) {
      map.set(key, next);
      i += 1;
    } else {
      map.set(key, "true");
    }
  }

  if (map.has("help") || map.has("h")) {
    printUsage();
    process.exit(0);
  }

  const dir = map.get("dir") || "";
  const url = (map.get("url") || process.env.REFBOX_URL || "").replace(/\/+$/, "");
  const token = map.get("token") || process.env.REFBOX_TOKEN || "";
  const mode = map.get("mode") === "local-ai" ? "local-ai" : "upload";
  const visibilityRaw = (map.get("visibility") || "PRIVATE").toUpperCase();
  const visibility =
    visibilityRaw === "PUBLIC" || visibilityRaw === "AUTH_ONLY"
      ? visibilityRaw
      : "PRIVATE";
  const concurrency = Math.min(
    4,
    Math.max(1, parseInt(map.get("concurrency") || "2", 10) || 2)
  );

  if (!dir || !url || !token) {
    printUsage();
    throw new Error("缺少必填参数：--dir, --url (或 REFBOX_URL), --token (或 REFBOX_TOKEN)");
  }

  return {
    dir: path.resolve(dir),
    url,
    token,
    mode,
    batchName: map.get("batch-name") || path.basename(path.resolve(dir)),
    category: map.get("category") || "FULL",
    visibility,
    concurrency,
    aiUrl: (
      map.get("ai-url") ||
      process.env.OPENAI_BASE_URL ||
      "https://api.openai.com/v1"
    ).replace(/\/+$/, ""),
    aiKey: map.get("ai-key") || process.env.OPENAI_API_KEY || "",
    aiModel: map.get("ai-model") || process.env.OPENAI_MODEL || "gpt-4o-mini",
  };
}

function walkImages(rootDir: string): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".")) continue;
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(abs);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (SUPPORTED_EXTS.has(ext)) out.push(abs);
      }
    }
  };
  walk(rootDir);
  return out.sort();
}

function guessMime(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".png") return "image/png";
  if (ext === ".webp") return "image/webp";
  if (ext === ".gif") return "image/gif";
  return "image/jpeg";
}

async function fetchJson<T>(
  url: string,
  token: string,
  init?: RequestInit
): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init?.headers ?? {}),
    },
  });
  const text = await res.text();
  let json: unknown = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
  }
  if (!res.ok) {
    const errObj = json as { error?: string; code?: string };
    throw new Error(errObj.error || `HTTP ${res.status}`);
  }
  return json as T;
}

async function captionWithLocalAi(params: {
  aiUrl: string;
  aiKey: string;
  aiModel: string;
  buffer: Buffer;
  mimeType: string;
  categories: Array<{ key: string; label: string }>;
  preferredTags: string[];
}): Promise<{
  title?: string;
  category?: string;
  promptZh?: string;
  promptEn?: string;
  negativePrompt?: string;
  tags?: string[];
}> {
  if (!params.aiKey) {
    throw new Error("local-ai 模式需要提供 --ai-key 或 OPENAI_API_KEY");
  }
  const catList = params.categories
    .map((c) => `"${c.key}" (${c.label})`)
    .join(", ");
  const tagList = params.preferredTags.slice(0, 40).join(", ");
  const dataUrl = `data:${params.mimeType};base64,${params.buffer.toString("base64")}`;

  const res = await fetch(`${params.aiUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${params.aiKey}`,
    },
    body: JSON.stringify({
      model: params.aiModel,
      temperature: 0.3,
      messages: [
        {
          role: "system",
          content:
            "You are an expert AI photography prompt engineer. Reply with a single valid JSON object only.",
        },
        {
          role: "user",
          content: [
            {
              type: "text",
              text: [
                "Analyze this image for RefBox and return JSON with keys:",
                "- title: concise Chinese title (4-18 chars)",
                `- category: one of [${catList}]`,
                "- promptZh: rich Chinese visual prompt",
                "- promptEn: accurate English visual prompt",
                "- negativePrompt: concise English negative prompt",
                `- tags: array of 3-6 tags${tagList ? ` (prefer existing: ${tagList})` : ""}`,
              ].join("\n"),
            },
            { type: "image_url", image_url: { url: dataUrl } },
          ],
        },
      ],
    }),
  });

  if (!res.ok) {
    throw new Error(`Local AI HTTP ${res.status}: ${await res.text()}`);
  }
  const payload = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const raw = payload.choices?.[0]?.message?.content?.trim() || "";
  const first = raw.indexOf("{");
  const last = raw.lastIndexOf("}");
  if (first === -1 || last <= first) {
    throw new Error("Local AI 未返回有效 JSON");
  }
  return JSON.parse(raw.slice(first, last + 1)) as {
    title?: string;
    category?: string;
    promptZh?: string;
    promptEn?: string;
    negativePrompt?: string;
    tags?: string[];
  };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!fs.existsSync(opts.dir) || !fs.statSync(opts.dir).isDirectory()) {
    throw new Error(`目录不存在: ${opts.dir}`);
  }

  const files = walkImages(opts.dir);
  console.log(`[refbox-sync] 发现 ${files.length} 张图片 (${opts.mode})`);
  if (files.length === 0) return;

  let categories: Array<{ key: string; label: string }> = [];
  let preferredTags: string[] = [];
  if (opts.mode === "local-ai") {
    const catRes = await fetchJson<{
      categories: Array<{ key: string; label: string }>;
      popularTags: Array<{ name: string }>;
    }>(`${opts.url}/api/v1/categories`, opts.token);
    categories = catRes.categories;
    preferredTags = catRes.popularTags.map((t) => t.name);
  }

  const batchId = `sync-${Date.now().toString(36)}`;
  const queue = [...files];
  let uploaded = 0;
  let deduplicated = 0;
  let failed = 0;

  const worker = async () => {
    while (queue.length > 0) {
      const absPath = queue.shift();
      if (!absPath) break;
      const relPath = path.relative(opts.dir, absPath).split(path.sep).join("/");
      const filename = path.basename(absPath);
      try {
        const buffer = fs.readFileSync(absPath);
        const sha = crypto.createHash("sha256").update(buffer).digest("hex");
        const mime = guessMime(absPath);

        const form = new FormData();
        form.set("file", new Blob([buffer], { type: mime }), filename);
        form.set("visibility", "PRIVATE");
        form.set("deduplicate", "true");

        const upRes = await fetchJson<{
          asset: { id: string };
          deduplicated: boolean;
        }>(`${opts.url}/api/v1/media/upload`, opts.token, {
          method: "POST",
          body: form,
        });

        let aiMeta: Awaited<ReturnType<typeof captionWithLocalAi>> = {};
        if (opts.mode === "local-ai") {
          aiMeta = await captionWithLocalAi({
            aiUrl: opts.aiUrl,
            aiKey: opts.aiKey,
            aiModel: opts.aiModel,
            buffer,
            mimeType: mime,
            categories,
            preferredTags,
          });
        }

        const batchRes = await fetchJson<{ duplicate: boolean }>(
          `${opts.url}/api/v1/batch/items`,
          opts.token,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              mediaId: upRes.asset.id,
              filename,
              relativePath: relPath,
              batchId,
              batchName: opts.batchName,
              category: aiMeta.category || opts.category,
              visibility: opts.visibility,
              title: aiMeta.title,
              promptZh: aiMeta.promptZh,
              promptEn: aiMeta.promptEn,
              negativePrompt: aiMeta.negativePrompt,
              tags: aiMeta.tags,
              skipDuplicate: true,
            }),
          }
        );

        if (batchRes.duplicate) {
          deduplicated += 1;
          console.log(`[skip-dup] ${relPath} (${sha.slice(0, 8)})`);
        } else {
          uploaded += 1;
          console.log(`[ok] ${relPath}`);
        }
      } catch (err) {
        failed += 1;
        console.error(
          `[fail] ${relPath}: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }
  };

  await Promise.all(
    Array.from({ length: opts.concurrency }, () => worker())
  );

  console.log(
    `[refbox-sync] 完成: 入队 ${uploaded}, 去重 ${deduplicated}, 失败 ${failed}`
  );
  if (failed > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error(`[refbox-sync] 错误: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
