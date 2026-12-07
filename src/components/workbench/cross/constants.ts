import type { GenerationBatchItemStatus, PromptCategory } from "@/types/api";

export const SHOT_SIZE_OPTIONS = ["特写", "近景", "中景", "全景", "远景"] as const;

export const CAMERA_ANGLE_OPTIONS = ["平视", "仰拍", "俯拍", "过肩", "荷兰角"] as const;

export const ASPECT_OPTIONS = ["1:1", "3:4", "4:3", "9:16", "16:9"] as const;

export const RESOLUTION_OPTIONS = ["1K", "2K", "4K"] as const;

export interface BubbleStylePreset {
  label: string;
  value: string;
}

export const GLOBAL_BUBBLE_STYLE_PRESETS: readonly BubbleStylePreset[] = [
  {
    label: "圆角彩漫白泡",
    value: "日系彩漫白底细黑边圆角对话泡，清晰简体中文黑体字",
  },
  {
    label: "日漫竖排椭圆",
    value: "传统日漫白色细黑边椭圆对话泡，竖排清晰简体中文",
  },
  {
    label: "双色角色气泡",
    value: "按说话人区分淡蓝与淡紫细边框的圆角对话气泡，清晰简体中文",
  },
  {
    label: "极简旁白方框",
    value: "半透明白色细边矩形旁白框，简洁清晰简体中文",
  },
] as const;

export const PANEL_BUBBLE_STYLE_PRESETS: readonly BubbleStylePreset[] = [
  { label: "右上指向主角", value: "画面右上角气泡，尖角指向主角" },
  { label: "左上指向主角", value: "画面左上角气泡，尖角指向主角" },
  { label: "锯齿怒吼泡", value: "情绪激动的锯齿状吐槽/怒吼气泡" },
  { label: "虚线内心独白", value: "云朵/虚线边内心独白气泡" },
  { label: "上下双气泡", value: "顶部与底部交错排布双人对话气泡" },
] as const;

export interface PanelRefQuickRole {
  roleKey: string;
  roleLabel: string;
  defaultCategory: PromptCategory | "ALL";
}

export const PANEL_REF_QUICK_ROLES: readonly PanelRefQuickRole[] = [
  { roleKey: "subject", roleLabel: "人物", defaultCategory: "SUBJECT" },
  { roleKey: "pose", roleLabel: "姿势", defaultCategory: "POSE" },
  { roleKey: "outfit", roleLabel: "服装", defaultCategory: "OUTFIT" },
  { roleKey: "scene", roleLabel: "场景", defaultCategory: "SCENE" },
  { roleKey: "composition", roleLabel: "构图", defaultCategory: "STYLE" },
];

export const GLOBAL_REF_QUICK_ROLES: readonly PanelRefQuickRole[] = [
  { roleKey: "subject", roleLabel: "人物", defaultCategory: "SUBJECT" },
  { roleKey: "pose", roleLabel: "姿势", defaultCategory: "POSE" },
  { roleKey: "outfit", roleLabel: "服装", defaultCategory: "OUTFIT" },
  { roleKey: "scene", roleLabel: "场景", defaultCategory: "SCENE" },
  { roleKey: "composition", roleLabel: "构图", defaultCategory: "STYLE" },
  { roleKey: "style", roleLabel: "画风", defaultCategory: "STYLE" },
];

export const BATCH_ITEM_STATUS_META: Record<
  GenerationBatchItemStatus,
  { symbol: string; label: string; textClass: string }
> = {
  DONE: { symbol: "●", label: "DONE", textClass: "text-[#00B8A9]" },
  DRAFT: { symbol: "○", label: "DRAFT", textClass: "text-subtle" },
  DIRTY: { symbol: "◐", label: "DIRTY", textClass: "text-fg" },
  PENDING: { symbol: "◷", label: "QUEUE", textClass: "text-muted" },
  RUNNING: { symbol: "▸", label: "RUN", textClass: "text-[#FFC400] font-bold" },
  FAILED: { symbol: "✕", label: "ERR", textClass: "text-danger font-bold" },
};

export function mediaThumbUrl(mediaId: string): string {
  return `/api/media/${encodeURIComponent(mediaId)}?variant=thumb`;
}
