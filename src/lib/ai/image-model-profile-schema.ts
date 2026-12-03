import { z } from "zod";

const resolution = z.string().trim().min(1).max(24);
const quality = z.string().trim().min(1).max(32);
const aspectRatio = z.string().trim().regex(/^[1-9]\d{0,2}:[1-9]\d{0,2}$/);

export const imageSettingsSchema = z.object({
  resolution: resolution.optional(),
  quality: quality.optional(),
}).strict();

const imageModelProfileSchema = z.object({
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
});

export const imageModelOverridesSchema = z.record(
  z.string().trim().min(1).max(120),
  imageModelProfileSchema.nullable()
).refine((profiles) => Object.keys(profiles).length <= 200, "最多配置 200 个模型");
