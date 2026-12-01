import type {
  AiProviderCapability,
  PromptSortOption,
  RegistrationMode,
  Visibility,
} from "@/types/api";

export const CATEGORY_META: Record<
  string,
  { zh: string; en?: string; dot: string }
> = {
  POSE: { zh: "姿势", en: "Pose", dot: "bg-accent" },
  OUTFIT: { zh: "服装", en: "Outfit", dot: "bg-rose-300" },
  SUBJECT: { zh: "人物", en: "Subject", dot: "bg-sky-300" },
  EXPRESSION: { zh: "表情", en: "Expression", dot: "bg-orange-300" },
  HAIR: { zh: "头发", en: "Hair", dot: "bg-cyan-300" },
  SCENE: { zh: "场景", en: "Scene", dot: "bg-emerald-300" },
  FULL: { zh: "完整提示词", en: "Full", dot: "bg-violet-300" },
};

const DYNAMIC_CATEGORY_DOTS = [
  "bg-cyan-300",
  "bg-indigo-300",
  "bg-teal-300",
  "bg-orange-300",
  "bg-pink-300",
  "bg-lime-300",
] as const;

export function getCategoryMeta(category: string): { zh: string; en?: string; dot: string } {
  const builtin = Object.hasOwn(CATEGORY_META, category) ? CATEGORY_META[category] : undefined;
  if (builtin) return builtin;
  let hash = 0;
  for (let i = 0; i < category.length; i++) {
    hash = (hash * 31 + category.charCodeAt(i)) >>> 0;
  }
  return {
    zh: category,
    dot: DYNAMIC_CATEGORY_DOTS[hash % DYNAMIC_CATEGORY_DOTS.length],
  };
}

export const VISIBILITY_META: Record<
  Visibility,
  { label: string; desc: string }
> = {
  PUBLIC: { label: "公开", desc: "访客免登录可浏览与复制" },
  AUTH_ONLY: { label: "仅登录", desc: "登录用户可见并可复用" },
  PRIVATE: { label: "私有", desc: "仅创建者与管理员可见" },
};

export const REGISTRATION_META: Record<
  RegistrationMode,
  { label: string; desc: string }
> = {
  OPEN: { label: "开放注册", desc: "任何人都可以自助注册账号" },
  INVITE_ONLY: { label: "邀请码注册", desc: "需持有有效邀请码才能注册" },
  ADMIN_ONLY: { label: "仅管理员开号", desc: "关闭自助注册，由管理员创建账号" },
};

export const SORT_META: Record<Exclude<PromptSortOption, "oldest">, string> = {
  latest: "最新",
  popular: "最多复制",
  featured: "精选",
};

export const AI_CAPABILITY_META: Record<
  AiProviderCapability,
  { label: string; shortLabel: string }
> = {
  IMAGE: { label: "仅生图", shortLabel: "生图" },
  CHAT: { label: "对话 / 润色", shortLabel: "对话" },
  BOTH: { label: "生图 + 对话兼用", shortLabel: "兼用" },
};

export type AiProviderFilterTab = "ALL" | "IMAGE" | "CHAT";

export function matchesProviderTab(
  capability: AiProviderCapability | undefined,
  tab: AiProviderFilterTab
): boolean {
  if (tab === "ALL") return true;
  const cap = capability ?? "BOTH";
  return cap === "BOTH" || cap === tab;
}

export function formatBytes(bytes: number) {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const v = bytes / Math.pow(1024, i);
  return `${v >= 100 || i === 0 ? v.toFixed(0) : v.toFixed(1)} ${units[i]}`;
}

export function formatDate(ts: number | null | undefined, withTime = false) {
  if (!ts) return "—";
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return withTime ? `${date} ${pad(d.getHours())}:${pad(d.getMinutes())}` : date;
}

export function formatRelative(ts: number | null | undefined) {
  if (!ts) return "—";
  const diff = Date.now() - ts;
  const m = Math.floor(diff / 60000);
  if (m < 1) return "刚刚";
  if (m < 60) return `${m} 分钟前`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} 小时前`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d} 天前`;
  return formatDate(ts);
}

export async function copyText(text: string) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through */
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}
