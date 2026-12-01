import type { QuickTagConfigMap } from "@/types/api";

export const NSFW_TAG_KEYWORDS = [
  "nsfw",
  "r18",
  "r-18",
  "18+",
  "adult",
  "nude",
  "nudity",
  "explicit",
  "lewd",
  "erotic",
  "ecchi",
  "hentai",
  "裸体",
  "色情",
  "成人",
  "限制级",
  "敏感",
  "大尺度",
  "私房",
  "情趣",
] as const;

const NSFW_TAG_SET = new Set<string>(NSFW_TAG_KEYWORDS);

export function isNsfwTagName(name: string): boolean {
  const normalized = name.trim().toLowerCase();
  if (!normalized) return false;
  return NSFW_TAG_SET.has(normalized);
}

export function isPromptNsfw(item: {
  isNsfw?: boolean | null;
  tags?: Array<{ name: string }>;
}): boolean {
  if (item.isNsfw) return true;
  return Boolean(item.tags?.some((tag) => isNsfwTagName(tag.name)));
}

export function filterNsfwTags<T extends { name: string }>(list: T[]): T[] {
  return list.filter((tag) => !isNsfwTagName(tag.name));
}

export function filterQuickTagsForNsfw(
  config: QuickTagConfigMap
): QuickTagConfigMap {
  const next: QuickTagConfigMap = {};
  for (const [key, list] of Object.entries(config)) {
    next[key] = list.filter((name) => !isNsfwTagName(name));
  }
  return next;
}
