export type PromptCategory = string;
export type Visibility = "PUBLIC" | "AUTH_ONLY" | "PRIVATE";
export type RegistrationMode = "OPEN" | "INVITE_ONLY" | "ADMIN_ONLY";
export type UserRole = "ADMIN" | "USER";
export type UserStatus = "ACTIVE" | "DISABLED";
export type PromptSourceType =
  | "MANUAL"
  | "WEBDAV_IMPORT"
  | "EXTERNAL_IMPORT"
  | "GENERATED"
  | "API";
export type PromptSortOption = "latest" | "popular" | "featured" | "oldest";

export const PROMPT_CATEGORIES: readonly PromptCategory[] = [
  "POSE",
  "OUTFIT",
  "SUBJECT",
  "EXPRESSION",
  "HAIR",
  "SCENE",
  "FULL",
] as const;

export interface PromptCategoryDTO {
  key: string;
  label: string;
  color: string | null;
  position: number;
}

export const VISIBILITIES: readonly Visibility[] = [
  "PUBLIC",
  "AUTH_ONLY",
  "PRIVATE",
] as const;

export const REGISTRATION_MODES: readonly RegistrationMode[] = [
  "OPEN",
  "INVITE_ONLY",
  "ADMIN_ONLY",
] as const;

export interface UserPermissions {
  browsePublic: boolean;
  browseAuthOnly: boolean;
  viewNsfw: boolean;
  createPrivate: boolean;
  publishAuthOnly: boolean;
  publishPublic: boolean;
  batchImport: boolean;
  aiSharedProvider: boolean;
  aiPersonalProvider: boolean;
  aiGenerate: boolean;
  aiAssist: boolean;
  patManage: boolean;
}

export type PermissionKey = keyof UserPermissions;
export type PermissionPresetId = "readonly" | "creator" | "contributor";

export interface GuestPermissions {
  browsePublic: boolean;
  viewNsfw: boolean;
}

export interface SafeUser {
  id: string;
  username: string;
  email: string | null;
  displayName: string;
  role: UserRole;
  status: UserStatus;
  dailyQuota: number;
  permissions: UserPermissions;
  avatarUrl: string | null;
  createdAt: number;
  updatedAt: number;
  lastLoginAt: number | null;
}

export interface PublicSiteSettings {
  siteName: string;
  siteSubtitle: string;
  registrationMode: RegistrationMode;
  allowGuestBrowse: boolean;
  defaultVisibility: Visibility;
  guestPermissions: GuestPermissions;
  defaultUserDailyAiQuota: number;
  siteDailyAiQuota: number;
}

export interface MediaAssetDTO {
  id: string;
  url: string;
  thumbUrl: string;
  mimeType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  visibility: Visibility;
  ownerId: string | null;
  createdAt: number;
}

export interface TagMeta {
  description?: string;
  weight?: number;
  controlled?: boolean;
  isNsfw?: boolean;
  [key: string]: unknown;
}

export interface TagNamespacePreset {
  key: string;
  label: string;
  color: string;
}

export const TAG_NAMESPACE_PRESETS: readonly TagNamespacePreset[] = [
  { key: "composition", label: "构图", color: "#38bdf8" },
  { key: "lighting", label: "光线", color: "#f59e0b" },
  { key: "outfit", label: "服装", color: "#ec4899" },
  { key: "pose", label: "姿势", color: "#8b5cf6" },
  { key: "style", label: "风格", color: "#10b981" },
  { key: "quality", label: "画质", color: "#6366f1" },
  { key: "subject", label: "人物", color: "#f43f5e" },
  { key: "scene", label: "场景", color: "#14b8a6" },
  { key: "general", label: "通用", color: "#94a3b8" },
] as const;

export interface TagDTO {
  id: string;
  name: string;
  slug: string;
  color: string | null;
  namespace?: string | null;
  parentId?: string | null;
  parentName?: string | null;
  aliases?: string[];
  meta?: TagMeta;
  promptCount?: number;
  createdAt?: number;
  updatedAt?: number | null;
}

export interface AdminTagsListResponse {
  items: TagDTO[];
  namespaces: TagNamespacePreset[];
}

export interface CreateTagRequest {
  name: string;
  color?: string | null;
  namespace?: string | null;
  parentId?: string | null;
  aliases?: string[];
  meta?: TagMeta;
}

export interface UpdateTagRequest {
  name?: string;
  color?: string | null;
  namespace?: string | null;
  parentId?: string | null;
  aliases?: string[];
  meta?: TagMeta;
}

export interface MergeTagsRequest {
  sourceTagId: string;
  targetTagId: string;
  keepAsAlias?: boolean;
}

