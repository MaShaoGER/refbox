/**
 * Fetches remote prompts via paginated GET /api/v1/prompts (JSON only, no media)
 * and applies semantic auto-tagging to any prompt missing matched tags.
 *
 * Usage:
 *   REFBOX_URL=http://64.81.112.189:3000 REFBOX_TOKEN=... npx tsx scripts/tag-remote-prompts.ts
 */
const BASE_URL = (process.env.REFBOX_URL || "http://64.81.112.189:3000").replace(/\/$/, "");
const TOKEN = process.env.REFBOX_TOKEN || "";
const CONCURRENCY = Number(process.env.CONCURRENCY || 12);

if (!TOKEN) {
  console.error("Missing REFBOX_TOKEN");
  process.exit(1);
}

type Category = "POSE" | "OUTFIT" | "SUBJECT" | "EXPRESSION" | "HAIR" | "SCENE" | "FULL";

interface RemotePrompt {
  id: string;
  title: string;
  category: Category;
  promptZh: string;
  promptEn: string;
  tags: Array<{ name: string }>;
}

interface Rule {
  tag: string;
  categories?: Category[];
  pattern: RegExp;
}

const RULES: Rule[] = [
  // === OUTFIT: 风格 / 场景 ===
  { tag: "二次元", categories: ["OUTFIT"], pattern: /二次元|动画服装|anime illustration/i },
  { tag: "日常穿搭", categories: ["OUTFIT"], pattern: /春季穿搭|夏季穿搭|秋季穿搭|冬季穿搭|日常|通勤|休闲/i },
  { tag: "法式复古", categories: ["OUTFIT", "FULL"], pattern: /法式|复古|vintage/i },
  { tag: "机能风", categories: ["OUTFIT", "FULL"], pattern: /机能|techwear|赛博/i },
  { tag: "新中式", categories: ["OUTFIT", "SCENE", "FULL"], pattern: /新中式|盘扣|旗袍|汉服/i },
  { tag: "极简风", categories: ["OUTFIT", "SCENE", "FULL"], pattern: /极简|minimalist/i },

  // === OUTFIT: 上装 / 外套 ===
  { tag: "针织衫", categories: ["OUTFIT", "FULL"], pattern: /针织|knit/i },
  { tag: "开衫", categories: ["OUTFIT"], pattern: /开衫|cardigan/i },
  { tag: "夹克", categories: ["OUTFIT", "FULL"], pattern: /夹克|jacket/i },
  { tag: "大衣", categories: ["OUTFIT"], pattern: /大衣|coat\b/i },
  { tag: "风衣", categories: ["OUTFIT", "FULL"], pattern: /风衣|trench/i },
  { tag: "衬衫", categories: ["OUTFIT"], pattern: /衬衫|衬衣|blouse|shirt/i },
  { tag: "毛衣", categories: ["OUTFIT"], pattern: /毛衣|sweater/i },
  { tag: "卫衣", categories: ["OUTFIT"], pattern: /卫衣|hoodie|sweatshirt/i },
  { tag: "吊带", categories: ["OUTFIT"], pattern: /吊带|camisole|tank top/i },
  { tag: "西装", categories: ["OUTFIT"], pattern: /西装|blazer|suit/i },
  { tag: "马甲", categories: ["OUTFIT"], pattern: /马甲|vest/i },
  { tag: "T恤", categories: ["OUTFIT"], pattern: /t恤|t-shirt|tee\b/i },

  // === OUTFIT: 裙装 / 裤装 ===
  { tag: "连衣裙", categories: ["OUTFIT"], pattern: /连衣裙|dress\b/i },
  { tag: "短裙", categories: ["OUTFIT"], pattern: /短裙|mini skirt/i },
  { tag: "长裙", categories: ["OUTFIT"], pattern: /长裙|long skirt|maxi skirt/i },
  { tag: "牛仔裤", categories: ["OUTFIT"], pattern: /牛仔|denim|jeans/i },
  { tag: "短裤", categories: ["OUTFIT"], pattern: /短裤|shorts/i },
  { tag: "长裤", categories: ["OUTFIT"], pattern: /长裤|西裤|阔腿裤|trousers|pants/i },

  // === OUTFIT: 材质 / 元素 / 鞋包配饰 ===
  { tag: "蕾丝", categories: ["OUTFIT"], pattern: /蕾丝|lace/i },
  { tag: "碎花", categories: ["OUTFIT"], pattern: /碎花|floral/i },
  { tag: "皮质", categories: ["OUTFIT"], pattern: /皮质|皮衣|leather/i },
  { tag: "连裤袜", categories: ["OUTFIT"], pattern: /连裤袜|丝袜|黑丝|tights|pantyhose/i },
  { tag: "高跟鞋", categories: ["OUTFIT"], pattern: /高跟鞋|heels/i },
  { tag: "运动鞋", categories: ["OUTFIT"], pattern: /运动鞋|sneakers/i },
  { tag: "靴子", categories: ["OUTFIT"], pattern: /靴子|长靴|短靴|boots/i },
  { tag: "手提包", categories: ["OUTFIT"], pattern: /手提包|托特包|handbag|tote|\bbag\b/i },
  { tag: "贝雷帽", categories: ["OUTFIT"], pattern: /贝雷帽|beret/i },

  // === SUBJECT: 发型 / 刘海 / 发色 ===
  { tag: "波波头", categories: ["SUBJECT"], pattern: /波波头|波波|\bbob\b/i },
  { tag: "直发", categories: ["SUBJECT"], pattern: /直发|straight hair|straight bob/i },
  { tag: "卷发", categories: ["SUBJECT"], pattern: /卷发|烫|wavy|curly|perm/i },
  { tag: "狼尾", categories: ["SUBJECT"], pattern: /狼尾|wolf cut/i },
  { tag: "马尾", categories: ["SUBJECT"], pattern: /(?<!双)马尾|ponytail/i },
  { tag: "双马尾", categories: ["SUBJECT"], pattern: /双马尾|twintails/i },
  { tag: "丸子头", categories: ["SUBJECT"], pattern: /丸子头|bun\b/i },
  { tag: "无刘海", categories: ["SUBJECT"], pattern: /无刘海|no bangs/i },
  { tag: "空气刘海", categories: ["SUBJECT"], pattern: /空气刘海|see-through bangs|wispy bangs/i },
  { tag: "齐刘海", categories: ["SUBJECT"], pattern: /齐刘海|blunt bangs/i },
  { tag: "八字刘海", categories: ["SUBJECT"], pattern: /八字刘海|curtain bangs/i },
  { tag: "斜刘海", categories: ["SUBJECT"], pattern: /斜刘海|side-swept bangs|side bangs/i },
  { tag: "黑发", categories: ["SUBJECT", "FULL"], pattern: /黑发|黑长发|black hair/i },
  { tag: "棕发", categories: ["SUBJECT"], pattern: /棕|栗子|brown hair|chestnut|marron/i },
  { tag: "浅发色", categories: ["SUBJECT", "FULL"], pattern: /奶茶|金发|银发|铂金|blonde|platinum|silver hair/i },
  { tag: "挑染", categories: ["SUBJECT"], pattern: /挑染|highlight/i },

  // === SUBJECT: 风格 / 光线 / 构图 ===
  { tag: "自拍风", categories: ["SUBJECT"], pattern: /自拍|selfie/i },
  { tag: "纯色背景", categories: ["SUBJECT"], pattern: /纯色背景|浅灰纯色|solid background|grey background/i },
  { tag: "自然光", categories: ["SUBJECT", "POSE", "SCENE", "FULL"], pattern: /自然光|natural light/i },
  { tag: "棚拍肖像", categories: ["SUBJECT"], pattern: /半身肖像|head-and-shoulders portrait/i },
  { tag: "亚裔女性", categories: ["SUBJECT", "FULL"], pattern: /亚洲年轻女性|东亚女性|asian woman|east asian female/i },

  // === POSE: 姿态 / 视角 / 动作 ===
  { tag: "正面", categories: ["POSE"], pattern: /正面|front view/i },
  { tag: "侧面", categories: ["POSE"], pattern: /侧面|side view/i },
  { tag: "俯拍", categories: ["POSE"], pattern: /俯拍|high angle|from above/i },
  { tag: "仰拍", categories: ["POSE"], pattern: /仰拍|low angle|from below/i },
  { tag: "双手动作", categories: ["POSE"], pattern: /双手|both hands/i },
  { tag: "单手动作", categories: ["POSE"], pattern: /单手|one hand/i },
  { tag: "叉腰", categories: ["POSE", "FULL"], pattern: /叉腰|hand on hip|hands on hips/i },
  { tag: "托腮", categories: ["POSE"], pattern: /托腮|chin in hand/i },
  { tag: "撩发", categories: ["POSE"], pattern: /撩发|hair up|touching hair/i },
  { tag: "比心", categories: ["POSE", "FULL"], pattern: /比心|heart hands/i },
  { tag: "回眸", categories: ["POSE", "FULL"], pattern: /回眸|looking back/i },
  { tag: "坐姿", categories: ["POSE"], pattern: /坐姿|斜坐|sitting|seated/i },
  { tag: "站姿", categories: ["POSE"], pattern: /站姿|standing/i },
  { tag: "躺卧", categories: ["POSE"], pattern: /躺卧|半躺|俯卧|仰卧|lying|reclining/i },
  { tag: "跪立", categories: ["POSE"], pattern: /跪立|跪姿|kneeling/i },
  { tag: "蹲姿", categories: ["POSE"], pattern: /蹲姿|squatting/i },

  // === SCENE: 空间 / 时段 / 天气 / 氛围 ===
  { tag: "室内", categories: ["SCENE"], pattern: /室内|客厅|美术馆|indoor|interior/i },
  { tag: "户外", categories: ["SCENE"], pattern: /户外|街道|天台|雪原|森林|outdoor|street|rooftop/i },
  { tag: "白天", categories: ["SCENE"], pattern: /白天|晴天|daytime|daylight/i },
  { tag: "夜景", categories: ["SCENE"], pattern: /夜景|午夜|霓虹|night|midnight|neon/i },
  { tag: "黄金时刻", categories: ["SCENE", "FULL"], pattern: /日落|黄昏|黄金时刻|sunset|golden hour/i },
  { tag: "雨雪天气", categories: ["SCENE"], pattern: /细雨|雨夜|雪原|积雪|rain|snow/i },
  { tag: "建筑空间", categories: ["SCENE"], pattern: /建筑|混凝土|美术馆|墙段|architectural|gallery/i },
  { tag: "影棚", categories: ["SCENE", "POSE", "FULL"], pattern: /影棚|studio/i },
];

