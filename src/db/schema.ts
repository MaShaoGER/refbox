import { sql } from "drizzle-orm";
import {
  sqliteTable,
  text,
  integer,
  primaryKey,
  index,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  username: text("username").notNull().unique(),
  email: text("email").unique(),
  displayName: text("display_name").notNull(),
  passwordHash: text("password_hash").notNull(),
  role: text("role", { enum: ["ADMIN", "USER"] })
    .notNull()
    .default("USER"),
  status: text("status", { enum: ["ACTIVE", "DISABLED"] })
    .notNull()
    .default("ACTIVE"),
  dailyQuota: integer("daily_quota").notNull().default(0),
  permissionsJson: text("permissions_json"),
  avatarUrl: text("avatar_url"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
  lastLoginAt: integer("last_login_at"),
});

export const sessions = sqliteTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    userAgent: text("user_agent"),
    ipAddress: text("ip_address"),
    expiresAt: integer("expires_at").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [index("idx_sessions_user_id").on(table.userId)]
);

export const siteSettings = sqliteTable("site_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const inviteCodes = sqliteTable("invite_codes", {
  id: text("id").primaryKey(),
  code: text("code").notNull().unique(),
  createdBy: text("created_by").references(() => users.id, {
    onDelete: "set null",
  }),
  maxUses: integer("max_uses").notNull().default(1),
  usedCount: integer("used_count").notNull().default(0),
  expiresAt: integer("expires_at"),
  note: text("note"),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  createdAt: integer("created_at").notNull(),
});

