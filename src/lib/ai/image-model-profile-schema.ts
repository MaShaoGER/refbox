import { z } from "zod";

const resolution = z.string().trim().min(1).max(24);
const quality = z.string().trim().min(1).max(32);
const aspectRatio = z.string().trim().regex(/^[1-9]\d{0,2}:[1-9]\d{0,2}$/);
const extraParamKey = z.string().trim().min(1).max(64).regex(/^[A-Za-z0-9_.-]+$/);
const scalarValue = z.union([z.string().max(200), z.number().finite(), z.boolean()]);

export const imageSettingsSchema = z.object({
  resolution: resolution.optional(),
  quality: quality.optional(),
  n: z.number().int().min(1).max(50).optional(),
  extraParams: z.record(extraParamKey, scalarValue).optional(),
}).strict();

export const imageModelExtraParamSchema = z.object({
  key: extraParamKey,
  label: z.string().trim().min(1).max(64).optional(),
  type: z.enum(["string", "number", "integer", "boolean", "enum"]),
  options: z.array(z.string().trim().min(1).max(64)).max(50).optional(),
  min: z.number().finite().optional(),
  max: z.number().finite().optional(),
  step: z.number().positive().finite().optional(),
  defaultValue: scalarValue.optional(),
  operations: z.array(z.enum(["generate", "edit"])).min(1).max(2).optional(),
  visibleInWorkbench: z.boolean().optional(),
  dependsOn: z.object({
    key: extraParamKey,
    equals: scalarValue,
  }).strict().optional(),
}).strict().superRefine((param, ctx) => {
  if (param.type === "enum" && (!param.options || param.options.length === 0)) {
    ctx.addIssue({ code: "custom", path: ["options"], message: `枚举参数 ${param.key} 必须提供 options` });
  }
  if (param.min !== undefined && param.max !== undefined && param.min > param.max) {
    ctx.addIssue({ code: "custom", path: ["min"], message: `参数 ${param.key} 的 min 不能大于 max` });
  }
  if (param.type === "enum" && param.defaultValue !== undefined && param.options && !param.options.includes(String(param.defaultValue))) {
    ctx.addIssue({ code: "custom", path: ["defaultValue"], message: `参数 ${param.key} 的默认值必须在 options 中` });
  }
});

export const imageModelProfileSchema = z.object({
  sizes: z.array(z.object({
    resolution,
    aspectRatio,
    size: z.string().trim().regex(/^[1-9]\d{0,4}x[1-9]\d{0,4}$/),
  }).strict()).min(1).max(120),
  defaultResolution: resolution,
  defaultAspectRatio: aspectRatio,
  qualities: z.array(quality).max(16),
  defaultQuality: quality.optional(),
  maxReferences: z.number().int().min(0).max(16),
  referenceMode: z.enum(["edit", "generation"]),
  sendResolutionAndRatio: z.boolean(),
  maxN: z.number().int().min(1).max(50).optional(),
  defaultN: z.number().int().min(1).max(50).optional(),
  outputsPerRequest: z.number().int().min(1).max(16).optional(),
  negativePromptField: z.string().trim().min(1).max(64).optional(),
  extraParams: z.array(imageModelExtraParamSchema).max(40).optional(),
}).strict().superRefine((profile, ctx) => {
  if (!profile.sizes.some((size) =>
    size.resolution === profile.defaultResolution && size.aspectRatio === profile.defaultAspectRatio
  )) {
    ctx.addIssue({ code: "custom", path: ["sizes"], message: "默认分辨率与比例必须出现在尺寸表中" });
  }
  const combinations = profile.sizes.map((row) => `${row.resolution}/${row.aspectRatio}`);
  if (new Set(combinations).size !== combinations.length) {
    ctx.addIssue({ code: "custom", path: ["sizes"], message: "同一分辨率和比例只能配置一个尺寸" });
  }
  if (profile.defaultQuality && !profile.qualities.includes(profile.defaultQuality)) {
    ctx.addIssue({ code: "custom", path: ["defaultQuality"], message: "默认质量必须在可选质量中" });
  }
  if (new Set(profile.qualities).size !== profile.qualities.length) {
    ctx.addIssue({ code: "custom", path: ["qualities"], message: "可选质量不能重复" });
  }
  if (profile.maxN !== undefined && profile.defaultN !== undefined && profile.defaultN > profile.maxN) {
    ctx.addIssue({ code: "custom", path: ["defaultN"], message: "默认生成数量 defaultN 不能大于 maxN" });
  }
  if (profile.extraParams) {
    const keys = profile.extraParams.map((p) => p.key);
    if (new Set(keys).size !== keys.length) {
      ctx.addIssue({ code: "custom", path: ["extraParams"], message: "扩展参数 key 不能重复" });
    }
  }
});

export const imageModelOverridesSchema = z.record(
  z.string().trim().min(1).max(120),
  imageModelProfileSchema.nullable()
).refine((profiles) => Object.keys(profiles).length <= 200, "最多配置 200 个模型");
