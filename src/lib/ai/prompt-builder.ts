import type {
  AiAssistAction,
  GenerationMode,
  PromptCategory,
} from "@/types/api";
import { getReferenceRolePreset } from "./reference-presets";
import type { InputReferenceImage } from "./types";

/**
 * Builds the final prompt sent to multimodal image models so that dynamic
 * role-tagged visual references and edits behave consistently across drivers.
 */
export function buildGenerationPrompt(input: {
  mode: GenerationMode;
  userPrompt: string;
  negativePrompt?: string;
  aspectRatio?: string | null;
  references: InputReferenceImage[];
}): string {
  const cleanPrompt = input.userPrompt.trim();
  const cleanNeg = input.negativePrompt?.trim() || "";
  const ratioLine = input.aspectRatio?.trim()
    ? `Target aspect ratio: ${input.aspectRatio.trim()}.`
    : "";

  if (input.references.length > 0) {
    const slotLines = input.references.map((ref, idx) => {
      const preset = getReferenceRolePreset(ref.slot);
      const roleHeader = preset
        ? preset.enLabel.toUpperCase()
        : (ref.roleLabel || ref.slot).toUpperCase();
      const guidance = preset
        ? preset.driverInstruction
        : `Apply the "${ref.roleLabel || ref.slot}" visual characteristics and details from this reference.`;
      return `- Reference ${idx + 1} (${roleHeader}): ${guidance}`;
    });

    const hasSource = input.references.some((r) => r.slot === "source");
    const intro = hasSource
      ? "Edit the base source image while incorporating the visual references listed below:"
      : "Create a single cohesive, photorealistic high-resolution photograph combining the following visual references:";

    const parts = [
      intro,
      ...slotLines,
      cleanPrompt ? `Scene & direction prompt: ${cleanPrompt}` : "",
      ratioLine,
      cleanNeg ? `Avoid the following elements: ${cleanNeg}` : "",
    ].filter(Boolean);
    return parts.join("\n");
  }

  // Pure TEXT2IMG
  const parts = [cleanPrompt];
  if (ratioLine && !cleanPrompt.includes(input.aspectRatio!.trim())) {
    parts.push(ratioLine);
  }
  if (cleanNeg) parts.push(`Avoid: ${cleanNeg}`);
  return parts.join("\n");
}

const VALID_CATEGORIES = new Set<PromptCategory>([
  "POSE",
  "OUTFIT",
  "SUBJECT",
  "EXPRESSION",
  "HAIR",
  "SCENE",
  "FULL",
]);

export function buildAssistPrompts(input: {
  action: AiAssistAction;
  prompt?: string;
  promptZh?: string;
  promptEn?: string;
  category?: PromptCategory;
}): { system: string; user: string } {
  const system =
    "You are an expert AI photography & visual prompt engineer for RefBox. Always reply with a single valid JSON object only (no markdown explanation outside JSON).";

  if (input.action === "caption" || input.action === "prepare") {
    const idea = [input.prompt, input.promptZh, input.promptEn].map((part) => part?.trim()).filter(Boolean).join("\n");
    return {
      system,
      user: [
        input.action === "caption"
          ? "Analyze the attached reference image for an AI visual prompt library."
          : "Prepare an image generation draft for a visual prompt library. Prioritize the creator's description and use the attached image, when present, for visual context.",
        input.action === "prepare" && idea ? `Creator description: ${idea}` : "",
        "Return a JSON object with exact keys:",
        "- title: concise Chinese title (4-18 chars) summarizing the shot",
        '- category: one of "POSE", "OUTFIT", "SUBJECT", "EXPRESSION", "HAIR", "SCENE", "FULL"',
        "- promptZh: rich, natural Chinese image generation prompt describing subject, pose, outfit, lighting, camera angle, and mood",
        "- promptEn: accurate English image generation prompt matching promptZh",
        "- negativePrompt: concise English negative prompt (e.g. lowres, blurry, extra fingers, watermark)",
        "- tags: array of 3-6 concise Chinese/English tags (without #)",
      ].filter(Boolean).join("\n"),
    };
  }

  if (input.action === "translate") {
    const zh = input.promptZh?.trim() || "";
    const en = input.promptEn?.trim() || "";
    const fallback = input.prompt?.trim() || "";
    return {
      system,
      user: [
        "Translate and align the visual generation prompt cleanly between Chinese and English while preserving photography, lighting, pose, and outfit terminology.",
        zh ? `Chinese prompt: ${zh}` : "",
        en ? `English prompt: ${en}` : "",
        !zh && !en && fallback ? `Source prompt: ${fallback}` : "",
        "Return JSON with exact keys: promptZh (string), promptEn (string).",
      ]
        .filter(Boolean)
        .join("\n"),
    };
  }

  // enhance
  const seed = [
    input.prompt?.trim(),
    input.promptZh?.trim(),
    input.promptEn?.trim(),
  ]
    .filter(Boolean)
    .join(" | ");

  return {
    system,
    user: [
      `Polish and expand the following visual prompt${input.category ? ` (category: ${input.category})` : ""} into studio-quality bilingual prompts with clear composition, lighting, lens, pose, and fabric details.`,
      `Input idea: ${seed}`,
      "Return JSON with exact keys: promptZh (string), promptEn (string), negativePrompt (string), tags (array of 3-5 short tags).",
    ].join("\n"),
  };
}

export function extractJsonFromText(raw: string): Record<string, unknown> {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error("模型返回内容为空");
  }

  // 1. Direct JSON parse
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // continue
  }

  // 2. Strip markdown code fences
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch?.[1]) {
    try {
      const parsed = JSON.parse(fenceMatch[1].trim());
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // continue
    }
  }

  // 3. Locate outermost {...}
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    const candidate = trimmed.slice(firstBrace, lastBrace + 1);
    const parsed = JSON.parse(candidate);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  }

  throw new Error("无法从 AI 响应中解析结构化 JSON");
}

export function sanitizeCategory(val: unknown): PromptCategory | undefined {
  if (typeof val === "string") {
    const upper = val.trim().toUpperCase() as PromptCategory;
    if (VALID_CATEGORIES.has(upper)) return upper;
  }
  return undefined;
}

export function sanitizeTags(val: unknown): string[] | undefined {
  if (!Array.isArray(val)) return undefined;
  const cleaned = Array.from(
    new Set(
      val
        .filter((x): x is string => typeof x === "string")
        .map((s) => s.trim().replace(/^#/, ""))
        .filter((s) => s.length > 0 && s.length <= 30)
    )
  ).slice(0, 8);
  return cleaned.length > 0 ? cleaned : undefined;
}