export const storageSources = sqliteTable("storage_sources", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  type: text("type", { enum: ["LOCAL", "S3", "WEBDAV"] }).notNull(),
  configEncrypted: text("config_encrypted").notNull(),
  isDefault: integer("is_default", { mode: "boolean" }).notNull().default(false),
  isEnabled: integer("is_enabled", { mode: "boolean" }).notNull().default(true),
  syncConfigJson: text("sync_config_json").notNull().default("{}"),
  lastSyncedAt: integer("last_synced_at"),
  lastSyncStatus: text("last_sync_status"),
  lastSyncSummary: text("last_sync_summary"),
  lastTestedAt: integer("last_tested_at"),
  lastTestStatus: text("last_test_status"),
  lastTestMessage: text("last_test_message"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const mediaAssets = sqliteTable(
  "media_assets",
  {
    id: text("id").primaryKey(),
    storageSourceId: text("storage_source_id")
      .notNull()
      .references(() => storageSources.id, { onDelete: "restrict" }),
    remotePath: text("remote_path").notNull(),
    thumbPath: text("thumb_path"),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    width: integer("width"),
    height: integer("height"),
    sha256: text("sha256"),
    visibility: text("visibility", {
      enum: ["PUBLIC", "AUTH_ONLY", "PRIVATE"],
    })
      .notNull()
      .default("PUBLIC"),
    ownerId: text("owner_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    index("idx_media_owner").on(table.ownerId),
    index("idx_media_visibility").on(table.visibility),
    index("idx_media_sha256").on(table.sha256),
  ]
);

export const prompts = sqliteTable(
  "prompts",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    category: text("category").notNull().default("FULL"),
    visibility: text("visibility", {
      enum: ["PUBLIC", "AUTH_ONLY", "PRIVATE"],
    })
      .notNull()
      .default("PUBLIC"),
    promptZh: text("prompt_zh").notNull().default(""),
    promptEn: text("prompt_en").notNull().default(""),
    negativePrompt: text("negative_prompt").notNull().default(""),
    notes: text("notes").notNull().default(""),
    modelHint: text("model_hint"),
    aspectRatio: text("aspect_ratio"),
    coverMediaId: text("cover_media_id").references(() => mediaAssets.id, {
      onDelete: "set null",
    }),
    extraMediaIds: text("extra_media_ids").notNull().default("[]"),
    sourceType: text("source_type", {
      enum: ["MANUAL", "WEBDAV_IMPORT", "EXTERNAL_IMPORT", "GENERATED", "API"],
    })
      .notNull()
      .default("MANUAL"),
    sourceMeta: text("source_meta"),
    externalSourceKey: text("external_source_key"),
    authorId: text("author_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    isFeatured: integer("is_featured", { mode: "boolean" })
      .notNull()
      .default(false),
    isNsfw: integer("is_nsfw", { mode: "boolean" })
      .notNull()
      .default(false),
    copyCount: integer("copy_count").notNull().default(0),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    index("idx_prompts_category").on(table.category),
    index("idx_generated_prompts_author_cover").on(table.authorId, table.coverMediaId)
      .where(sql`${table.sourceType} = 'GENERATED'`),
    index("idx_prompts_visibility").on(table.visibility),
    index("idx_prompts_author").on(table.authorId),
    index("idx_prompts_cover_media").on(table.coverMediaId),
    index("idx_prompts_created_at").on(table.createdAt),
    index("idx_prompts_is_nsfw").on(table.isNsfw),
    uniqueIndex("idx_prompts_external_source_key").on(table.externalSourceKey),
  ]
);

export const pixabaySearchCache = sqliteTable("pixabay_search_cache", {
  queryKey: text("query_key").primaryKey(),
  responseJson: text("response_json").notNull(),
  expiresAt: integer("expires_at").notNull(),
}, (table) => [index("idx_pixabay_search_expiry").on(table.expiresAt)]);

export const promptCategories = sqliteTable("prompt_categories", {
  key: text("key").primaryKey(),
  label: text("label").notNull(),
  color: text("color"),
  position: integer("position").notNull(),
  listed: integer("listed", { mode: "boolean" }).notNull().default(true),
  mergedInto: text("merged_into"),
});

export const tags = sqliteTable(
  "tags",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull().unique(),
    slug: text("slug").notNull().unique(),
    color: text("color"),
    namespace: text("namespace"),
    parentId: text("parent_id"),
    metaJson: text("meta_json").notNull().default("{}"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at"),
  },
  (table) => [
    index("idx_tags_namespace").on(table.namespace),
    index("idx_tags_parent").on(table.parentId),
  ]
);

export const tagAliases = sqliteTable(
  "tag_aliases",
  {
    aliasKey: text("alias_key").primaryKey(),
    alias: text("alias").notNull(),
    tagId: text("tag_id")
      .notNull()
      .references(() => tags.id, { onDelete: "cascade" }),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [index("idx_tag_aliases_tag_id").on(table.tagId)]
);

export const promptTags = sqliteTable(
  "prompt_tags",
  {
    promptId: text("prompt_id")
      .notNull()
      .references(() => prompts.id, { onDelete: "cascade" }),
    tagId: text("tag_id")
      .notNull()
      .references(() => tags.id, { onDelete: "cascade" }),
  },
  (table) => [
    primaryKey({ columns: [table.promptId, table.tagId] }),
    index("idx_prompt_tags_tag_id").on(table.tagId),
  ]
);

export const collections = sqliteTable(
  "collections",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    visibility: text("visibility", {
      enum: ["PUBLIC", "AUTH_ONLY", "PRIVATE"],
    })
      .notNull()
      .default("PRIVATE"),
    ownerId: text("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    coverMediaId: text("cover_media_id").references(() => mediaAssets.id, {
      onDelete: "set null",
    }),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [index("idx_collections_owner").on(table.ownerId)]
);

export const collectionItems = sqliteTable(
  "collection_items",
  {
    collectionId: text("collection_id")
      .notNull()
      .references(() => collections.id, { onDelete: "cascade" }),
    promptId: text("prompt_id")
      .notNull()
      .references(() => prompts.id, { onDelete: "cascade" }),
    sortOrder: integer("sort_order").notNull().default(0),
    addedAt: integer("added_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.collectionId, table.promptId] })]
);

// Phase 3: AI Providers & Generation Jobs
export const aiProviders = sqliteTable(
  "ai_providers",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    providerType: text("provider_type", {
      enum: ["GEMINI", "OPENAI_COMPAT"],
    }).notNull(),
    baseUrl: text("base_url"),
    apiKeyEncrypted: text("api_key_encrypted").notNull(),
    modelsJson: text("models_json").notNull().default("[]"),
    imageModelOverridesJson: text("image_model_overrides_json"),
    defaultModel: text("default_model"),
    capability: text("capability", { enum: ["IMAGE", "CHAT", "BOTH"] })
      .notNull()
      .default("BOTH"),
    scope: text("scope", { enum: ["GLOBAL", "USER"] })
      .notNull()
      .default("GLOBAL"),
    ownerId: text("owner_id").references(() => users.id, {
      onDelete: "cascade",
    }),
    isDefault: integer("is_default", { mode: "boolean" })
      .notNull()
      .default(false),
    isEnabled: integer("is_enabled", { mode: "boolean" })
      .notNull()
      .default(true),
    lastTestedAt: integer("last_tested_at"),
    lastTestStatus: text("last_test_status"),
    lastTestMessage: text("last_test_message"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [index("idx_ai_providers_owner").on(table.ownerId)]
);

export const generationJobs = sqliteTable(
  "generation_jobs",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    providerId: text("provider_id").references(() => aiProviders.id, {
      onDelete: "set null",
    }),
    groupId: text("group_id"),
    modelId: text("model_id").notNull(),
    mode: text("mode", { enum: ["COMPOSE", "TEXT2IMG", "EDIT"] })
      .notNull()
      .default("COMPOSE"),
    prompt: text("prompt").notNull(),
    negativePrompt: text("negative_prompt").notNull().default(""),
    aspectRatio: text("aspect_ratio"),
    subjectMediaId: text("subject_media_id").references(() => mediaAssets.id, {
      onDelete: "set null",
    }),
    poseMediaId: text("pose_media_id").references(() => mediaAssets.id, {
      onDelete: "set null",
    }),
    outfitMediaId: text("outfit_media_id").references(() => mediaAssets.id, {
      onDelete: "set null",
    }),
    sourceMediaId: text("source_media_id").references(() => mediaAssets.id, {
      onDelete: "set null",
    }),
    parentJobId: text("parent_job_id"),
    parentMediaId: text("parent_media_id").references(() => mediaAssets.id, {
      onDelete: "set null",
    }),
    outputMediaId: text("output_media_id").references(() => mediaAssets.id, {
      onDelete: "set null",
    }),
    candidatesJson: text("candidates_json"),
    status: text("status", {
      enum: ["PENDING", "RUNNING", "SUCCEEDED", "FAILED"],
    })
      .notNull()
      .default("PENDING"),
    errorMessage: text("error_message"),
    paramsJson: text("params_json"),
    durationMs: integer("duration_ms"),
    createdAt: integer("created_at").notNull(),
    completedAt: integer("completed_at"),
  },
  (table) => [
    index("idx_generation_jobs_user").on(table.userId),
    index("idx_generation_jobs_created").on(table.createdAt),
    index("idx_generation_jobs_parent").on(table.parentJobId),
    index("idx_jobs_owner_output_created").on(table.userId, table.outputMediaId, table.createdAt),
    index("idx_jobs_owner_created").on(table.userId, table.createdAt),
    index("idx_jobs_owner_group_created").on(table.userId, sql`coalesce(${table.groupId}, ${table.id})`, table.createdAt),
  ]
);

// Phase 4: External AI Agent PATs
export const aiUsage = sqliteTable(
  "ai_usage",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    index("idx_ai_usage_user_created").on(table.userId, table.createdAt),
    index("idx_ai_usage_created").on(table.createdAt),
  ]
);

export const personalAccessTokens = sqliteTable(
  "personal_access_tokens",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    tokenPrefix: text("token_prefix").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    scopesJson: text("scopes_json").notNull().default("[]"),
    expiresAt: integer("expires_at"),
    lastUsedAt: integer("last_used_at"),
    revokedAt: integer("revoked_at"),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [index("idx_pats_user").on(table.userId)]
);

export const auditLogs = sqliteTable(
  "audit_logs",
  {
    id: text("id").primaryKey(),
    actorId: text("actor_id").references(() => users.id, {
      onDelete: "set null",
    }),
    action: text("action").notNull(),
    targetType: text("target_type"),
    targetId: text("target_id"),
    detailJson: text("detail_json"),
    ipAddress: text("ip_address"),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [index("idx_audit_logs_created").on(table.createdAt)]
);

// Phase 6: Independent batch import staging queue
export const batchImportItems = sqliteTable(
  "batch_import_items",
  {
    id: text("id").primaryKey(),
    batchId: text("batch_id").notNull(),
    batchName: text("batch_name").notNull().default(""),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    mediaId: text("media_id")
      .notNull()
      .references(() => mediaAssets.id, { onDelete: "cascade" }),
    sha256: text("sha256"),
    originalFilename: text("original_filename").notNull().default(""),
    relativePath: text("relative_path"),
    status: text("status", {
      enum: ["PENDING", "GENERATING", "READY", "FAILED", "PUBLISHED"],
    })
      .notNull()
      .default("PENDING"),
    title: text("title").notNull().default(""),
    category: text("category").notNull().default("FULL"),
    visibility: text("visibility", {
      enum: ["PUBLIC", "AUTH_ONLY", "PRIVATE"],
    })
      .notNull()
      .default("PRIVATE"),
    promptZh: text("prompt_zh").notNull().default(""),
    promptEn: text("prompt_en").notNull().default(""),
    negativePrompt: text("negative_prompt").notNull().default(""),
    notes: text("notes").notNull().default(""),
    tagsJson: text("tags_json").notNull().default("[]"),
    isNsfw: integer("is_nsfw", { mode: "boolean" }).notNull().default(false),
    extractMode: text("extract_mode", {
      enum: ["FULL", "PERSON", "OBJECT"],
    })
      .notNull()
      .default("FULL"),
    aiModelId: text("ai_model_id"),
    errorMessage: text("error_message"),
    sourceMeta: text("source_meta"),
    publishedPromptId: text("published_prompt_id").references(() => prompts.id, {
      onDelete: "set null",
    }),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    index("idx_batch_items_user_status").on(
      table.userId,
      table.status,
      table.createdAt
    ),
    index("idx_batch_items_batch").on(table.batchId),
    index("idx_batch_items_sha256").on(table.sha256),
    index("idx_batch_items_media").on(table.mediaId),
  ]
);

export const backgroundTasks = sqliteTable(
  "background_tasks",
  {
    id: text("id").primaryKey(),
    kind: text("kind", {
      enum: [
        "STORAGE_SYNC",
        "STORAGE_BACKFILL",
        "STORAGE_IMPORT",
        "STORAGE_ORPHANS",
        "AI_GENERATE",
        "AI_EDIT",
        "AI_BATCH_GENERATE",
      ],
    }).notNull(),
    status: text("status", {
      enum: ["PENDING", "RUNNING", "SUCCEEDED", "FAILED", "CANCELLED"],
    })
      .notNull()
      .default("PENDING"),
    stage: text("stage").notNull().default("QUEUED"),
    actorId: text("actor_id").references(() => users.id, {
      onDelete: "set null",
    }),
    targetType: text("target_type"),
    targetId: text("target_id"),
    requestId: text("request_id"),
    relatedJobId: text("related_job_id"),
    totalItems: integer("total_items").notNull().default(0),
    processedItems: integer("processed_items").notNull().default(0),
    succeededItems: integer("succeeded_items").notNull().default(0),
    failedItems: integer("failed_items").notNull().default(0),
    currentItem: text("current_item"),
    summaryJson: text("summary_json"),
    logsJson: text("logs_json").notNull().default("[]"),
    errorStage: text("error_stage"),
    errorMessage: text("error_message"),
    createdAt: integer("created_at").notNull(),
    startedAt: integer("started_at"),
    updatedAt: integer("updated_at").notNull(),
    completedAt: integer("completed_at"),
  },
  (table) => [
    index("idx_bg_tasks_kind_created").on(table.kind, table.createdAt),
    index("idx_bg_tasks_status_updated").on(table.status, table.updatedAt),
    index("idx_bg_tasks_request_id").on(table.requestId),
    index("idx_bg_tasks_job_id").on(table.relatedJobId),
  ]
);

export const apiCallLogs = sqliteTable(
  "api_call_logs",
  {
    id: text("id").primaryKey(),
    requestId: text("request_id").notNull(),
    actorId: text("actor_id").references(() => users.id, {
      onDelete: "set null",
    }),
    patId: text("pat_id"),
    callerName: text("caller_name"),
    method: text("method").notNull(),
    path: text("path").notNull(),
    statusCode: integer("status_code").notNull(),
    durationMs: integer("duration_ms").notNull().default(0),
    relatedTaskId: text("related_task_id"),
    relatedJobId: text("related_job_id"),
    errorCode: text("error_code"),
    errorSummary: text("error_summary"),
    ipAddress: text("ip_address"),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    index("idx_api_logs_created").on(table.createdAt),
    index("idx_api_logs_request_id").on(table.requestId),
    index("idx_api_logs_status_created").on(table.statusCode, table.createdAt),
    index("idx_api_logs_path_created").on(table.path, table.createdAt),
  ]
);

// Comic / Storyboard Batch Generation Workbench
export const generationBatches = sqliteTable(
  "generation_batches",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull().default("未命名分镜故事"),
    source: text("source", {
      enum: ["UI_CROSS", "UI_LIST", "API"],
    })
      .notNull()
      .default("UI_CROSS"),
    status: text("status", {
      enum: ["DRAFT", "RUNNING", "PAUSED", "SUCCEEDED", "PARTIAL_FAILED", "CANCELLED"],
    })
      .notNull()
      .default("DRAFT"),
    globalStylePrompt: text("global_style_prompt").notNull().default(""),
    globalBubbleStyle: text("global_bubble_style").notNull().default(""),
    globalRefsJson: text("global_refs_json").notNull().default("[]"),
    providerId: text("provider_id").references(() => aiProviders.id, {
      onDelete: "set null",
    }),
    modelId: text("model_id"),
    aspectRatio: text("aspect_ratio"),
    resolution: text("resolution"),
    concurrency: integer("concurrency").notNull().default(2),
    costOptionsJson: text("cost_options_json").notNull().default("{}"),
    totalItems: integer("total_items").notNull().default(0),
    doneItems: integer("done_items").notNull().default(0),
    failedItems: integer("failed_items").notNull().default(0),
    backgroundTaskId: text("background_task_id").references(() => backgroundTasks.id, {
      onDelete: "set null",
    }),
    idempotencyKey: text("idempotency_key"),
    webhookUrl: text("webhook_url"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
    completedAt: integer("completed_at"),
  },
  (table) => [
    index("idx_gen_batches_user_created").on(table.userId, table.createdAt),
    index("idx_gen_batches_status").on(table.status),
    uniqueIndex("idx_gen_batches_user_idem")
      .on(table.userId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
  ]
);

export const generationBatchItems = sqliteTable(
  "generation_batch_items",
  {
    id: text("id").primaryKey(),
    batchId: text("batch_id")
      .notNull()
      .references(() => generationBatches.id, { onDelete: "cascade" }),
    sortOrder: integer("sort_order").notNull().default(0),
    code: text("code").notNull().default("P01"),
    title: text("title").notNull().default(""),
    shotSize: text("shot_size").notNull().default(""),
    cameraAngle: text("camera_angle").notNull().default(""),
    prompt: text("prompt").notNull().default(""),
    negativePrompt: text("negative_prompt").notNull().default(""),
    dialogue: text("dialogue").notNull().default(""),
    bubbleStyle: text("bubble_style").notNull().default(""),
    chainPrev: integer("chain_prev", { mode: "boolean" }).notNull().default(false),
    mutedGlobalRefIdsJson: text("muted_global_ref_ids_json").notNull().default("[]"),
    panelRefsJson: text("panel_refs_json").notNull().default("[]"),
    status: text("status", {
      enum: ["DRAFT", "DIRTY", "PENDING", "RUNNING", "DONE", "FAILED"],
    })
      .notNull()
      .default("DRAFT"),
    jobId: text("job_id").references(() => generationJobs.id, {
      onDelete: "set null",
    }),
    retryCount: integer("retry_count").notNull().default(0),
    errorMessage: text("error_message"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    index("idx_gen_batch_items_batch_order").on(table.batchId, table.sortOrder),
    index("idx_gen_batch_items_status").on(table.status),
    index("idx_gen_batch_items_job").on(table.jobId),
  ]
);
