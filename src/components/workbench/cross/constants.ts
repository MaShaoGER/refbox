import type { GenerationBatchItemStatus, PromptCategory } from "@/types/api";

export const SHOT_SIZE_OPTIONS = ["特写", "近景", "中景", "全景", "远景"] as const;

export const CAMERA_ANGLE_OPTIONS = ["平视", "仰拍", "俯拍", "过肩", "荷兰角"] as const;

export const ASPECT_OPTIONS = ["1:1", "3:4", "4:3", "9:16", "16:9"] as const;

export const RESOLUTION_OPTIONS = ["1K", "2K", "4K"] as const;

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
