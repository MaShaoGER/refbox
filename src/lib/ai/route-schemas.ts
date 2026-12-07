import { NextResponse } from "next/server";
import { z } from "zod";
import { handleRouteError, jsonError } from "@/lib/http";
import { AiServiceError } from "./service";
import { imageModelOverridesSchema, imageSettingsSchema } from "./image-model-profile-schema";

export const createAiProviderSchema = z.object({
  imageModelOverrides: imageModelOverridesSchema.optional(),
  name: z.string().trim().min(1, "请填写渠道名称").max(80),
  providerType: z.enum(["GEMINI", "OPENAI_COMPAT"]),
  capability: z.enum(["IMAGE", "CHAT", "BOTH"]).optional(),
  baseUrl: z.string().trim().max(500).nullable().optional(),
  apiKey: z.string().trim().min(1, "请填写 API Key").max(2000),
  models: z.array(z.string().trim().max(120)).max(200).optional(),
  defaultModel: z.string().trim().max(120).nullable().optional(),
  isDefault: z.boolean().optional(),
  isEnabled: z.boolean().optional(),
});

export const updateAiProviderSchema = z.object({
  imageModelOverrides: imageModelOverridesSchema.optional(),
  name: z.string().trim().min(1, "渠道名称不能为空").max(80).optional(),
  capability: z.enum(["IMAGE", "CHAT", "BOTH"]).optional(),
  baseUrl: z.string().trim().max(500).nullable().optional(),
  apiKey: z.string().trim().max(2000).optional(),
  models: z.array(z.string().trim().max(120)).max(200).optional(),
  defaultModel: z.string().trim().max(120).nullable().optional(),
  isDefault: z.boolean().optional(),
  isEnabled: z.boolean().optional(),
});

export const testAiProviderSchema = z.object({
  providerType: z.enum(["GEMINI", "OPENAI_COMPAT"]),
  providerId: z.string().trim().optional(),
  baseUrl: z.string().trim().max(500).nullable().optional(),
  apiKey: z.string().trim().max(2000).optional(),
  model: z.string().trim().max(120).nullable().optional(),
});

export const generateReferenceSchema = z.object({
  mediaId: z.string().trim().min(1),
  roleKey: z.string().trim().min(1).max(40),
  roleLabel: z.string().trim().min(1).max(40),
  label: z.string().trim().max(120).optional(),
  promptId: z.string().trim().nullable().optional(),
});

export const generateJobSchema = z.object({
  continuationJobId: z.string().trim().min(1).max(120).optional(),
  parentJobId: z.string().trim().min(1).max(120).nullable().optional(),
  parentMediaId: z.string().trim().min(1).max(120).nullable().optional(),
  startNewSeries: z.boolean().optional(),
  n: z.number().int().min(1).max(50).optional(),
  extraParams: z
    .record(
      z.string().trim().min(1).max(64),
      z.union([z.string().max(200), z.number().finite(), z.boolean()])
    )
    .optional(),
  imageSettings: imageSettingsSchema.optional(),
  providerId: z.string().trim().optional(),
  modelId: z.string().trim().max(120).optional(),
  mode: z.enum(["COMPOSE", "TEXT2IMG", "EDIT"]).optional(),
  prompt: z.string().trim().min(1, "请输入画面提示词").max(10000),
  negativePrompt: z.string().max(5000).optional(),
  aspectRatio: z.string().trim().max(24).nullable().optional(),
  references: z.array(generateReferenceSchema).max(8).optional(),
  subjectMediaId: z.string().trim().nullable().optional(),
  poseMediaId: z.string().trim().nullable().optional(),
  outfitMediaId: z.string().trim().nullable().optional(),
  sourceMediaId: z.string().trim().nullable().optional(),
  async: z.boolean().optional(),
});

export const selectCandidateSchema = z.object({
  candidateIndex: z.number().int().min(0).max(63),
});

const targetPointSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
});

