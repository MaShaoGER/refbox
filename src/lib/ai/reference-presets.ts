import type { PromptCategory } from "@/types/api";

export interface ReferenceRolePreset {
  key: string;
  label: string;
  enLabel: string;
  accentClass: string;
  badgeClass: string;
  defaultCategory: PromptCategory | "ALL" | "NONE";
  placeholderZh: string;
  basePromptZh: string;
  driverInstruction: string;
}

export const REFERENCE_ROLE_PRESETS: readonly ReferenceRolePreset[] = [
  {
    key: "source",
    label: "基准原图",
    enLabel: "Base Source",
    accentClass: "text-amber",
    badgeClass: "border-amber/40 bg-amber/12 text-amber",
    defaultCategory: "ALL",
    placeholderZh:
      "描述需要基于原图修改的具体内容，例如：保留人物与构图，改为暖色调棚拍逆光…",
    basePromptZh: "【基准原图】保持原图主体与构图不变，在此基础上进行修改：",
    driverInstruction:
      "This is the base image to edit; preserve its unmentioned composition, background, and identity unless modified by the instructions or other references.",
  },
  {
    key: "subject",
    label: "人物",
    enLabel: "Subject",
    accentClass: "text-sky-300",
    badgeClass: "border-sky-400/35 bg-sky-400/10 text-sky-300",
    defaultCategory: "SUBJECT",
    placeholderZh:
      "描述人物年龄、五官特征、气质，或说明如何参考人物图…",
    basePromptZh: "【人物】保留参考图的人物五官、脸型与发色特征",
    driverInstruction:
      "Preserve this person's facial identity, bone structure, hair, age, and skin tone.",
  },
  {
    key: "pose",
    label: "姿势",
    enLabel: "Pose",
    accentClass: "text-amber",
    badgeClass: "border-amber/35 bg-amber/10 text-amber",
    defaultCategory: "POSE",
    placeholderZh:
      "描述身体姿态、手部动作、朝向与机位构图，例如：侧身回眸，中景平拍…",
    basePromptZh: "【姿势】复刻参考图的身体姿态、手部动作与机位构图",
    driverInstruction:
      "Match this exact body posture, limb placement, head angle, and camera framing.",
  },
  {
    key: "outfit",
    label: "服装",
    enLabel: "Outfit",
    accentClass: "text-rose-300",
    badgeClass: "border-rose-400/35 bg-rose-400/10 text-rose-300",
    defaultCategory: "OUTFIT",
    placeholderZh:
      "描述服装款式、颜色与材质细节，例如：驼色羊绒大衣配米白高领针织衫…",
    basePromptZh: "【服装】穿戴参考图的服装款式、版型配色与面料细节",
    driverInstruction:
      "Dress the subject in this exact outfit, garment silhouette, color palette, and fabric details.",
  },
  {
    key: "expression",
    label: "表情",
    enLabel: "Expression",
    accentClass: "text-violet-300",
    badgeClass: "border-violet-400/35 bg-violet-400/10 text-violet-300",
    defaultCategory: "EXPRESSION",
    placeholderZh:
      "描述面部神态、眼神方向与情绪氛围，例如：温柔浅笑，眼神自然直视镜头…",
    basePromptZh: "【表情】匹配参考图的面部神态、眼神方向与情绪氛围",
    driverInstruction:
      "Match this exact facial expression, gaze direction, and emotional mood.",
  },
  {
    key: "scene",
    label: "场景",
    enLabel: "Scene",
    accentClass: "text-emerald-300",
    badgeClass: "border-emerald-400/35 bg-emerald-400/10 text-emerald-300",
    defaultCategory: "SCENE",
    placeholderZh:
      "描述环境地点、背景元素与空间层次，例如：雨后东京街头霓虹夜景，浅景深虚化…",
    basePromptZh: "【场景】复用参考图的背景环境、空间透视与整体氛围",
    driverInstruction:
      "Use this reference for the background environment, spatial perspective, and setting atmosphere.",
  },
  {
    key: "lighting",
    label: "光影",
    enLabel: "Lighting",
    accentClass: "text-yellow-300",
    badgeClass: "border-yellow-400/35 bg-yellow-400/10 text-yellow-200",
    defaultCategory: "NONE",
    placeholderZh:
      "描述布光方向、色温与画面质感，例如：黄金时刻侧逆光，温暖发丝光，轻度胶片颗粒…",
    basePromptZh: "【光影】遵循参考图的布光方向、色温与画面质感",
    driverInstruction:
      "Replicate this reference's lighting direction, color temperature, contrast, and photographic texture.",
  },
  {
    key: "hair_makeup",
    label: "发型/妆容",
    enLabel: "Hair & Makeup",
    accentClass: "text-pink-300",
    badgeClass: "border-pink-400/35 bg-pink-400/10 text-pink-300",
    defaultCategory: "HAIR",
    placeholderZh:
      "描述发型轮廓与妆面风格，例如：微卷锁骨发，清透伪素颜裸妆…",
    basePromptZh: "【发型/妆容】参考该图的发型轮廓与妆面风格",
    driverInstruction:
      "Apply the hairstyle silhouette, hair styling, and makeup look from this reference.",
  },
] as const;

export function getReferenceRolePreset(
  key: string
): ReferenceRolePreset | undefined {
  return REFERENCE_ROLE_PRESETS.find((p) => p.key === key);
}

/**
 * Generates the editable base prompt line automatically inserted into the
 * required scene prompt box when a user adds a visual reference (Option 1).
 */
export function buildAutoBasePromptLine(
  roleKey: string,
  roleLabel: string,
  occurrenceIndex = 1
): string {
  const preset = getReferenceRolePreset(roleKey);
  if (preset) {
    if (occurrenceIndex > 1) {
      return preset.basePromptZh.replace(
        `【${preset.label}】`,
        `【${preset.label} #${occurrenceIndex}】`
      );
    }
    return preset.basePromptZh;
  }
  const cleanLabel = roleLabel.trim() || "参考";
  const tag =
    occurrenceIndex > 1 ? `【${cleanLabel} #${occurrenceIndex}】` : `【${cleanLabel}】`;
  return `${tag}参考该图的${cleanLabel}元素与细节`;
}