export interface PromptAuthorDTO {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
}

export interface ExternalArtworkCredit {
  collection: string;
  creator: string | null;
  originalUrl: string;
  license: "CC0";
  checkedAt: number;
}

export interface ExternalArtwork {
  id: number;
  title: string;
  creator: string | null;
  originalUrl: string;
  previewUrl: string;
  importedPromptId: string | null;
}

export interface ExternalArtworkSearchResponse {
  items: ExternalArtwork[];
  page: number;
  hasNext: boolean;
}

export interface PixabaySearchResponse {
  items: {
    id: number;
    tags: string;
    creator: string;
    originalUrl: string;
    previewUrl: string;
  }[];
  page: number;
  hasNext: boolean;
}

export interface PixabayConfigStatus {
  configured: boolean;
  source: "PANEL" | "ENV" | null;
}

export interface PromptItemDTO {
  id: string;
  title: string;
  category: PromptCategory;
  visibility: Visibility;
  promptZh: string;
  promptEn: string;
  negativePrompt: string;
  notes: string;
  modelHint: string | null;
  aspectRatio: string | null;
  coverMediaId: string | null;
  coverMedia: MediaAssetDTO | null;
  extraMediaIds: string[];
  extraMedia: MediaAssetDTO[];
  sourceType: PromptSourceType;
  externalCredit?: ExternalArtworkCredit;
  authorId: string;
  author: PromptAuthorDTO;
  tags: TagDTO[];
  isFeatured: boolean;
  isNsfw: boolean;
  copyCount: number;
  canEdit: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface PromptsListResponse {
  items: PromptItemDTO[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  categoryCounts: Record<string, number>;
  tagCounts?: Record<string, number>;
}

export interface InviteCodeDTO {
  id: string;
  code: string;
  createdBy: string | null;
  createdByUsername: string | null;
  maxUses: number;
  usedCount: number;
  expiresAt: number | null;
  note: string | null;
  isActive: boolean;
  createdAt: number;
}

export interface AdminUserDTO extends SafeUser {
  promptCount: number;
}

export interface AuditLogDTO {
  id: string;
  actorId: string | null;
  actorUsername: string | null;
  actorDisplayName: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  detail: Record<string, unknown> | null;
  ipAddress: string | null;
  createdAt: number;
}

export interface AdminOverviewResponse {
  stats: {
    totalUsers: number;
    activeUsers: number;
    totalPrompts: number;
    publicPrompts: number;
    authOnlyPrompts: number;
    privatePrompts: number;
    totalMedia: number;
    totalMediaBytes: number;
    activeInvites: number;
    totalCopies: number;
  };
  categoryBreakdown: Record<PromptCategory, number>;
  recentAudits: AuditLogDTO[];
  site: PublicSiteSettings;
}

export interface ApiErrorResponse {
  error: string;
  code?: string;
  details?: unknown;
}

// --- Request & Response Helpers ---

export interface SetupStatusResponse {
  initialized: boolean;
}

export interface SetupInitRequest {
  username: string;
  password: string;
  displayName?: string;
  email?: string;
  siteName?: string;
  siteSubtitle?: string;
  registrationMode?: RegistrationMode;
  allowGuestBrowse?: boolean;
  defaultVisibility?: Visibility;
  seedDemo?: boolean;
  seedDemoData?: boolean;
  setupToken?: string;
}

export interface SetupInitResponse {
  user: SafeUser;
  site: PublicSiteSettings;
  seededCount: number;
}

export interface AuthMeResponse {
  initialized: boolean;
  user: SafeUser | null;
  site: PublicSiteSettings;
}

export interface LoginRequest {
  identifier: string; // username or email
  password: string;
}

export interface RegisterRequest {
  username: string;
  password: string;
  displayName?: string;
  email?: string;
  inviteCode?: string;
}

export interface UpdateProfileRequest {
  displayName?: string;
  email?: string | null;
  currentPassword?: string;
  newPassword?: string;
}

export interface CreatePromptRequest {
  title: string;
  category: PromptCategory;
  visibility?: Visibility;
  promptZh?: string;
  promptEn?: string;
  negativePrompt?: string;
  notes?: string;
  modelHint?: string | null;
  aspectRatio?: string | null;
  coverMediaId?: string | null;
  extraMediaIds?: string[];
  tags?: string[];
  isFeatured?: boolean;
  sourceType?: "MANUAL" | "GENERATED";
  generationJobId?: string | null;
}

export type UpdatePromptRequest = Partial<CreatePromptRequest>;

export interface TagsListResponse {
  items: TagDTO[];
}

export interface MediaUploadResponse {
  asset: MediaAssetDTO;
}

export interface AdminUsersListResponse {
  items: AdminUserDTO[];
}

export interface AdminCreateUserRequest {
  username: string;
  password: string;
  displayName?: string;
  email?: string;
  role?: UserRole;
  dailyQuota?: number;
  permissions?: Partial<UserPermissions>;
}

export interface AdminUpdateUserRequest {
  displayName?: string;
  email?: string | null;
  role?: UserRole;
  status?: UserStatus;
  dailyQuota?: number;
  newPassword?: string;
  permissions?: Partial<UserPermissions>;
}

export interface AdminInvitesListResponse {
  items: InviteCodeDTO[];
}

export interface AdminCreateInviteRequest {
  code?: string;
  maxUses?: number;
  expiresInDays?: number | null;
  note?: string;
}

export interface AdminUpdateInviteRequest {
  isActive?: boolean;
  maxUses?: number;
  note?: string | null;
}

export interface AdminUpdateSettingsRequest {
  siteName?: string;
  siteSubtitle?: string;
  registrationMode?: RegistrationMode;
  allowGuestBrowse?: boolean;
  defaultVisibility?: Visibility;
  defaultUserDailyAiQuota?: number;
  siteDailyAiQuota?: number;
  aiAllowedOrigins?: string[];
}

// --- Phase 2: Multi-Storage Sources & WebDAV Import ---

export type StorageSourceType = "LOCAL" | "S3" | "WEBDAV";
export type WebDavAuthType = "auto" | "password" | "digest" | "none";

export interface LocalStorageConfigMasked {
  root: string;
}

export interface S3StorageConfigMasked {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  hasSecretAccessKey: boolean;
  prefix: string;
  forcePathStyle: boolean;
  publicBaseUrl: string;
}

export interface WebDavStorageConfigMasked {
  url: string;
  username: string;
  hasPassword: boolean;
  authType: WebDavAuthType;
  basePath: string;
}

export type StorageSourceConfigMasked =
  | LocalStorageConfigMasked
  | S3StorageConfigMasked
  | WebDavStorageConfigMasked;

export interface StorageSyncConfig {
  onlyTaggedSidecars: boolean;
  autoSyncEnabled: boolean;
  syncPaths: string[];
  recursive: boolean;
  intervalMinutes: number;
}

export interface StorageSourceDTO {
  id: string;
  name: string;
  type: StorageSourceType;
  config: StorageSourceConfigMasked;
  isDefault: boolean;
  isEnabled: boolean;
  syncConfig: StorageSyncConfig;
  lastSyncedAt: number | null;
  lastSyncStatus: "OK" | "ERROR" | null;
  lastSyncSummary: string | null;
  lastTestedAt: number | null;
  lastTestStatus: "OK" | "ERROR" | null;
  lastTestMessage: string | null;
  assetCount: number;
  totalBytes: number;
  createdAt: number;
  updatedAt: number;
}

export interface AdminStorageListResponse {
  items: StorageSourceDTO[];
}

export interface S3StorageConfigInput {
  endpoint: string;
  region?: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey?: string;
  prefix?: string;
  forcePathStyle?: boolean;
  publicBaseUrl?: string;
}

export interface WebDavStorageConfigInput {
  url: string;
  username?: string;
  password?: string;
  authType?: WebDavAuthType;
  basePath?: string;
}

export interface AdminCreateStorageRequest {
  name: string;
  type: "S3" | "WEBDAV";
  config: S3StorageConfigInput | WebDavStorageConfigInput;
  isDefault?: boolean;
  isEnabled?: boolean;
  syncConfig?: Partial<StorageSyncConfig>;
}

export interface AdminUpdateStorageRequest {
  name?: string;
  config?: S3StorageConfigInput | WebDavStorageConfigInput;
  isDefault?: boolean;
  isEnabled?: boolean;
  syncConfig?: Partial<StorageSyncConfig>;
}

export interface AdminTestStorageConfigRequest {
  type: "S3" | "WEBDAV";
  sourceId?: string;
  config: S3StorageConfigInput | WebDavStorageConfigInput;
}

export interface StorageTestResponse {
  ok: boolean;
  message: string;
  latencyMs: number;
  source?: StorageSourceDTO;
}

export interface RemoteBrowseEntry {
  name: string;
  path: string;
  kind: "directory" | "file";
  sizeBytes: number;
  mimeType: string | null;
  lastModified: number | null;
  isImage: boolean;
  alreadyImported: boolean;
  importedPromptId?: string | null;
}

export interface StorageBrowseResponse {
  source: StorageSourceDTO;
  currentPath: string;
  parentPath: string | null;
  entries: RemoteBrowseEntry[];
}

export interface WebDavImportRequest {
  paths: string[];
  recursive?: boolean;
  category: PromptCategory;
  visibility: Visibility;
  tags?: string[];
  skipExisting?: boolean;
  generateThumbs?: boolean;
  autoTagWithAi?: boolean;
  restoreSidecar?: boolean;
  onlyWithSidecar?: boolean;
  maxFiles?: number;
  async?: boolean;
}

export interface WebDavImportItemResult {
  remotePath: string;
  fileName: string;
  promptId?: string;
  mediaId?: string;
  title?: string;
  reason?: string;
}

export interface WebDavImportResponse {
  sourceId: string;
  scannedCount: number;
  importedCount: number;
  updatedCount?: number;
  restoredCount?: number;
  skippedCount: number;
  failedCount: number;
  aiTagDeferred: boolean;
  imported: WebDavImportItemResult[];
  updated?: WebDavImportItemResult[];
  skipped: WebDavImportItemResult[];
  failed: WebDavImportItemResult[];
}

// --- Phase 3: AI Providers, 3-Slot Generation Workbench & AI Assist ---

export type AiProviderType = "GEMINI" | "OPENAI_COMPAT";
export type AiProviderCapability = "IMAGE" | "CHAT" | "BOTH";
export type AiProviderTask = "IMAGE" | "CHAT";
export type AiProviderScope = "GLOBAL" | "USER";
export type GenerationMode = "COMPOSE" | "TEXT2IMG" | "EDIT";
export type GenerationJobStatus = "PENDING" | "RUNNING" | "SUCCEEDED" | "FAILED";
export type AiAssistAction = "enhance" | "translate" | "caption" | "prepare";

export interface ImageModelSize {
  resolution: string;
  aspectRatio: string;
  size: string;
}

export interface ImageModelExtraParam {
  key: string;
  label?: string;
  type: "string" | "number" | "integer" | "boolean" | "enum";
  options?: string[];
  min?: number;
  max?: number;
  step?: number;
  defaultValue?: string | number | boolean;
  operations?: Array<"generate" | "edit">;
  visibleInWorkbench?: boolean;
  dependsOn?: {
    key: string;
    equals: string | number | boolean;
  };
}

export interface ImageModelProfile {
  sizes: ImageModelSize[];
  defaultResolution: string;
  defaultAspectRatio: string;
  qualities: string[];
  defaultQuality?: string;
  maxReferences: number;
  referenceMode: "edit" | "generation";
  sendResolutionAndRatio: boolean;
  maxN?: number;
  defaultN?: number;
  outputsPerRequest?: number;
  negativePromptField?: string;
  extraParams?: ImageModelExtraParam[];
}

export type ImageModelOverrides = Record<string, ImageModelProfile | null>;

export interface ImageGenerationSettings {
  resolution?: string;
  quality?: string;
  n?: number;
  extraParams?: Record<string, string | number | boolean>;
}

export interface AppliedImageSettings extends ImageGenerationSettings {
  size: string;
  resolution: string;
  n?: number;
  extraParams?: Record<string, string | number | boolean>;
}

export interface AiProviderDTO {
  imageModelOverrides?: ImageModelOverrides;
  id: string;
  name: string;
  providerType: AiProviderType;
  baseUrl: string | null;
  apiKeyMasked: string;
  hasApiKey: boolean;
  models: string[];
  defaultModel: string | null;
  capability: AiProviderCapability;
  scope: AiProviderScope;
  ownerId: string | null;
  isDefault: boolean;
  isEnabled: boolean;
  lastTestedAt: number | null;
  lastTestStatus: "OK" | "ERROR" | null;
  lastTestMessage: string | null;
  usageCount?: number;
  createdAt: number;
  updatedAt: number;
}

export interface AvailableAiProviderOption {
  imageModelProfiles?: Record<string, ImageModelProfile>;
  id: string;
  name: string;
  providerType: AiProviderType;
  capability: AiProviderCapability;
  scope: AiProviderScope;
  models: string[];
  defaultModel: string | null;
  isDefault: boolean;
}

export const DEFAULT_DAILY_AI_QUOTA = 20;

export interface UserQuotaSummary {
  dailyQuota: number;
  usedToday: number;
  remainingToday: number;
  unlimited?: boolean;
}

export interface CreateAiProviderRequest {
  imageModelOverrides?: ImageModelOverrides;
  name: string;
  providerType: AiProviderType;
  capability?: AiProviderCapability;
  baseUrl?: string | null;
  apiKey: string;
  models?: string[];
  defaultModel?: string | null;
  isDefault?: boolean;
  isEnabled?: boolean;
}

export interface UpdateAiProviderRequest {
  imageModelOverrides?: ImageModelOverrides;
  name?: string;
  capability?: AiProviderCapability;
  baseUrl?: string | null;
  apiKey?: string;
  models?: string[];
  defaultModel?: string | null;
  isDefault?: boolean;
  isEnabled?: boolean;
}

export interface TestAiProviderRequest {
  providerType: AiProviderType;
  providerId?: string;
  baseUrl?: string | null;
  apiKey?: string;
  model?: string | null;
}

export interface AiProviderTestResponse {
  ok: boolean;
  message: string;
  latencyMs: number;
  detectedModels?: string[];
  provider?: AiProviderDTO;
}

export interface AiProvidersResponse {
  available: AvailableAiProviderOption[];
  personal: AiProviderDTO[];
  quota: UserQuotaSummary;
}

export interface AdminAiProvidersListResponse {
  items: AiProviderDTO[];
}

export interface GenerationReferenceInput {
  mediaId: string;
  roleKey: string;
  roleLabel: string;
  label?: string;
  promptId?: string | null;
}

export interface GenerationReferenceDTO {
  mediaId: string;
  roleKey: string;
  roleLabel: string;
  label?: string;
  media: MediaAssetDTO;
}

export interface GenerationCandidateDTO {
  index: number;
  status: "SUCCEEDED" | "FAILED";
  mediaId: string | null;
  media: MediaAssetDTO | null;
  width: number | null;
  height: number | null;
  mimeType: string | null;
  revisedPrompt?: string | null;
  errorMessage?: string | null;
}

export interface GenerateImageRequest {
  continuationJobId?: string;
  parentJobId?: string | null;
  parentMediaId?: string | null;
  startNewSeries?: boolean;
  n?: number;
  extraParams?: Record<string, string | number | boolean>;
  imageSettings?: ImageGenerationSettings;
  providerId?: string;
  modelId?: string;
  mode?: GenerationMode;
  prompt?: string;
  negativePrompt?: string;
  aspectRatio?: string | null;
  references?: GenerationReferenceInput[];
  subjectMediaId?: string | null;
  poseMediaId?: string | null;
  outfitMediaId?: string | null;
  sourceMediaId?: string | null;
  async?: boolean;
}

export interface GenerationJobDTO {
  groupId: string;
  parentJobId: string | null;
  parentMediaId: string | null;
  imageSettings?: AppliedImageSettings;
  requestedN: number;
  returnedCount: number;
  selectedCandidateIndex: number;
  candidates: GenerationCandidateDTO[];
  id: string;
  userId: string;
  providerId: string | null;
  providerName: string | null;
  providerScope: AiProviderScope | null;
  modelId: string;
  mode: GenerationMode;
  prompt: string;
  negativePrompt: string;
  aspectRatio: string | null;
  references: GenerationReferenceDTO[];
  subjectMediaId: string | null;
  subjectMedia: MediaAssetDTO | null;
  poseMediaId: string | null;
  poseMedia: MediaAssetDTO | null;
  outfitMediaId: string | null;
  outfitMedia: MediaAssetDTO | null;
  sourceMediaId: string | null;
  sourceMedia: MediaAssetDTO | null;
  outputMediaId: string | null;
  outputMedia: MediaAssetDTO | null;
  status: GenerationJobStatus;
  errorMessage: string | null;
  durationMs: number | null;
  createdAt: number;
  completedAt: number | null;
}

export interface GenerateImageResponse {
  job: GenerationJobDTO;
  quota: UserQuotaSummary;
}

export interface GenerationJobsListResponse {
  items: GenerationJobDTO[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export type GenerationHistoryTurn = Pick<GenerationJobDTO,
  "id" | "prompt" | "negativePrompt" | "modelId" | "outputMedia" |
  "status" | "errorMessage" | "createdAt" | "completedAt" | "parentJobId"
> & {
  candidatesCount?: number;
};

export interface GenerationHistoryGroup {
  id: string;
  roundCount: number;
  updatedAt: number;
  cover: GenerationHistoryTurn;
}

export interface GenerationHistoryResponse {
  items: GenerationHistoryGroup[];
  tags: Array<Pick<TagDTO, "id" | "name">>;
  total: number;
  totalPages: number;
}

export interface GenerationHistoryDetail {
  pageSize: number;
  items: GenerationHistoryTurn[];
  total: number;
  totalPages: number;
}

export type TargetExtractMode = "FULL" | "PERSON" | "OBJECT";

export interface TargetPoint {
  x: number;
  y: number;
}

export interface AssistContextFragment {
  uid?: string;
  roleKey: string;
  roleLabel: string;
  detail: string;
  hasImage?: boolean;
}

export interface WorkbenchFragmentPatch {
  uid?: string;
  roleKey: string;
  roleLabel?: string;
  detailZh: string;
  detailEn?: string;
}

export interface AssistExistingFields {
  title?: string;
  category?: string;
  promptZh?: string;
  promptEn?: string;
  negativePrompt?: string;
  tags?: string[];
}

export interface WorkbenchAssistContext {
  currentSeriesJobId?: string;
  activeJobId?: string;
  editTargetJobId?: string;
  jobIds: string[];
  readJobIds: string[];
  image?: { jobId: string; mediaId: string };
  referenceKeys?: string[];
  messages: Array<{ role: "user" | "assistant"; text: string }>;
}

export interface BatchWorkbenchAssistContext {
  batchId: string;
  scope: "panel" | "batch";
  activeItemId?: string;
  inspectItemId?: string;
  messages: Array<{ role: "user" | "assistant"; text: string }>;
}

export interface BatchPanelPatch {
  itemId: string;
  code?: string;
  title?: string;
  shotSize?: string;
  cameraAngle?: string;
  promptZh?: string;
  promptEn?: string;
  negativePrompt?: string;
  dialogue?: string;
  chainPrev?: boolean;
}

export interface BatchNewPanelDraft {
  title?: string;
  shotSize?: string;
  cameraAngle?: string;
  promptZh: string;
  promptEn?: string;
  negativePrompt?: string;
  dialogue?: string;
  chainPrev?: boolean;
}

export interface BatchAssistSuggestion {
  globalStylePrompt?: string;
  globalStylePromptEn?: string;
  panelPatches?: BatchPanelPatch[];
  newPanels?: BatchNewPanelDraft[];
}

export interface AiAssistRequest {
  workbench?: WorkbenchAssistContext;
  batchWorkbench?: BatchWorkbenchAssistContext;
  action: AiAssistAction;
  providerId?: string;
  modelId?: string;
  prompt?: string;
  promptZh?: string;
  promptEn?: string;
  category?: PromptCategory;
  mediaId?: string;
  imageDataUrl?: string;
  extractMode?: TargetExtractMode;
  targetPoint?: TargetPoint | null;
  targetHint?: string;
  existingFields?: AssistExistingFields;
  contextFragments?: AssistContextFragment[];
}

export interface AiAssistResponse {
  workbenchReferences?: GenerationReferenceDTO[];
  fragmentPatches?: WorkbenchFragmentPatch[];
  batchSuggestion?: BatchAssistSuggestion;
  title?: string;
  category?: PromptCategory;
  promptZh: string;
  promptEn: string;
  negativePrompt?: string;
  tags?: string[];
  aspectRatio?: string | null;
  insight?: string;
  needsClarification?: boolean;
  clarificationQuestion?: string;
  clarificationCandidates?: string[];
  providerName: string;
  modelId: string;
}

export type AiAssistStreamEvent =
  | { type: "step"; step: string; detail?: string }
  | { type: "insight"; insight: string }
  | { type: "delta"; text: string }
  | {
      type: "clarify";
      question: string;
      candidates: string[];
      insight?: string;
    }
  | { type: "result"; data: AiAssistResponse }
  | { type: "error"; message: string; code?: string };

export interface ExtractSubjectRequest {
  mediaId?: string;
  imageDataUrl?: string;
  extractMode: "PERSON" | "OBJECT";
  targetPoint?: TargetPoint | null;
  targetHint?: string;
  providerId?: string;
  modelId?: string;
}

export interface ExtractSubjectResponse {
  imageDataUrl: string;
  mimeType: string;
  modelId: string;
  providerName: string;
}

export interface GenerationParamsFillResponse {
  jobId: string;
  groupId: string;
  parentJobId: string | null;
  providerId: string | null;
  providerName: string | null;
  modelId: string;
  aspectRatio: string | null;
  imageSettings?: AppliedImageSettings;
  references: GenerationReferenceDTO[];
  missingReferenceIds: string[];
  modelChanged: boolean;
  paramsChanged: boolean;
  replayWarnings: string[];
  title: string;
  category: PromptCategory;
  promptZh: string;
  promptEn: string;
  negativePrompt: string;
  modelHint: string;
  tags: string[];
  notes: string;
  matchedSlotCount: number;
}

// --- Phase 4: External AI Agent PATs & OpenAPI ---

export type PatScope =
  | "prompts:read"
  | "prompts:write"
  | "media:read"
  | "media:write"
  | "ai:generate"
  | "ai:assist"
  | "batch:write"
  | "storage:import";

export interface PersonalAccessTokenDTO {
  id: string;
  name: string;
  tokenPrefix: string;
  scopes: PatScope[];
  expiresAt: number | null;
  lastUsedAt: number | null;
  revokedAt: number | null;
  createdAt: number;
}

export interface CreatePatRequest {
  name: string;
  scopes: PatScope[];
  expiresInDays?: number | null;
}

export interface CreatePatResponse {
  pat: PersonalAccessTokenDTO;
  token: string;
}

export interface PatListResponse {
  tokens: PersonalAccessTokenDTO[];
}

// --- Phase 5: Tag Matrix & Admin Quick-Tag Config ---

export type QuickTagConfigMap = Record<string, string[]>;

export interface QuickTagsConfigResponse {
  scopes: QuickTagConfigMap;
  updatedAt: number | null;
}

export interface UpdateQuickTagsConfigRequest {
  scopes: QuickTagConfigMap;
}

// --- Phase 6: Fine-grained RBAC & Session Governance ---

export interface AdminPermissionUserDTO {
  id: string;
  username: string;
  displayName: string;
  email: string | null;
  role: UserRole;
  status: UserStatus;
  dailyQuota: number;
  permissions: UserPermissions;
  activeSessionCount: number;
  activePatCount: number;
  lastLoginAt: number | null;
}

export interface AdminPermissionsResponse {
  guestPermissions: GuestPermissions;
  defaultUserPermissions: UserPermissions;
  users: AdminPermissionUserDTO[];
}

export interface AdminUserSessionDTO {
  id: string;
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: number;
  expiresAt: number;
}

export interface AdminUserAccessResponse {
  userId: string;
  sessions: AdminUserSessionDTO[];
  tokens: PersonalAccessTokenDTO[];
}

// --- Phase 6 Stage 2 & 3: Batch Import Staging Queue & Sidecar ---

export type BatchImportStatus =
  | "PENDING"
  | "GENERATING"
  | "READY"
  | "FAILED"
  | "PUBLISHED";

export interface BatchImportItemDTO {
  id: string;
  batchId: string;
  batchName: string;
  userId: string;
  mediaId: string;
  media: MediaAssetDTO | null;
  sha256: string | null;
  originalFilename: string;
  relativePath: string | null;
  status: BatchImportStatus;
  title: string;
  category: PromptCategory;
  visibility: Visibility;
  promptZh: string;
  promptEn: string;
  negativePrompt: string;
  notes: string;
  tags: string[];
  isNsfw: boolean;
  extractMode: TargetExtractMode;
  aiModelId: string | null;
  errorMessage: string | null;
  publishedPromptId: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface BatchImportListResponse {
  items: BatchImportItemDTO[];
  total: number;
  counts: Record<BatchImportStatus | "ALL", number>;
}

// --- Sidecar Backfill & Auto-Sync ---

export interface SidecarBackfillRequest {
  paths?: string[];
  recursive?: boolean;
  matchBySha256?: boolean;
  crossSource?: boolean;
  overwriteExisting?: boolean;
  maxFiles?: number;
  mode: "preview" | "execute";
  async?: boolean;
}

export type SidecarBackfillItemStatus =
  | "NEED_BACKFILL"
  | "OUTDATED_SIDECAR"
  | "UP_TO_DATE"
  | "UNMATCHED"
  | "WRITTEN"
  | "FAILED";

export interface SidecarBackfillItemResult {
  remotePath: string;
  fileName: string;
  status: SidecarBackfillItemStatus;
  matchedBy?: "PATH" | "SHA256";
  promptId?: string;
  promptTitle?: string;
  reason?: string;
}

export interface SidecarBackfillResponse {
  sourceId: string;
  mode: "preview" | "execute";
  scannedCount: number;
  matchedNeedWriteCount: number;
  upToDateCount: number;
  unmatchedCount: number;
  writtenCount: number;
  failedCount: number;
  items: SidecarBackfillItemResult[];
}

export interface StorageSyncRequest {
  paths?: string[];
  recursive?: boolean;
  onlyWithSidecar?: boolean;
  generateThumbs?: boolean;
  maxFiles?: number;
  async?: boolean;
}

export interface StorageSyncResponse {
  source: StorageSourceDTO;
  result: WebDavImportResponse;
}

// --- Phase 6 Stage 4: Background Tasks & Runtime Logs ---

export type BackgroundTaskKind =
  | "STORAGE_SYNC"
  | "STORAGE_BACKFILL"
  | "STORAGE_IMPORT"
  | "STORAGE_ORPHANS"
  | "AI_GENERATE"
  | "AI_EDIT"
  | "AI_BATCH_GENERATE";

export type BackgroundTaskStatus =
  | "PENDING"
  | "RUNNING"
  | "SUCCEEDED"
  | "FAILED"
  | "CANCELLED";

export interface BackgroundTaskLogEntry {
  at: number;
  stage: string;
  message: string;
  level?: "info" | "warn" | "error";
}

export interface BackgroundTaskDTO {
  id: string;
  kind: BackgroundTaskKind;
  status: BackgroundTaskStatus;
  stage: string;
  actorId: string | null;
  actorName: string | null;
  targetType: string | null;
  targetId: string | null;
  requestId: string | null;
  relatedJobId: string | null;
  totalItems: number;
  processedItems: number;
  succeededItems: number;
  failedItems: number;
  currentItem: string | null;
  summary: Record<string, unknown> | null;
  logs: BackgroundTaskLogEntry[];
  errorStage: string | null;
  errorMessage: string | null;
  createdAt: number;
  startedAt: number | null;
  updatedAt: number;
  completedAt: number | null;
}

export interface BackgroundTaskListResponse {
  items: BackgroundTaskDTO[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface ApiCallLogDTO {
  id: string;
  requestId: string;
  actorId: string | null;
  actorName: string | null;
  patId: string | null;
  callerName: string | null;
  method: string;
  path: string;
  statusCode: number;
  durationMs: number;
  relatedTaskId: string | null;
  relatedJobId: string | null;
  errorCode: string | null;
  errorSummary: string | null;
  ipAddress: string | null;
  createdAt: number;
}

export interface RuntimeLogsListResponse<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface CollectionDTO {
  id: string;
  name: string;
  description: string;
  visibility: Visibility;
  ownerId: string;
  coverMedia: MediaAssetDTO | null;
  itemCount: number;
  containsPrompt?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface CollectionDetailDTO {
  collection: CollectionDTO;
  items: PromptItemDTO[];
}

// --- Storyboard / Comic Batch Generation ---

export type GenerationBatchSource = "UI_CROSS" | "UI_LIST" | "API";

export type GenerationBatchStatus =
  | "DRAFT"
  | "RUNNING"
  | "PAUSED"
  | "SUCCEEDED"
  | "PARTIAL_FAILED"
  | "CANCELLED";

export type GenerationBatchItemStatus =
  | "DRAFT"
  | "DIRTY"
  | "PENDING"
  | "RUNNING"
  | "DONE"
  | "FAILED";

export type GenerationBatchAction =
  | "run"
  | "pause"
  | "resume"
  | "cancel"
  | "retry_failed"
  | "run_item";

export interface GenerationBatchRefSlot {
  id: string;
  mediaId: string;
  roleKey: string;
  roleLabel: string;
  label?: string;
  promptId?: string | null;
}

export interface GenerationBatchCostOptions {
  onlyDirty: boolean;
  pilotFirst: boolean;
  reuseSeed: boolean;
  seed?: number | null;
  n?: number;
}

export interface GenerationBatchItemDTO {
  id: string;
  batchId: string;
  sortOrder: number;
  code: string;
  title: string;
  shotSize: string;
  cameraAngle: string;
  prompt: string;
  negativePrompt: string;
  dialogue: string;
  bubbleStyle: string;
  chainPrev: boolean;
  mutedGlobalRefIds: string[];
  panelRefs: GenerationBatchRefSlot[];
  status: GenerationBatchItemStatus;
  jobId: string | null;
  job: GenerationJobDTO | null;
  outputMediaId: string | null;
  outputMedia: MediaAssetDTO | null;
  retryCount: number;
  errorMessage: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface GenerationBatchItemCounts {
  draft: number;
  dirty: number;
  pending: number;
  running: number;
  done: number;
  failed: number;
}

export interface GenerationBatchDTO {
  id: string;
  userId: string;
  title: string;
  source: GenerationBatchSource;
  status: GenerationBatchStatus;
  globalStylePrompt: string;
  globalBubbleStyle: string;
  globalRefs: GenerationBatchRefSlot[];
  providerId: string | null;
  modelId: string | null;
  aspectRatio: string | null;
  resolution: string | null;
  concurrency: number;
  costOptions: GenerationBatchCostOptions;
  totalItems: number;
  doneItems: number;
  failedItems: number;
  counts: GenerationBatchItemCounts;
  backgroundTaskId: string | null;
  idempotencyKey: string | null;
  webhookUrl: string | null;
  createdAt: number;
  updatedAt: number;
  completedAt: number | null;
  items?: GenerationBatchItemDTO[];
}

export interface GenerationBatchListResponse {
  items: GenerationBatchDTO[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface GenerationBatchResponse {
  batch: GenerationBatchDTO;
  quota?: UserQuotaSummary;
  started?: boolean;
  pausedReason?: string | null;
}
