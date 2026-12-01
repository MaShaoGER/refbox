/**
 * Batch semantic tagging script for existing prompts in data/refbox.db.
 * Preserves all existing tags and appends matched semantic tags per category.
 *
 * Usage:
 *   npx tsx scripts/auto-tag-prompts.ts --dry-run
 *   npx tsx scripts/auto-tag-prompts.ts
 */
import Database from "better-sqlite3";
import crypto from "node:crypto";
import path from "node:path";

interface PromptRow {
  id: string;
  title: string;
  category: "POSE" | "OUTFIT" | "SUBJECT" | "SCENE" | "FULL";
  prompt_zh: string;
  prompt_en: string;
  notes: string;
}

interface Rule {
  tag: string;
  /** Applied only when prompt category is in this list (omit = all categories) */
  categories?: Array<PromptRow["category"]>;
  /** Match against combined lowercase text */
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

const TAG_PALETTE = [
  "#8b5cf6",
  "#ec4899",
  "#f59e0b",
  "#10b981",
  "#3b82f6",
  "#ef4444",
  "#06b6d4",
  "#f97316",
];

function pickTagColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return TAG_PALETTE[hash % TAG_PALETTE.length];
}

function slugifyTag(name: string): string {
  const trimmed = name.trim().toLowerCase();
  const slug = trimmed
    .replace(/[\s_]+/g, "-")
    .replace(/[^\p{L}\p{N}-]+/gu, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return slug || `tag-${Date.now().toString(36)}`;
}

function main() {
  const dryRun = process.argv.includes("--dry-run");
  const dbPath = path.resolve(process.cwd(), "data/refbox.db");
  const db = new Database(dbPath, { readonly: dryRun });

  const prompts = db
    .prepare("SELECT id, title, category, prompt_zh, prompt_en, notes FROM prompts")
    .all() as PromptRow[];

  const existingTagRows = db.prepare("SELECT id, name, slug FROM tags").all() as Array<{
    id: string;
    name: string;
    slug: string;
  }>;
  const tagByName = new Map(existingTagRows.map((t) => [t.name, t.id]));
  const tagBySlug = new Map(existingTagRows.map((t) => [t.slug, t.id]));

  const existingLinks = new Set<string>();
  for (const row of db.prepare("SELECT prompt_id, tag_id FROM prompt_tags").all() as Array<{
    prompt_id: string;
    tag_id: string;
  }>) {
    existingLinks.add(`${row.prompt_id}:${row.tag_id}`);
  }

  const addedCounts = new Map<string, number>();
  let touchedPrompts = 0;
  let totalLinksAdded = 0;

  const insertTag = dryRun
    ? null
    : db.prepare("INSERT INTO tags (id, name, slug, color, created_at) VALUES (?, ?, ?, ?, ?)");
  const insertLink = dryRun
    ? null
    : db.prepare("INSERT OR IGNORE INTO prompt_tags (prompt_id, tag_id) VALUES (?, ?)");

  const run = () => {
    const now = Date.now();
    for (const p of prompts) {
      const haystack = `${p.title}\n${p.prompt_zh}\n${p.prompt_en}`;
      let promptAdded = 0;

      for (const rule of RULES) {
        if (rule.categories && !rule.categories.includes(p.category)) continue;
        if (!rule.pattern.test(haystack)) continue;

        const slug = slugifyTag(rule.tag);
        let tagId = tagByName.get(rule.tag) ?? tagBySlug.get(slug);

        if (!tagId) {
          tagId = crypto.randomUUID();
          tagByName.set(rule.tag, tagId);
          tagBySlug.set(slug, tagId);
          if (insertTag) {
            insertTag.run(tagId, rule.tag, slug, pickTagColor(rule.tag), now);
          }
        }

        const linkKey = `${p.id}:${tagId}`;
        if (!existingLinks.has(linkKey)) {
          existingLinks.add(linkKey);
          if (insertLink) {
            insertLink.run(p.id, tagId);
          }
          addedCounts.set(rule.tag, (addedCounts.get(rule.tag) ?? 0) + 1);
          promptAdded++;
          totalLinksAdded++;
        }
      }

      if (promptAdded > 0) touchedPrompts++;
    }
  };

  if (dryRun) {
    run();
  } else {
    db.transaction(run)();
  }

  console.log(
    `[${dryRun ? "DRY-RUN" : "APPLIED"}] Scanned ${prompts.length} prompts, updated ${touchedPrompts} prompts, added ${totalLinksAdded} tag links across ${addedCounts.size} tags.`
  );
  const sorted = [...addedCounts.entries()].sort((a, b) => b[1] - a[1]);
  for (const [name, cnt] of sorted.slice(0, 35)) {
    console.log(`  + ${name}: ${cnt}`);
  }
  if (sorted.length > 35) {
    console.log(`  ... and ${sorted.length - 35} more tags`);
  }

  db.close();
}

main();