const workbenchAssistId = z.string().trim().min(1).max(120);

export const aiAssistSchema = z.object({
  workbench: z.object({
    currentSeriesJobId: workbenchAssistId.optional(),
    activeJobId: workbenchAssistId.optional(),
    editTargetJobId: workbenchAssistId.optional(),
    jobIds: z.array(workbenchAssistId).max(20),
    readJobIds: z.array(workbenchAssistId).max(4),
    referenceKeys: z.array(z.string().min(1).max(400)).max(8).optional(),
    image: z.object({ jobId: workbenchAssistId, mediaId: workbenchAssistId }).optional(),
    messages: z.array(z.object({
      role: z.enum(["user", "assistant"]),
      text: z.string().max(4000),
    })).max(8),
  }).optional(),
  batchWorkbench: z.object({
    batchId: workbenchAssistId,
    scope: z.enum(["panel", "batch"]).default("panel"),
    activeItemId: workbenchAssistId.optional(),
    inspectItemId: workbenchAssistId.optional(),
    messages: z.array(z.object({
      role: z.enum(["user", "assistant"]),
      text: z.string().max(4000),
    })).max(8),
  }).optional(),
  action: z.enum(["enhance", "translate", "caption", "prepare"]),
  providerId: z.string().trim().optional(),
  modelId: z.string().trim().max(120).optional(),
  prompt: z.string().max(10000).optional(),
  promptZh: z.string().max(10000).optional(),
  promptEn: z.string().max(10000).optional(),
  category: z.string().trim().max(40).optional(),
  mediaId: z.string().trim().optional(),
  imageDataUrl: z.string().max(22_000_000).optional(),
  extractMode: z.enum(["FULL", "PERSON", "OBJECT"]).optional(),
  targetPoint: targetPointSchema.nullable().optional(),
  targetHint: z.string().trim().max(300).optional(),
  existingFields: z
    .object({
      title: z.string().max(200).optional(),
      category: z.string().max(40).optional(),
      promptZh: z.string().max(10000).optional(),
      promptEn: z.string().max(10000).optional(),
      negativePrompt: z.string().max(5000).optional(),
      tags: z.array(z.string().max(40)).max(20).optional(),
    })
    .optional(),
  contextFragments: z
    .array(
      z.object({
        uid: z.string().max(80).optional(),
        roleKey: z.string().max(40),
        roleLabel: z.string().max(40),
        detail: z.string().max(2000),
        hasImage: z.boolean().optional(),
      })
    )
    .max(12)
    .optional(),
});

export const extractSubjectSchema = z.object({
  mediaId: z.string().trim().optional(),
  imageDataUrl: z.string().max(22_000_000).optional(),
  extractMode: z.enum(["PERSON", "OBJECT"]),
  targetPoint: targetPointSchema.nullable().optional(),
  targetHint: z.string().trim().max(300).optional(),
  providerId: z.string().trim().optional(),
  modelId: z.string().trim().max(120).optional(),
});

// --- Storyboard / Comic Batch Generation Schemas ---

export const batchRefSlotSchema = z.object({
  id: z.string().trim().min(1).max(120).optional(),
  mediaId: z.string().trim().min(1).max(120),
  roleKey: z.string().trim().min(1).max(40),
  roleLabel: z.string().trim().min(1).max(40),
  label: z.string().trim().max(120).optional(),
  promptId: z.string().trim().nullable().optional(),
});

export const batchCostOptionsSchema = z.object({
  onlyDirty: z.boolean().optional(),
  pilotFirst: z.boolean().optional(),
  reuseSeed: z.boolean().optional(),
  seed: z.number().int().min(0).max(2147483647).nullable().optional(),
  n: z.number().int().min(1).max(4).optional(),
});

