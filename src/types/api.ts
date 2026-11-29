export type PromptCategory = "POSE" | "OUTFIT" | "SUBJECT" | "SCENE" | "FULL";
export type Visibility = "PUBLIC" | "AUTH_ONLY" | "PRIVATE";
export type RegistrationMode = "OPEN" | "INVITE_ONLY" | "ADMIN_ONLY";
export type UserRole = "ADMIN" | "USER";
export type UserStatus = "ACTIVE" | "DISABLED";
export type PromptSourceType =
  | "MANUAL"
  | "WEBDAV_IMPORT"
  | "GENERATED"
  | "API";
export type PromptSortOption = "latest" | "popular" | "featured" | "oldest";

export const PROMPT_CATEGORIES: readonly PromptCategory[] = [
  "POSE",
  "OUTFIT",
  "SUBJECT",
  "SCENE",
  "FULL",
] as const;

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

export interface SafeUser {
  id: string;
  username: string;
  email: string | null;
  displayName: string;
  role: UserRole;
  status: UserStatus;
  dailyQuota: number;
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

export interface TagDTO {
  id: string;
  name: string;
  slug: string;
  color: string | null;
  promptCount?: number;
}

export interface PromptAuthorDTO {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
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
  authorId: string;
  author: PromptAuthorDTO;
  tags: TagDTO[];
  isFeatured: boolean;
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
  categoryCounts: Record<PromptCategory | "ALL", number>;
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
}

export interface AdminUpdateUserRequest {
  displayName?: string;
  email?: string | null;
  role?: UserRole;
  status?: UserStatus;
  dailyQuota?: number;
  newPassword?: string;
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
}
