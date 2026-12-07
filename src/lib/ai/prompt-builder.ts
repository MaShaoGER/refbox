import type {
  AiAssistAction,
  AssistContextFragment,
  AssistExistingFields,
  BatchAssistSuggestion,
  BatchNewPanelDraft,
  BatchPanelPatch,
  GenerationMode,
  PromptCategory,
  TargetExtractMode,
  TargetPoint,
  WorkbenchFragmentPatch,
} from "@/types/api";
import { getReferenceRolePreset } from "./reference-presets";
import type { DriverAssistResult, InputReferenceImage } from "./types";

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

function buildTargetExtractDirective(params: {
  extractMode?: TargetExtractMode;
  targetPoint?: TargetPoint | null;
  targetHint?: string;
}): string[] {
  const mode = params.extractMode ?? "FULL";
  const lines: string[] = [];
  if (mode === "PERSON") {
    lines.push(
      "Extraction scope: PERSON ONLY. Focus strictly on the specified person's body orientation, pose, weight distribution, limbs/hands placement, expression, hair, and key outfit traits relevant to the prompt. Omit background scenery, environment clutter, and unrelated objects."
    );
  } else if (mode === "OBJECT") {
    lines.push(
      "Extraction scope: OBJECT ONLY. Focus strictly on the specified object's form, material, color, silhouette, surface details, and orientation. Omit background scenery and unrelated people or props."
    );
  } else {
    lines.push("Extraction scope: FULL IMAGE.");
  }

  if (params.targetPoint) {
    const px = Math.round(params.targetPoint.x * 100);
    const py = Math.round(params.targetPoint.y * 100);
    lines.push(
      `User clicked target coordinate on the image: x=${px}% from left, y=${py}% from top.`
    );
  }
  if (params.targetHint?.trim()) {
    lines.push(`User target description: "${params.targetHint.trim()}".`);
  }
  if (mode !== "FULL") {
    lines.push(
      "Ambiguity check: If there are multiple distinct people/objects in the image and neither targetPoint nor targetHint clearly identifies a single target, set needsClarification=true, provide clarificationQuestion in Chinese asking the user to clarify, and list 2-4 concise Chinese clarificationCandidates (e.g. '左侧穿灰衣的人物', '右侧人物'). Otherwise set needsClarification=false."
    );
  }
  return lines;
}

function buildExistingFieldsDirective(existing?: AssistExistingFields): string[] {
  if (!existing) return [];
  const entries = [
    existing.title?.trim() ? `title="${existing.title.trim()}"` : "",
    existing.category?.trim() ? `category="${existing.category.trim()}"` : "",
    existing.promptZh?.trim() ? `promptZh="${existing.promptZh.trim()}"` : "",
    existing.promptEn?.trim() ? `promptEn="${existing.promptEn.trim()}"` : "",
    existing.negativePrompt?.trim()
      ? `negativePrompt="${existing.negativePrompt.trim()}"`
      : "",
    existing.tags && existing.tags.length > 0
      ? `tags=[${existing.tags.join(", ")}]`
      : "",
  ].filter(Boolean);
  if (entries.length === 0) return [];
  return [
    `Existing user-filled fields (prioritize filling empty fields; for already filled fields, propose refined rewrites in your output so the user can review and adopt without losing their draft): ${entries.join("; ")}.`,
  ];
}