async function fetchPage(page: number, pageSize = 60): Promise<{ items: RemotePrompt[]; total: number; pageSize: number }> {
  const res = await fetch(`${BASE_URL}/api/v1/prompts?page=${page}&pageSize=${pageSize}&sort=latest`, {
    headers: { Authorization: `Bearer ${TOKEN}` },
  });
  if (!res.ok) throw new Error(`GET page ${page} failed: HTTP ${res.status}`);
  return res.json();
}

async function patchTags(id: string, tags: string[], attempt = 1): Promise<boolean> {
  try {
    const res = await fetch(`${BASE_URL}/api/v1/prompts/${id}`, {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ tags: tags.slice(0, 20) }),
    });
    if (res.ok) {
      await res.body?.cancel();
      return true;
    }
    const text = await res.text().catch(() => "");
    if (attempt < 3 && (res.status >= 500 || res.status === 429)) {
      await new Promise((r) => setTimeout(r, 400 * attempt));
      return patchTags(id, tags, attempt + 1);
    }
    console.error(`PATCH ${id} failed: HTTP ${res.status} ${text.slice(0, 120)}`);
    return false;
  } catch (err) {
    if (attempt < 3) {
      await new Promise((r) => setTimeout(r, 400 * attempt));
      return patchTags(id, tags, attempt + 1);
    }
    console.error(`PATCH ${id} error:`, err instanceof Error ? err.message : err);
    return false;
  }
}