export const createBatchItemSchema = z.object({
  code: z.string().trim().min(1).max(24).optional(),
  title: z.string().trim().max(200).optional(),
  shotSize: z.string().trim().max(60).optional(),
  cameraAngle: z.string().trim().max(60).optional(),
  prompt: z.string().max(10000).optional(),
  negativePrompt: z.string().max(5000).optional(),
  dialogue: z.string().max(2000).optional(),
  bubbleStyle: z.string().max(1000).optional(),
  chainPrev: z.boolean().optional(),
  mutedGlobalRefIds: z.array(z.string().trim().min(1).max(120)).max(16).optional(),
  panelRefs: z.array(batchRefSlotSchema).max(8).optional(),
  insertAfterItemId: z.string().trim().min(1).max(120).optional(),
});

export const updateBatchItemSchema = z.object({
  code: z.string().trim().min(1).max(24).optional(),
  title: z.string().trim().max(200).optional(),
  shotSize: z.string().trim().max(60).optional(),
  cameraAngle: z.string().trim().max(60).optional(),
  prompt: z.string().max(10000).optional(),
  negativePrompt: z.string().max(5000).optional(),
  dialogue: z.string().max(2000).optional(),
  bubbleStyle: z.string().max(1000).optional(),
  chainPrev: z.boolean().optional(),
  mutedGlobalRefIds: z.array(z.string().trim().min(1).max(120)).max(16).optional(),
  panelRefs: z.array(batchRefSlotSchema).max(8).optional(),
});

export const createGenerationBatchSchema = z.object({
  title: z.string().trim().min(1, "请填写故事标题").max(200).optional(),
  source: z.enum(["UI_CROSS", "UI_LIST", "API"]).optional(),
  globalStylePrompt: z.string().max(5000).optional(),
  globalBubbleStyle: z.string().max(2000).optional(),
  globalRefs: z.array(batchRefSlotSchema).max(8).optional(),
  providerId: z.string().trim().max(120).nullable().optional(),
  modelId: z.string().trim().max(120).nullable().optional(),
  aspectRatio: z.string().trim().max(24).nullable().optional(),
  resolution: z.string().trim().max(24).nullable().optional(),
  concurrency: z.number().int().min(1).max(4).optional(),
  costOptions: batchCostOptionsSchema.optional(),
  idempotencyKey: z.string().trim().min(1).max(160).optional(),
  webhookUrl: z.string().trim().url("Webhook URL 格式无效").max(1000).nullable().optional(),
  items: z.array(createBatchItemSchema).max(100).optional(),
  autoRun: z.boolean().optional(),
});

export const updateGenerationBatchSchema = z.object({
  title: z.string().trim().min(1, "故事标题不能为空").max(200).optional(),
  globalStylePrompt: z.string().max(5000).optional(),
  globalBubbleStyle: z.string().max(2000).optional(),
  globalRefs: z.array(batchRefSlotSchema).max(8).optional(),
  providerId: z.string().trim().max(120).nullable().optional(),
  modelId: z.string().trim().max(120).nullable().optional(),
  aspectRatio: z.string().trim().max(24).nullable().optional(),
  resolution: z.string().trim().max(24).nullable().optional(),
  concurrency: z.number().int().min(1).max(4).optional(),
  costOptions: batchCostOptionsSchema.optional(),
  webhookUrl: z.string().trim().url("Webhook URL 格式无效").max(1000).nullable().optional(),
});

export const reorderBatchItemsSchema = z.object({
  itemIds: z.array(z.string().trim().min(1).max(120)).min(1).max(100),
});

export const batchActionSchema = z.object({
  action: z.enum(["run", "pause", "resume", "cancel", "retry_failed", "run_item"]),
  itemId: z.string().trim().min(1).max(120).optional(),
  pilotFirst: z.boolean().optional(),
  onlyDirty: z.boolean().optional(),
});

export function handleAiRouteError(err: unknown): NextResponse {
  if (err instanceof AiServiceError) {
    return jsonError(err.message, err.status, err.code);
  }
  return handleRouteError(err);
}
