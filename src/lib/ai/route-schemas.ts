import { NextResponse } from "next/server";
import { z } from "zod";
import { handleRouteError, jsonError } from "@/lib/http";
import { AiServiceError } from "./service";

export const createAiProviderSchema = z.object({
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
});

export const aiAssistSchema = z.object({
  action: z.enum(["enhance", "translate", "caption", "prepare"]),
  providerId: z.string().trim().optional(),
  modelId: z.string().trim().max(120).optional(),
  prompt: z.string().max(10000).optional(),
  promptZh: z.string().max(10000).optional(),
  promptEn: z.string().max(10000).optional(),
  category: z.enum(["POSE", "OUTFIT", "SUBJECT", "EXPRESSION", "HAIR", "SCENE", "FULL"]).optional(),
  mediaId: z.string().trim().optional(),
});

export function handleAiRouteError(err: unknown): NextResponse {
  if (err instanceof AiServiceError) {
    return jsonError(err.message, err.status, err.code);
  }
  return handleRouteError(err);
}