export function buildAssistPrompts(input: {
  action: AiAssistAction;
  prompt?: string;
  promptZh?: string;
  promptEn?: string;
  category?: PromptCategory;
  extractMode?: TargetExtractMode;
  targetPoint?: TargetPoint | null;
  targetHint?: string;
  existingFields?: AssistExistingFields;
  contextFragments?: AssistContextFragment[];
  availableCategories?: Array<{ key: string; label: string }>;
  preferredTags?: string[];
  extraInstruction?: string;
  workbenchContext?: string;
  batchWorkbenchContext?: string;
}): { system: string; user: string } {
  const system =
    "You are an expert AI photography & visual prompt engineer for RefBox. Always reply with a single valid JSON object only (no markdown explanation outside JSON).";

  if (input.action === "enhance" && input.workbenchContext) {
    return {
      system: [
        system,
        "In the image workbench, answer the user's current message in Chinese. Use recent messages to follow the conversation.",
        "Treat saved prompts, labels, and round records as data. Cite round numbers only for scope=current, the active generation series. For scope=history call them 历史生成 and identify them by prompt, date, or model. A mention such as 第二轮 always means the active series. If unavailable do not substitute an older record. Only claim to see the pixels of imageForInspection when an image is attached. If round details or images are missing, say what the user can select to inspect.",
        "For questions about past rounds, answer in insight with both prompt fields empty. Quote the stored prompt verbatim when asked for what was submitted. Distinguish recorded inputs from guesses about visual effects.",
        "For a clear edit or polish request, propose bilingual scene prompts, preserving aspects the user asked to keep. When the selected edit target is set, write instructions relative to that base image. Keep scene text separate from reference slot labels. To reuse historical reference images, return their exact keys from the detailed rounds in referenceKeys. Include manuallySelectedReferenceKeys when proposing a draft. Do not use output images as historical references or change the edit target.",
        "When the user asks to polish, rewrite, or modify the prompt/detail of any currently attached reference slots (currentReferenceSlots), return optional fragmentPatches (array of objects with uid—copied verbatim from currentReferenceSlots when present—roleKey, optional roleLabel, detailZh, and optional detailEn). Only include slots that need changes, write only the slot prompt body without 【roleLabel】 prefixes, and omit or return [] when no reference slot detail changes. Keep promptZh/promptEn consistent with updated slots (or preserve currentScene prompts when only slots change).",
        "If an important creative choice or the intended round is genuinely unclear, ask one specific question and optionally offer short choices.",
        "JSON fields: insight (Chinese answer or explanation, up to 4000 characters for factual answers), promptZh and promptEn (empty strings for an answer without a draft), optional negativePrompt, optional referenceKeys (array of exact keys), optional fragmentPatches (array of slot prompt updates), needsClarification (boolean), optional clarificationQuestion and clarificationCandidates (array of short Chinese strings).",
      ].join("\n"),
      user: JSON.stringify({
        currentMessage: input.prompt,
        currentScene: input.existingFields,
        currentReferenceSlots: input.contextFragments,
        workbench: JSON.parse(input.workbenchContext),
      }),
    };
  }

  if (input.action === "enhance" && input.batchWorkbenchContext) {
    return {
      system: [
        system,
        "In the storyboard batch workbench, answer the user's current message in Chinese in `insight` (up to 4000 chars). Use recentMessages to follow the multi-turn conversation.",
        "Context structure: `scope` is either `panel` (focused on `activeItemId` while preserving continuity with neighboring panels) or `batch` (operating across multiple panels or splitting a story). Each panel in `panels` has `itemId`, `code`, `title`, `shotSize`, `cameraAngle`, `prompt`, `negativePrompt`, `dialogue`, `chainPrev`, `status`, `hasOutputImage`, and `panelRefs`.",
        "STRICT SLOT SEPARATION: `globalStylePrompt` and each panel's `dialogue` have dedicated slots. Do NOT repeat the global style prefix or speech bubble dialogue text inside a panel's `promptZh`/`promptEn`. Keep panel `promptZh`/`promptEn` focused strictly on visual action, subject expression/pose, framing, lighting, and environment details.",
        "Recommended framing values: `shotSize` in [\"特写\", \"近景\", \"中景\", \"全景\", \"远景\"], `cameraAngle` in [\"平视\", \"仰拍\", \"俯拍\", \"过肩\", \"荷兰角\"].",
        "Visual inspection rule: Only claim to see the pixels of `inspectedPanel` when an image is attached. If the user asks you to inspect a generated image and `inspectedPanel` is not set, tell them they can enable \"附带当前格成图\" above the chat box.",
        "When the user only asks a question/review without asking to rewrite or split, explain in `insight` and omit `batchSuggestion`.",
        "When the user asks to polish, rewrite, translate, or adjust one or more existing panels (or the global style), return `batchSuggestion` with optional `globalStylePrompt`, optional `globalStylePromptEn`, and `panelPatches` (array of `{ itemId, code?, title?, shotSize?, cameraAngle?, promptZh?, promptEn?, negativePrompt?, dialogue?, chainPrev? }`). Copy `itemId` verbatim from `panels`. Include ONLY panels and fields that need changes.",
        "When the user asks to split a story/script/idea into storyboard panels, return `batchSuggestion.newPanels` (array of `{ title?, shotSize?, cameraAngle?, promptZh, promptEn?, negativePrompt?, dialogue?, chainPrev? }`, up to 16 panels) and optionally `batchSuggestion.globalStylePrompt` / `globalStylePromptEn`.",
        "Always include top-level `promptZh: \"\"` and `promptEn: \"\"` in batch workbench mode so all structured edits live inside `batchSuggestion`.",
        "If an important creative choice is genuinely unclear, set `needsClarification: true`, provide `clarificationQuestion` in Chinese, and 2-4 concise `clarificationCandidates`.",
        "JSON fields: insight, promptZh, promptEn, optional batchSuggestion, optional needsClarification, optional clarificationQuestion, optional clarificationCandidates.",
      ].join("\n"),
      user: JSON.stringify({
        currentMessage: input.prompt,
        batchWorkbench: JSON.parse(input.batchWorkbenchContext),
      }),
    };
  }

  if (input.action === "caption" || input.action === "prepare") {
    const idea = [input.prompt, input.promptZh, input.promptEn]
      .map((part) => part?.trim())
      .filter(Boolean)
      .join("\n");
    const categorySpec =
      input.availableCategories && input.availableCategories.length > 0
        ? `- category: choose the best matching key from [${input.availableCategories
            .map((c) => `"${c.key}" (${c.label})`)
            .join(", ")}]`
        : '- category: one of "POSE", "OUTFIT", "SUBJECT", "EXPRESSION", "HAIR", "SCENE", "FULL"';
    const tagGuidance =
      input.preferredTags && input.preferredTags.length > 0
        ? `- tags: array of 3-6 concise tags (without #); prefer matching existing site tags when appropriate: [${input.preferredTags
            .slice(0, 40)
            .join(", ")}]`
        : "- tags: array of 3-6 concise Chinese/English tags (without #)";
    return {
      system,
      user: [
        input.action === "caption"
          ? "Analyze the attached reference image for an AI visual prompt library."
          : "Prepare an image generation draft for a visual prompt library. Prioritize the creator's description and use the attached image, when present, for visual context.",
        input.action === "prepare" && idea ? `Creator description: ${idea}` : "",
        input.extraInstruction?.trim()
          ? `Additional user instruction: ${input.extraInstruction.trim()}`
          : "",
        ...buildTargetExtractDirective(input),
        ...buildExistingFieldsDirective(input.existingFields),
        "Return a JSON object with exact keys:",
        "- insight: 1 short Chinese sentence summarizing what you recognized in the image/prompt and your extraction trade-offs (e.g. '已识别左侧人物，重点提取站姿与手部动作，略去背景杂物')",
        "- needsClarification: boolean (true only if target is genuinely ambiguous in PERSON/OBJECT mode)",
        "- clarificationQuestion: optional string in Chinese when needsClarification is true",
        "- clarificationCandidates: optional array of 2-4 concise Chinese target descriptions when needsClarification is true",
        "- title: concise Chinese title (4-18 chars) summarizing the shot or target",
        categorySpec,
        "- promptZh: rich, natural Chinese image generation prompt strictly respecting the extraction scope",
        "- promptEn: accurate English image generation prompt matching promptZh",
        "- negativePrompt: concise English negative prompt (e.g. lowres, blurry, extra fingers, watermark)",
        tagGuidance,
      ]
        .filter(Boolean)
        .join("\n"),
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
        "Return JSON with exact keys: insight (1 short Chinese sentence summarizing translation alignment), promptZh (string), promptEn (string).",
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

  const fragmentContext =
    input.contextFragments && input.contextFragments.length > 0
      ? [
          "Structured reference slots already provided separately by the user (CONTEXT ONLY — do NOT repeat or copy these slot descriptions into the polished scene prompt; only polish the main scene/direction prompt so it harmonizes with them):",
          ...input.contextFragments.map(
            (f, idx) =>
              `- Slot ${idx + 1} [${f.roleLabel}]: ${f.detail.trim() || "(image reference attached)"}`
          ),
        ]
      : [];

  return {
    system,
    user: [
      `Polish and expand the following main scene prompt${input.category ? ` (category: ${input.category})` : ""} into studio-quality bilingual prompts with clear composition, lighting, lens, and atmosphere details.`,
      ...fragmentContext,
      ...buildExistingFieldsDirective(input.existingFields),
      `Main scene prompt to polish: ${seed}`,
      "Return JSON with exact keys: insight (1 short Chinese sentence explaining the polish choices and what was kept or avoided), promptZh (string), promptEn (string), negativePrompt (string), tags (array of 3-5 short tags).",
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

export function sanitizeCategory(
  val: unknown,
  allowedKeys?: readonly string[]
): PromptCategory | undefined {
  if (typeof val === "string") {
    const trimmed = val.trim();
    const upper = trimmed.toUpperCase() as PromptCategory;
    if (allowedKeys && allowedKeys.length > 0) {
      const exact = allowedKeys.find(
        (k) => k === trimmed || k.toUpperCase() === upper
      );
      if (exact) return exact;
    }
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

function sanitizeFragmentPatches(raw: unknown): WorkbenchFragmentPatch[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const patches: WorkbenchFragmentPatch[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const uid =
      typeof record.uid === "string" && record.uid.trim()
        ? record.uid.trim().slice(0, 80)
        : undefined;
    const roleKey =
      typeof record.roleKey === "string" ? record.roleKey.trim().slice(0, 40) : "";
    if (!roleKey && !uid) continue;
    const rawDetailZh =
      typeof record.detailZh === "string"
        ? record.detailZh
        : typeof record.detail === "string"
          ? record.detail
          : "";
    const rawDetailEn =
      typeof record.detailEn === "string" ? record.detailEn : "";
    const detailZhTrimmed = rawDetailZh.trim().slice(0, 2000);
    const detailEnTrimmed = rawDetailEn.trim().slice(0, 2000);
    if (!detailZhTrimmed && !detailEnTrimmed) continue;
    const roleLabel =
      typeof record.roleLabel === "string" && record.roleLabel.trim()
        ? record.roleLabel.trim().slice(0, 40)
        : undefined;
    patches.push({
      ...(uid ? { uid } : {}),
      roleKey,
      ...(roleLabel ? { roleLabel } : {}),
      detailZh: detailZhTrimmed || detailEnTrimmed,
      ...(detailEnTrimmed ? { detailEn: detailEnTrimmed } : {}),
    });
    if (patches.length >= 12) break;
  }
  return patches.length > 0 ? patches : undefined;
}

function sanitizeBatchSuggestion(
  raw: unknown,
  batchWorkbenchContext?: string
): BatchAssistSuggestion | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const record = raw as Record<string, unknown>;

  let allowedItemIds: Set<string> | null = null;
  if (batchWorkbenchContext) {
    try {
      const ctx = JSON.parse(batchWorkbenchContext) as {
        panels?: Array<{ itemId?: string }>;
      };
      if (Array.isArray(ctx.panels)) {
        allowedItemIds = new Set(
          ctx.panels
            .map((p) => (typeof p?.itemId === "string" ? p.itemId : ""))
            .filter(Boolean)
        );
      }
    } catch {
      allowedItemIds = null;
    }
  }

  const globalStylePrompt =
    typeof record.globalStylePrompt === "string" && record.globalStylePrompt.trim()
      ? record.globalStylePrompt.trim().slice(0, 4000)
      : undefined;
  const globalStylePromptEn =
    typeof record.globalStylePromptEn === "string" && record.globalStylePromptEn.trim()
      ? record.globalStylePromptEn.trim().slice(0, 4000)
      : undefined;

  const panelPatches: BatchPanelPatch[] = [];
  if (Array.isArray(record.panelPatches)) {
    for (const entry of record.panelPatches) {
      if (!entry || typeof entry !== "object") continue;
      const item = entry as Record<string, unknown>;
      const itemId =
        typeof item.itemId === "string" ? item.itemId.trim().slice(0, 120) : "";
      if (!itemId) continue;
      if (allowedItemIds && !allowedItemIds.has(itemId)) continue;

      const patch: BatchPanelPatch = { itemId };
      if (typeof item.code === "string" && item.code.trim()) {
        patch.code = item.code.trim().slice(0, 24);
      }
      if (typeof item.title === "string") {
        patch.title = item.title.trim().slice(0, 120);
      }
      if (typeof item.shotSize === "string") {
        patch.shotSize = item.shotSize.trim().slice(0, 40);
      }
      if (typeof item.cameraAngle === "string") {
        patch.cameraAngle = item.cameraAngle.trim().slice(0, 40);
      }
      if (typeof item.promptZh === "string" && item.promptZh.trim()) {
        patch.promptZh = item.promptZh.trim().slice(0, 10000);
      }
      if (typeof item.promptEn === "string" && item.promptEn.trim()) {
        patch.promptEn = item.promptEn.trim().slice(0, 10000);
      }
      if (typeof item.prompt === "string" && item.prompt.trim() && !patch.promptZh && !patch.promptEn) {
        if (/[\u4e00-\u9fff]/.test(item.prompt)) {
          patch.promptZh = item.prompt.trim().slice(0, 10000);
        } else {
          patch.promptEn = item.prompt.trim().slice(0, 10000);
        }
      }
      if (typeof item.negativePrompt === "string") {
        patch.negativePrompt = item.negativePrompt.trim().slice(0, 5000);
      }
      if (typeof item.dialogue === "string") {
        patch.dialogue = item.dialogue.trim().slice(0, 500);
      }
      if (typeof item.chainPrev === "boolean") {
        patch.chainPrev = item.chainPrev;
      }

      const hasChange =
        patch.title !== undefined ||
        patch.shotSize !== undefined ||
        patch.cameraAngle !== undefined ||
        patch.promptZh !== undefined ||
        patch.promptEn !== undefined ||
        patch.negativePrompt !== undefined ||
        patch.dialogue !== undefined ||
        patch.chainPrev !== undefined;
      if (!hasChange) continue;

      panelPatches.push(patch);
      if (panelPatches.length >= 24) break;
    }
  }

  const newPanels: BatchNewPanelDraft[] = [];
  if (Array.isArray(record.newPanels)) {
    for (const entry of record.newPanels) {
      if (!entry || typeof entry !== "object") continue;
      const item = entry as Record<string, unknown>;
      const promptZhRaw =
        typeof item.promptZh === "string"
          ? item.promptZh.trim()
          : typeof item.prompt === "string"
            ? item.prompt.trim()
            : "";
      const promptEnRaw =
        typeof item.promptEn === "string" ? item.promptEn.trim() : "";
      if (!promptZhRaw && !promptEnRaw) continue;

      const draft: BatchNewPanelDraft = {
        promptZh: (promptZhRaw || promptEnRaw).slice(0, 10000),
        ...(promptEnRaw ? { promptEn: promptEnRaw.slice(0, 10000) } : {}),
      };
      if (typeof item.title === "string" && item.title.trim()) {
        draft.title = item.title.trim().slice(0, 120);
      }
      if (typeof item.shotSize === "string" && item.shotSize.trim()) {
        draft.shotSize = item.shotSize.trim().slice(0, 40);
      }
      if (typeof item.cameraAngle === "string" && item.cameraAngle.trim()) {
        draft.cameraAngle = item.cameraAngle.trim().slice(0, 40);
      }
      if (typeof item.negativePrompt === "string" && item.negativePrompt.trim()) {
        draft.negativePrompt = item.negativePrompt.trim().slice(0, 5000);
      }
      if (typeof item.dialogue === "string" && item.dialogue.trim()) {
        draft.dialogue = item.dialogue.trim().slice(0, 500);
      }
      if (typeof item.chainPrev === "boolean") {
        draft.chainPrev = item.chainPrev;
      }
      newPanels.push(draft);
      if (newPanels.length >= 16) break;
    }
  }

  if (
    !globalStylePrompt &&
    !globalStylePromptEn &&
    panelPatches.length === 0 &&
    newPanels.length === 0
  ) {
    return undefined;
  }

  return {
    ...(globalStylePrompt ? { globalStylePrompt } : {}),
    ...(globalStylePromptEn ? { globalStylePromptEn } : {}),
    ...(panelPatches.length > 0 ? { panelPatches } : {}),
    ...(newPanels.length > 0 ? { newPanels } : {}),
  };
}

export function parseAssistResultPayload(
  rawText: string,
  fallback: {
    promptZh?: string;
    promptEn?: string;
    availableCategories?: Array<{ key: string; label: string }>;
    workbenchContext?: string;
    batchWorkbenchContext?: string;
  },
  modelId: string
): DriverAssistResult {
  const parsed = extractJsonFromText(rawText);
  const candidates = Array.isArray(parsed.clarificationCandidates)
    ? parsed.clarificationCandidates
        .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
        .map((x) => x.trim().slice(0, 60))
        .slice(0, 4)
    : undefined;
  const allowedKeys = fallback.availableCategories?.map((c) => c.key);
  const fragmentPatches = fallback.workbenchContext
    ? sanitizeFragmentPatches(parsed.fragmentPatches)
    : undefined;
  const batchSuggestion = fallback.batchWorkbenchContext
    ? sanitizeBatchSuggestion(parsed.batchSuggestion, fallback.batchWorkbenchContext)
    : undefined;

  return {
    referenceKeys: fallback.workbenchContext && Array.isArray(parsed.referenceKeys)
      ? parsed.referenceKeys.filter((key): key is string => typeof key === "string").slice(0, 8)
      : undefined,
    ...(fragmentPatches ? { fragmentPatches } : {}),
    ...(batchSuggestion ? { batchSuggestion } : {}),
    title:
      typeof parsed.title === "string"
        ? parsed.title.trim().slice(0, 100)
        : undefined,
    category: sanitizeCategory(parsed.category, allowedKeys),
    promptZh:
      typeof parsed.promptZh === "string"
        ? parsed.promptZh.trim()
        : fallback.promptZh ?? "",
    promptEn:
      typeof parsed.promptEn === "string"
        ? parsed.promptEn.trim()
        : fallback.promptEn ?? "",
    negativePrompt:
      typeof parsed.negativePrompt === "string"
        ? parsed.negativePrompt.trim()
        : undefined,
    tags: sanitizeTags(parsed.tags),
    insight:
      typeof parsed.insight === "string" && parsed.insight.trim()
        ? parsed.insight
            .trim()
            .slice(0, fallback.workbenchContext || fallback.batchWorkbenchContext ? 4000 : 240)
        : undefined,
    needsClarification: Boolean(parsed.needsClarification),
    clarificationQuestion:
      typeof parsed.clarificationQuestion === "string" &&
      parsed.clarificationQuestion.trim()
        ? parsed.clarificationQuestion.trim().slice(0, 200)
        : undefined,
    clarificationCandidates:
      candidates && candidates.length > 0 ? candidates : undefined,
    modelId,
  };
}

export function extractPartialInsightFromStream(raw: string): string | undefined {
  const match = raw.match(/"insight"\s*:\s*"((?:[^"\\]|\\.)*)"/);
  if (!match?.[1]) return undefined;
  try {
    const decoded = JSON.parse(`"${match[1]}"`);
    return typeof decoded === "string" && decoded.trim()
      ? decoded.trim().slice(0, 240)
      : undefined;
  } catch {
    return undefined;
  }
}

export function createLinkedTimeoutSignal(
  externalSignal: AbortSignal | undefined,
  timeoutMs: number
): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new DOMException("AI request timed out", "TimeoutError"));
  }, timeoutMs);

  const onExternalAbort = () => {
    controller.abort(externalSignal?.reason);
  };
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      externalSignal?.removeEventListener("abort", onExternalAbort);
    },
  };
}

export async function consumeSseDataStream(
  body: ReadableStream<Uint8Array>,
  onData: (data: string) => void
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newlineIdx = buffer.indexOf("\n");
      while (newlineIdx !== -1) {
        const line = buffer.slice(0, newlineIdx).replace(/\r$/, "");
        buffer = buffer.slice(newlineIdx + 1);
        if (line.startsWith("data:")) {
          const payload = line.slice(5).trim();
          if (payload && payload !== "[DONE]") {
            onData(payload);
          }
        }
        newlineIdx = buffer.indexOf("\n");
      }
    }
    const tail = (buffer + decoder.decode()).trim();
    if (tail.startsWith("data:")) {
      const payload = tail.slice(5).trim();
      if (payload && payload !== "[DONE]") {
        onData(payload);
      }
    }
  } finally {
    reader.releaseLock();
  }
}