async function main() {
  const startPage = Math.max(1, Number(process.env.START_PAGE || 1));
  const first = await fetchPage(startPage, 60);
  const actualPageSize = first.pageSize || 60;
  const totalPages = Math.ceil(first.total / actualPageSize);
  const allItems: RemotePrompt[] = [...first.items];

  console.log(`Remote total=${first.total}, pageSize=${actualPageSize}, pages=${startPage}..${totalPages}. Fetching metadata...`);
  let nextPage = startPage + 1;
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      while (true) {
        const p = nextPage++;
        if (p > totalPages) break;
        const data = await fetchPage(p, actualPageSize);
        allItems.push(...data.items);
      }
    })
  );

  const updates: Array<{ id: string; tags: string[] }> = [];
  for (const item of allItems) {
    const existing = item.tags.map((t) => t.name);
    const existingLower = new Set(existing.map((t) => t.toLowerCase()));
    const haystack = `${item.title}\n${item.promptZh}\n${item.promptEn}`;
    const merged = [...existing];

    for (const rule of RULES) {
      if (rule.categories && !rule.categories.includes(item.category)) continue;
      if (!rule.pattern.test(haystack)) continue;
      if (!existingLower.has(rule.tag.toLowerCase())) {
        existingLower.add(rule.tag.toLowerCase());
        merged.push(rule.tag);
      }
    }

    if (merged.length > existing.length) {
      updates.push({ id: item.id, tags: merged });
    }
  }

  console.log(`Scanned ${allItems.length} remote prompts. Need to update ${updates.length} prompts (already up-to-date: ${allItems.length - updates.length}).`);
  if (updates.length === 0) return;

  let idx = 0;
  let ok = 0;
  let err = 0;
  const startedAt = Date.now();

  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (true) {
        const i = idx++;
        if (i >= updates.length) break;
        const u = updates[i];
        const success = await patchTags(u.id, u.tags);
        if (success) ok++;
        else err++;

        const done = ok + err;
        if (done % 500 === 0 || done === updates.length) {
          const sec = ((Date.now() - startedAt) / 1000).toFixed(1);
          console.log(`PATCH progress: ${done}/${updates.length} (ok=${ok}, err=${err}) [${sec}s]`);
        }
      }
    })
  );

  console.log(`Remote tagging complete: ok=${ok}, err=${err}`);
  if (err > 0) process.exit(1);
}

main();
