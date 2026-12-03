import type { ImageModelProfile, ImageModelSize } from "@/types/api";

const GPT_RATIOS = ["1:1", "3:2", "2:3", "4:3", "3:4", "16:9", "9:16"];
const BANANA_RATIOS = ["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3", "5:4", "4:5", "21:9"];
const MIDJOURNEY_RATIOS = [...BANANA_RATIOS.slice(0, 7), "4:5", "5:4", "21:9"];

function sizes(resolution: string, ratios: string[], pixels: string): ImageModelSize[] {
  return pixels.split(" ").map((size, index) => ({ resolution, aspectRatio: ratios[index], size }));
}

// PopGo publishes the size tables by exact model ID at /media-generation/image-models.
const gptBaseSizes = [
  ...sizes("1K", GPT_RATIOS, "1024x1024 1536x1024 1024x1536 1152x864 864x1152 1536x864 864x1536"),
  ...sizes("2K", GPT_RATIOS, "2048x2048 2496x1664 1664x2496 2304x1728 1728x2304 2048x1152 1152x2048"),
];
const gpt25Sizes = [
  ...gptBaseSizes,
  ...sizes("4K", GPT_RATIOS, "4096x4096 4096x2736 2736x4096 4096x3072 3072x4096 4096x2304 2304x4096"),
];
const gpt26Sizes = [
  ...gptBaseSizes,
  ...sizes("4K", GPT_RATIOS, "2880x2880 3520x2352 2352x3520 3312x2480 2480x3312 3840x2160 2160x3840"),
];

const gpt25Flare: ImageModelProfile = {
  sizes: gpt25Sizes,
  defaultResolution: "1K",
  defaultAspectRatio: "1:1",
  qualities: ["auto", "low", "medium", "high", "xhigh", "max"],
  defaultQuality: "medium",
  maxReferences: 16,
  referenceMode: "edit",
  sendResolutionAndRatio: false,
  maxN: 10,
  defaultN: 1,
};

const gpt26ExtraParams: ImageModelProfile["extraParams"] = [
  {
    key: "complexity",
    label: "规划复杂度",
    type: "enum",
    options: ["auto", "low", "medium", "high"],
    defaultValue: "auto",
    operations: ["generate", "edit"],
    visibleInWorkbench: true,
  },
  {
    key: "output_format",
    label: "输出格式",
    type: "enum",
    options: ["png", "jpeg", "webp"],
    defaultValue: "png",
    operations: ["generate", "edit"],
    visibleInWorkbench: true,
  },
];

const popgoProfiles = new Map<string, ImageModelProfile>([
  ["gpt-image-2.5-flare", gpt25Flare],
  ["gpt-image-2.6-flare", {
    ...gpt25Flare,
    sizes: gpt26Sizes,
    qualities: ["low", "medium", "high", "xhigh", "max"],
    extraParams: gpt26ExtraParams,
  }],
  ["gpt-image-2.6-sunburst 4K", {
    ...gpt25Flare,
    sizes: gpt26Sizes,
    defaultResolution: "4K",
    qualities: ["auto", "low", "medium", "high"],
    extraParams: gpt26ExtraParams,
  }],
  ["nano-banana-pro", {
    ...gpt25Flare,
    sizes: [
      ...sizes("1K", BANANA_RATIOS, "1024x1024 1376x768 768x1376 1200x896 896x1200 1264x848 848x1264 1152x928 928x1152 1584x672"),
      ...sizes("2K", BANANA_RATIOS, "2048x2048 2752x1536 1536x2752 2400x1792 1792x2400 2528x1696 1696x2528 2304x1856 1856x2304 3168x1344"),
      ...sizes("4K", BANANA_RATIOS, "4096x4096 5504x3072 3072x5504 4800x3584 3584x4800 5056x3392 3392x5056 4608x3712 3712x4608 6336x2688"),
    ],
    qualities: ["low", "medium", "high"],
    maxReferences: 14,
    sendResolutionAndRatio: true,
    maxN: 1,
    defaultN: 1,
  }],
  ["Midjourney v8.2", {
    ...gpt25Flare,
    sizes: [
      ...sizes("1k", MIDJOURNEY_RATIOS, "1024x1024 1536x864 864x1536 1152x864 864x1152 1248x832 832x1248 1024x1280 1280x1024 1344x576"),
      ...sizes("2k", MIDJOURNEY_RATIOS, "2048x2048 2048x1152 1152x2048 2048x1536 1536x2048 2048x1360 1360x2048 1632x2040 2040x1632 2016x864"),
    ],
    defaultResolution: "1k",
    qualities: ["0.25", "0.5", "1", "2"],
    defaultQuality: "1",
    maxReferences: 1,
    referenceMode: "generation",
    sendResolutionAndRatio: true,
    maxN: 50,
    defaultN: 1,
    outputsPerRequest: 4,
    negativePromptField: "negative_prompt",
    extraParams: [
      {
        key: "style",
        label: "风格模式",
        type: "enum",
        options: ["raw", "standard"],
        defaultValue: "standard",
        operations: ["generate", "edit"],
        visibleInWorkbench: true,
      },
      {
        key: "stylize",
        label: "风格化强度",
        type: "integer",
        min: 0,
        max: 1000,
        step: 50,
        defaultValue: 100,
        operations: ["generate", "edit"],
        visibleInWorkbench: true,
      },
      {
        key: "chaos",
        label: "多样性 Chaos",
        type: "integer",
        min: 0,
        max: 100,
        step: 5,
        defaultValue: 0,
        operations: ["generate", "edit"],
        visibleInWorkbench: true,
      },
      {
        key: "seed",
        label: "随机种子 Seed",
        type: "integer",
        min: 0,
        max: 4294967295,
        operations: ["generate", "edit"],
        visibleInWorkbench: true,
      },
    ],
  }],
]);

export function getImageModelPreset(baseUrl: string | null, modelId: string): ImageModelProfile | undefined {
  if (!baseUrl || URL.canParse(baseUrl) === false || new URL(baseUrl).origin !== "https://api.popgo.site") {
    return undefined;
  }
  return popgoProfiles.get(modelId);
}

export function pickImageSize(
  profile: ImageModelProfile,
  aspectRatio?: string | null,
  resolution?: string
): ImageModelSize {
  const preferred = resolution ?? profile.defaultResolution;
  return profile.sizes.find((item) => item.resolution === preferred && item.aspectRatio === aspectRatio)
    ?? profile.sizes.find((item) => item.aspectRatio === aspectRatio)
    ?? profile.sizes.find((item) => item.resolution === preferred && item.aspectRatio === profile.defaultAspectRatio)
    ?? profile.sizes.find((item) => item.resolution === preferred)
    ?? profile.sizes[0];
}
