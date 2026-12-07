import type {
  AiAssistAction,
  AppliedImageSettings,
  ImageModelProfile,
  AiProviderCapability,
  AiProviderScope,
  AiProviderType,
  AssistContextFragment,
  AssistExistingFields,
  BatchAssistSuggestion,
  GenerationMode,
  PromptCategory,
  TargetExtractMode,
  TargetPoint,
  WorkbenchFragmentPatch,
} from "@/types/api";

export interface InputReferenceImage {
  slot: string;
  roleLabel: string;
  buffer: Buffer;
  mimeType: string;
}

export interface DriverGenerateInput {
  configuredImage?: { settings: AppliedImageSettings; profile: ImageModelProfile };
  modelId: string;
  mode: GenerationMode;
  prompt: string;
  negativePrompt?: string;
  aspectRatio?: string | null;
  n?: number;
  extraParams?: Record<string, string | number | boolean>;
  references: InputReferenceImage[];
  signal?: AbortSignal;
}

export interface DriverGenerateCandidate {
  imageBuffer?: Buffer;
  mimeType?: string;
  revisedPrompt?: string;
  errorMessage?: string;
}

export interface DriverGenerateResult {
  imageBuffer: Buffer;
  mimeType: string;
  revisedPrompt?: string;
  candidates?: DriverGenerateCandidate[];
}

export interface DriverAssistInput {
  workbenchContext?: string;
  batchWorkbenchContext?: string;
  action: AiAssistAction;
  modelId: string;
  prompt?: string;
  promptZh?: string;
  promptEn?: string;
  category?: PromptCategory;
  image?: { buffer: Buffer; mimeType: string };
  extractMode?: TargetExtractMode;
  targetPoint?: TargetPoint | null;
  targetHint?: string;
  existingFields?: AssistExistingFields;
  contextFragments?: AssistContextFragment[];
  availableCategories?: Array<{ key: string; label: string }>;
  preferredTags?: string[];
  extraInstruction?: string;
}

export interface DriverAssistResult {
  referenceKeys?: string[];
  fragmentPatches?: WorkbenchFragmentPatch[];
  batchSuggestion?: BatchAssistSuggestion;
  title?: string;
  category?: PromptCategory;
  promptZh: string;
  promptEn: string;
  negativePrompt?: string;
  tags?: string[];
  insight?: string;
  needsClarification?: boolean;
  clarificationQuestion?: string;
  clarificationCandidates?: string[];
  modelId: string;
}

export interface DriverProviderTestResult {
  ok: boolean;
  message: string;
  latencyMs: number;
  detectedModels?: string[];
}

export interface DecryptedAiProvider {
  imageModelProfiles?: Record<string, ImageModelProfile>;
  id: string;
  name: string;
  providerType: AiProviderType;
  baseUrl: string | null;
  apiKey: string;
  models: string[];
  defaultModel: string | null;
  capability: AiProviderCapability;
  scope: AiProviderScope;
  ownerId: string | null;
}

export const GEMINI_IMAGE_MODELS = [
  "gemini-2.5-flash-image",
  "imagen-3.0-generate-002",
] as const;

export const GEMINI_CHAT_MODELS = [
  "gemini-2.5-flash",
  "gemini-2.5-pro",
] as const;

export const OPENAI_IMAGE_MODELS = [
  "gpt-image-1",
  "dall-e-3",
] as const;

export const OPENAI_CHAT_MODELS = [
  "gpt-4o-mini",
  "gpt-4o",
] as const;

export const GEMINI_RECOMMENDED_MODELS = [
  "gemini-2.5-flash-image",
  "gemini-2.5-flash",
  "imagen-3.0-generate-002",
] as const;

export const OPENAI_RECOMMENDED_MODELS = [
  "gpt-image-1",
  "gpt-4o-mini",
  "dall-e-3",
] as const;

export const DEFAULT_GEMINI_BASE_URL = "https://generativelanguage.googleapis.com";
export const DEFAULT_OPENAI_BASE_URL = "https://api.openai.com/v1";

export function formatAiError(err: unknown): string {
  if (err instanceof Error) {
    if (err.name === "TimeoutError") {
      return "请求上游 AI 接口超时，请稍后重试或检查网络连通性";
    }
    if (err.name === "AbortError") {
      return "请求已中断或取消";
    }
    return err.message;
  }
  return String(err || "未知 AI 接口错误");
}
