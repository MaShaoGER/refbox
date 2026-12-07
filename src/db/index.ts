import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import * as schema from "./schema";
import { ensureDataDirs, getDbPath } from "@/lib/paths";
import { encryptSecret } from "@/lib/crypto";
import { scheduleRetentionCleanup } from "@/lib/maintenance";

export type RefBoxDb = BetterSQLite3Database<typeof schema>;

const CURRENT_SCHEMA_VERSION = 16;

interface DbContainer {
  dbPath: string;
  sqlite: Database.Database;
  db: RefBoxDb;
  schemaVersion?: number;
  stopRetentionCleanup?: () => void;
}

declare global {
  var __refboxDbContainer: DbContainer | undefined;
}

const BOOTSTRAP_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY NOT NULL,
  username TEXT NOT NULL UNIQUE,
  email TEXT UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'USER',
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  daily_quota INTEGER NOT NULL DEFAULT 0,
  permissions_json TEXT,
  avatar_url TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  last_login_at INTEGER
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  user_agent TEXT,
  ip_address TEXT,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);

CREATE TABLE IF NOT EXISTS site_settings (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS invite_codes (
  id TEXT PRIMARY KEY NOT NULL,
  code TEXT NOT NULL UNIQUE,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  max_uses INTEGER NOT NULL DEFAULT 1,
  used_count INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER,
  note TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS storage_sources (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  config_encrypted TEXT NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0,
  is_enabled INTEGER NOT NULL DEFAULT 1,
  sync_config_json TEXT NOT NULL DEFAULT '{}',
  last_synced_at INTEGER,
  last_sync_status TEXT,
  last_sync_summary TEXT,
  last_tested_at INTEGER,
  last_test_status TEXT,
  last_test_message TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS media_assets (
  id TEXT PRIMARY KEY NOT NULL,
  storage_source_id TEXT NOT NULL REFERENCES storage_sources(id) ON DELETE RESTRICT,
  remote_path TEXT NOT NULL,
  thumb_path TEXT,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  width INTEGER,
  height INTEGER,
  sha256 TEXT,
  visibility TEXT NOT NULL DEFAULT 'PUBLIC',
  owner_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_media_owner ON media_assets(owner_id);
CREATE INDEX IF NOT EXISTS idx_media_visibility ON media_assets(visibility);
CREATE INDEX IF NOT EXISTS idx_media_sha256 ON media_assets(sha256);

CREATE TABLE IF NOT EXISTS prompts (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'FULL',
  visibility TEXT NOT NULL DEFAULT 'PUBLIC',
  prompt_zh TEXT NOT NULL DEFAULT '',
  prompt_en TEXT NOT NULL DEFAULT '',
  negative_prompt TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  model_hint TEXT,
  aspect_ratio TEXT,
  cover_media_id TEXT REFERENCES media_assets(id) ON DELETE SET NULL,
  extra_media_ids TEXT NOT NULL DEFAULT '[]',
  source_type TEXT NOT NULL DEFAULT 'MANUAL',
  source_meta TEXT,
  author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  is_featured INTEGER NOT NULL DEFAULT 0,
  is_nsfw INTEGER NOT NULL DEFAULT 0,
  copy_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_prompts_category ON prompts(category);
CREATE INDEX IF NOT EXISTS idx_prompts_visibility ON prompts(visibility);
CREATE INDEX IF NOT EXISTS idx_prompts_author ON prompts(author_id);
CREATE INDEX IF NOT EXISTS idx_prompts_cover_media ON prompts(cover_media_id);
CREATE INDEX IF NOT EXISTS idx_prompts_created_at ON prompts(created_at);

CREATE TABLE IF NOT EXISTS tags (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL UNIQUE,
  slug TEXT NOT NULL UNIQUE,
  color TEXT,
  namespace TEXT,
  parent_id TEXT REFERENCES tags(id) ON DELETE SET NULL,
  meta_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL,
  updated_at INTEGER
);

CREATE TABLE IF NOT EXISTS tag_aliases (
  alias_key TEXT PRIMARY KEY NOT NULL,
  alias TEXT NOT NULL,
  tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tag_aliases_tag_id ON tag_aliases(tag_id);

CREATE TABLE IF NOT EXISTS prompt_tags (
  prompt_id TEXT NOT NULL REFERENCES prompts(id) ON DELETE CASCADE,
  tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (prompt_id, tag_id)
);
CREATE INDEX IF NOT EXISTS idx_prompt_tags_tag_id ON prompt_tags(tag_id);

CREATE TABLE IF NOT EXISTS collections (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  visibility TEXT NOT NULL DEFAULT 'PRIVATE',
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  cover_media_id TEXT REFERENCES media_assets(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_collections_owner ON collections(owner_id);

CREATE TABLE IF NOT EXISTS collection_items (
  collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  prompt_id TEXT NOT NULL REFERENCES prompts(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  added_at INTEGER NOT NULL,
  PRIMARY KEY (collection_id, prompt_id)
);

CREATE TABLE IF NOT EXISTS ai_providers (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  provider_type TEXT NOT NULL,
  base_url TEXT,
  api_key_encrypted TEXT NOT NULL,
  models_json TEXT NOT NULL DEFAULT '[]',
  image_model_overrides_json TEXT,
  default_model TEXT,
  capability TEXT NOT NULL DEFAULT 'BOTH',
  scope TEXT NOT NULL DEFAULT 'GLOBAL',
  owner_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  is_default INTEGER NOT NULL DEFAULT 0,
  is_enabled INTEGER NOT NULL DEFAULT 1,
  last_tested_at INTEGER,
  last_test_status TEXT,
  last_test_message TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_providers_owner ON ai_providers(owner_id);

CREATE TABLE IF NOT EXISTS generation_jobs (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider_id TEXT REFERENCES ai_providers(id) ON DELETE SET NULL,
  group_id TEXT,
  model_id TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'COMPOSE',
  prompt TEXT NOT NULL,
  negative_prompt TEXT NOT NULL DEFAULT '',
  aspect_ratio TEXT,
  subject_media_id TEXT REFERENCES media_assets(id) ON DELETE SET NULL,
  pose_media_id TEXT REFERENCES media_assets(id) ON DELETE SET NULL,
  outfit_media_id TEXT REFERENCES media_assets(id) ON DELETE SET NULL,
  source_media_id TEXT REFERENCES media_assets(id) ON DELETE SET NULL,
  parent_job_id TEXT REFERENCES generation_jobs(id) ON DELETE SET NULL,
  parent_media_id TEXT REFERENCES media_assets(id) ON DELETE SET NULL,
  output_media_id TEXT REFERENCES media_assets(id) ON DELETE SET NULL,
  candidates_json TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING',
  error_message TEXT,
  params_json TEXT,
  duration_ms INTEGER,
  created_at INTEGER NOT NULL,
  completed_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_generation_jobs_user ON generation_jobs(user_id);
CREATE INDEX IF NOT EXISTS idx_generation_jobs_created ON generation_jobs(created_at);

CREATE TABLE IF NOT EXISTS personal_access_tokens (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  token_prefix TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  scopes_json TEXT NOT NULL DEFAULT '[]',
  expires_at INTEGER,
  last_used_at INTEGER,
  revoked_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pats_user ON personal_access_tokens(user_id);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY NOT NULL,
  actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  target_type TEXT,
  target_id TEXT,
  detail_json TEXT,
  ip_address TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at);

CREATE TABLE IF NOT EXISTS batch_import_items (
  id TEXT PRIMARY KEY NOT NULL,
  batch_id TEXT NOT NULL,
  batch_name TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  media_id TEXT NOT NULL REFERENCES media_assets(id) ON DELETE CASCADE,
  sha256 TEXT,
  original_filename TEXT NOT NULL DEFAULT '',
  relative_path TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING',
  title TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'FULL',
  visibility TEXT NOT NULL DEFAULT 'PRIVATE',
  prompt_zh TEXT NOT NULL DEFAULT '',
  prompt_en TEXT NOT NULL DEFAULT '',
  negative_prompt TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  tags_json TEXT NOT NULL DEFAULT '[]',
  is_nsfw INTEGER NOT NULL DEFAULT 0,
  extract_mode TEXT NOT NULL DEFAULT 'FULL',
  ai_model_id TEXT,
  error_message TEXT,
  source_meta TEXT,
  published_prompt_id TEXT REFERENCES prompts(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_batch_items_user_status ON batch_import_items(user_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_batch_items_batch ON batch_import_items(batch_id);
CREATE INDEX IF NOT EXISTS idx_batch_items_sha256 ON batch_import_items(sha256);
CREATE INDEX IF NOT EXISTS idx_batch_items_media ON batch_import_items(media_id);

CREATE TABLE IF NOT EXISTS background_tasks (
  id TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING',
  stage TEXT NOT NULL DEFAULT 'QUEUED',
  actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  target_type TEXT,
  target_id TEXT,
  request_id TEXT,
  related_job_id TEXT,
  total_items INTEGER NOT NULL DEFAULT 0,
  processed_items INTEGER NOT NULL DEFAULT 0,
  succeeded_items INTEGER NOT NULL DEFAULT 0,
  failed_items INTEGER NOT NULL DEFAULT 0,
  current_item TEXT,
  summary_json TEXT,
  logs_json TEXT NOT NULL DEFAULT '[]',
  error_stage TEXT,
  error_message TEXT,
  created_at INTEGER NOT NULL,
  started_at INTEGER,
  updated_at INTEGER NOT NULL,
  completed_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_bg_tasks_kind_created ON background_tasks(kind, created_at);
CREATE INDEX IF NOT EXISTS idx_bg_tasks_status_updated ON background_tasks(status, updated_at);
CREATE INDEX IF NOT EXISTS idx_bg_tasks_request_id ON background_tasks(request_id);
CREATE INDEX IF NOT EXISTS idx_bg_tasks_job_id ON background_tasks(related_job_id);

CREATE TABLE IF NOT EXISTS api_call_logs (
  id TEXT PRIMARY KEY NOT NULL,
  request_id TEXT NOT NULL,
  actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  pat_id TEXT,
  caller_name TEXT,
  method TEXT NOT NULL,
  path TEXT NOT NULL,
  status_code INTEGER NOT NULL,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  related_task_id TEXT,
  related_job_id TEXT,
  error_code TEXT,
  error_summary TEXT,
  ip_address TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_api_logs_created ON api_call_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_api_logs_request_id ON api_call_logs(request_id);
CREATE INDEX IF NOT EXISTS idx_api_logs_status_created ON api_call_logs(status_code, created_at);
CREATE INDEX IF NOT EXISTS idx_api_logs_path_created ON api_call_logs(path, created_at);

CREATE TABLE IF NOT EXISTS generation_batches (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT '未命名分镜故事',
  source TEXT NOT NULL DEFAULT 'UI_CROSS',
  status TEXT NOT NULL DEFAULT 'DRAFT',
  global_style_prompt TEXT NOT NULL DEFAULT '',
  global_bubble_style TEXT NOT NULL DEFAULT '',
  global_refs_json TEXT NOT NULL DEFAULT '[]',
  provider_id TEXT REFERENCES ai_providers(id) ON DELETE SET NULL,
  model_id TEXT,
  aspect_ratio TEXT,
  resolution TEXT,
  concurrency INTEGER NOT NULL DEFAULT 2,
  cost_options_json TEXT NOT NULL DEFAULT '{}',
  total_items INTEGER NOT NULL DEFAULT 0,
  done_items INTEGER NOT NULL DEFAULT 0,
  failed_items INTEGER NOT NULL DEFAULT 0,
  background_task_id TEXT REFERENCES background_tasks(id) ON DELETE SET NULL,
  idempotency_key TEXT,
  webhook_url TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  completed_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_gen_batches_user_created ON generation_batches(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_gen_batches_status ON generation_batches(status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_gen_batches_user_idem ON generation_batches(user_id, idempotency_key) WHERE idempotency_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS generation_batch_items (
  id TEXT PRIMARY KEY NOT NULL,
  batch_id TEXT NOT NULL REFERENCES generation_batches(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  code TEXT NOT NULL DEFAULT 'P01',
  title TEXT NOT NULL DEFAULT '',
  shot_size TEXT NOT NULL DEFAULT '',
  camera_angle TEXT NOT NULL DEFAULT '',
  prompt TEXT NOT NULL DEFAULT '',
  negative_prompt TEXT NOT NULL DEFAULT '',
  dialogue TEXT NOT NULL DEFAULT '',
  bubble_style TEXT NOT NULL DEFAULT '',
  chain_prev INTEGER NOT NULL DEFAULT 0,
  muted_global_ref_ids_json TEXT NOT NULL DEFAULT '[]',
  panel_refs_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'DRAFT',
  job_id TEXT REFERENCES generation_jobs(id) ON DELETE SET NULL,
  retry_count INTEGER NOT NULL DEFAULT 0,
  error_message TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_gen_batch_items_batch_order ON generation_batch_items(batch_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_gen_batch_items_status ON generation_batch_items(status);
CREATE INDEX IF NOT EXISTS idx_gen_batch_items_job ON generation_batch_items(job_id);
`;

function ensureDefaultLocalStorage(sqlite: Database.Database): void {
  const existing = sqlite
    .prepare("SELECT id FROM storage_sources WHERE id = 'local'")
    .get();
  if (!existing) {
    const now = Date.now();
    const encryptedConfig = encryptSecret(JSON.stringify({ root: "uploads" }));
    sqlite
      .prepare(
        `INSERT INTO storage_sources (id, name, type, config_encrypted, is_default, is_enabled, created_at, updated_at)
         VALUES ('local', '本地存储', 'LOCAL', ?, 1, 1, ?, ?)`
      )
      .run(encryptedConfig, now, now);
  }
}

function ensureSchemaMigrations(sqlite: Database.Database): void {
  sqlite.transaction(() => {
    const columns = sqlite
      .prepare("PRAGMA table_info(ai_providers)")
      .all() as Array<{ name: string }>;
    if (!columns.some((col) => col.name === "capability")) {
      sqlite.exec(
        "ALTER TABLE ai_providers ADD COLUMN capability TEXT NOT NULL DEFAULT 'BOTH'"
      );
    }

    if (Number(sqlite.pragma("user_version", { simple: true })) < 3) {
      sqlite.exec(`
        CREATE TABLE IF NOT EXISTS ai_usage (
          id TEXT PRIMARY KEY NOT NULL,
          user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          created_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_ai_usage_user_created ON ai_usage(user_id, created_at);
        CREATE INDEX IF NOT EXISTS idx_ai_usage_created ON ai_usage(created_at);
        INSERT OR IGNORE INTO ai_usage (id, user_id, created_at)
          SELECT jobs.id, jobs.user_id, jobs.created_at
          FROM generation_jobs AS jobs
          LEFT JOIN ai_providers AS providers ON jobs.provider_id = providers.id
          WHERE jobs.status IN ('RUNNING', 'SUCCEEDED', 'FAILED')
            AND COALESCE(
              CASE WHEN json_valid(jobs.params_json)
                THEN json_extract(jobs.params_json, '$.providerScope') END,
              providers.scope, 'GLOBAL'
            ) = 'GLOBAL';
        PRAGMA user_version = 3;
      `);
    }
    if (Number(sqlite.pragma("user_version", { simple: true })) < 4) {
      sqlite.exec(`
        CREATE TABLE IF NOT EXISTS prompt_categories (
          key TEXT PRIMARY KEY NOT NULL,
          label TEXT NOT NULL,
          color TEXT,
          position INTEGER NOT NULL,
          listed INTEGER NOT NULL DEFAULT 1,
          merged_into TEXT
        );
        PRAGMA user_version = 4;
      `);
    }
    if (Number(sqlite.pragma("user_version", { simple: true })) < 5) {
      const jobColumns = sqlite.prepare("PRAGMA table_info(generation_jobs)").all() as Array<{ name: string }>;
      if (!jobColumns.some(({ name }) => name === "group_id")) {
        sqlite.exec("ALTER TABLE generation_jobs ADD COLUMN group_id TEXT");
      }
      sqlite.exec(`
        CREATE INDEX IF NOT EXISTS idx_jobs_owner_output_created
          ON generation_jobs(user_id, output_media_id, created_at);
        CREATE INDEX IF NOT EXISTS idx_jobs_owner_created
          ON generation_jobs(user_id, created_at);
        CREATE INDEX IF NOT EXISTS idx_generated_prompts_author_cover
          ON prompts(author_id, cover_media_id) WHERE source_type = 'GENERATED';
        WITH RECURSIVE links(id, parent_id) AS MATERIALIZED (
          SELECT child.id, (
            SELECT parent.id FROM generation_jobs AS parent
            WHERE parent.user_id = child.user_id
              AND parent.output_media_id = child.source_media_id
              AND parent.created_at < child.created_at AND parent.status = 'SUCCEEDED'
            ORDER BY parent.created_at DESC, parent.id DESC LIMIT 1
          )
          FROM generation_jobs AS child
        ), roots(id, group_id) AS (
          SELECT id, id FROM links WHERE parent_id IS NULL
          UNION ALL
          SELECT links.id, roots.group_id FROM links JOIN roots ON links.parent_id = roots.id
        )
        UPDATE generation_jobs
        SET group_id = (SELECT roots.group_id FROM roots WHERE roots.id = generation_jobs.id)
        WHERE group_id IS NULL;
        CREATE INDEX IF NOT EXISTS idx_jobs_owner_group_created
          ON generation_jobs(user_id, coalesce(group_id, id), created_at);
        PRAGMA user_version = 5;
      `);
    }
    if (Number(sqlite.pragma("user_version", { simple: true })) < 6) {
      const promptColumns = sqlite.prepare("PRAGMA table_info(prompts)").all() as Array<{ name: string }>;
      if (!promptColumns.some(({ name }) => name === "external_source_key")) {
        sqlite.exec("ALTER TABLE prompts ADD COLUMN external_source_key TEXT");
      }
      sqlite.exec(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_prompts_external_source_key ON prompts(external_source_key);
        PRAGMA user_version = 6;
      `);
    }
    if (Number(sqlite.pragma("user_version", { simple: true })) < 7) {
      sqlite.exec(`
        CREATE TABLE IF NOT EXISTS pixabay_search_cache (
          query_key TEXT PRIMARY KEY NOT NULL,
          response_json TEXT NOT NULL,
          expires_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_pixabay_search_expiry ON pixabay_search_cache(expires_at);
        PRAGMA user_version = 7;
      `);
    }
    if (Number(sqlite.pragma("user_version", { simple: true })) < 8) {
      const promptColumns = sqlite.prepare("PRAGMA table_info(prompts)").all() as Array<{ name: string }>;
      if (!promptColumns.some(({ name }) => name === "is_nsfw")) {
        sqlite.exec("ALTER TABLE prompts ADD COLUMN is_nsfw INTEGER NOT NULL DEFAULT 0");
      }
      sqlite.exec(`
        CREATE INDEX IF NOT EXISTS idx_prompts_is_nsfw ON prompts(is_nsfw);
        PRAGMA user_version = 8;
      `);
    }
    if (Number(sqlite.pragma("user_version", { simple: true })) < 9) {
      const userColumns = sqlite.prepare("PRAGMA table_info(users)").all() as Array<{ name: string }>;
      if (!userColumns.some(({ name }) => name === "permissions_json")) {
        sqlite.exec("ALTER TABLE users ADD COLUMN permissions_json TEXT");
      }
      sqlite.exec(`PRAGMA user_version = 9;`);
    }
    if (Number(sqlite.pragma("user_version", { simple: true })) < 10) {
      sqlite.exec(`
        CREATE INDEX IF NOT EXISTS idx_media_sha256 ON media_assets(sha256);
        CREATE INDEX IF NOT EXISTS idx_prompts_cover_media ON prompts(cover_media_id);
        CREATE TABLE IF NOT EXISTS batch_import_items (
          id TEXT PRIMARY KEY NOT NULL,
          batch_id TEXT NOT NULL,
          batch_name TEXT NOT NULL DEFAULT '',
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          media_id TEXT NOT NULL REFERENCES media_assets(id) ON DELETE CASCADE,
          sha256 TEXT,
          original_filename TEXT NOT NULL DEFAULT '',
          relative_path TEXT,
          status TEXT NOT NULL DEFAULT 'PENDING',
          title TEXT NOT NULL DEFAULT '',
          category TEXT NOT NULL DEFAULT 'FULL',
          visibility TEXT NOT NULL DEFAULT 'PRIVATE',
          prompt_zh TEXT NOT NULL DEFAULT '',
          prompt_en TEXT NOT NULL DEFAULT '',
          negative_prompt TEXT NOT NULL DEFAULT '',
          notes TEXT NOT NULL DEFAULT '',
          tags_json TEXT NOT NULL DEFAULT '[]',
          is_nsfw INTEGER NOT NULL DEFAULT 0,
          extract_mode TEXT NOT NULL DEFAULT 'FULL',
          ai_model_id TEXT,
          error_message TEXT,
          source_meta TEXT,
          published_prompt_id TEXT REFERENCES prompts(id) ON DELETE SET NULL,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_batch_items_user_status ON batch_import_items(user_id, status, created_at);
        CREATE INDEX IF NOT EXISTS idx_batch_items_batch ON batch_import_items(batch_id);
        CREATE INDEX IF NOT EXISTS idx_batch_items_sha256 ON batch_import_items(sha256);
        CREATE INDEX IF NOT EXISTS idx_batch_items_media ON batch_import_items(media_id);
        PRAGMA user_version = 10;
      `);
    }
    if (Number(sqlite.pragma("user_version", { simple: true })) < 11) {
      const tagColumns = sqlite
        .prepare("PRAGMA table_info(tags)")
        .all() as Array<{ name: string }>;
      if (!tagColumns.some((c) => c.name === "namespace")) {
        sqlite.exec("ALTER TABLE tags ADD COLUMN namespace TEXT");
      }
      if (!tagColumns.some((c) => c.name === "parent_id")) {
        sqlite.exec("ALTER TABLE tags ADD COLUMN parent_id TEXT REFERENCES tags(id) ON DELETE SET NULL");
      }
      if (!tagColumns.some((c) => c.name === "meta_json")) {
        sqlite.exec("ALTER TABLE tags ADD COLUMN meta_json TEXT NOT NULL DEFAULT '{}'");
      }
      if (!tagColumns.some((c) => c.name === "updated_at")) {
        sqlite.exec("ALTER TABLE tags ADD COLUMN updated_at INTEGER");
      }

      const sourceColumns = sqlite
        .prepare("PRAGMA table_info(storage_sources)")
        .all() as Array<{ name: string }>;
      if (!sourceColumns.some((c) => c.name === "sync_config_json")) {
        sqlite.exec("ALTER TABLE storage_sources ADD COLUMN sync_config_json TEXT NOT NULL DEFAULT '{}'");
      }
      if (!sourceColumns.some((c) => c.name === "last_synced_at")) {
        sqlite.exec("ALTER TABLE storage_sources ADD COLUMN last_synced_at INTEGER");
      }
      if (!sourceColumns.some((c) => c.name === "last_sync_status")) {
        sqlite.exec("ALTER TABLE storage_sources ADD COLUMN last_sync_status TEXT");
      }
      if (!sourceColumns.some((c) => c.name === "last_sync_summary")) {
        sqlite.exec("ALTER TABLE storage_sources ADD COLUMN last_sync_summary TEXT");
      }

      sqlite.exec(`
        CREATE INDEX IF NOT EXISTS idx_tags_namespace ON tags(namespace);
        CREATE INDEX IF NOT EXISTS idx_tags_parent ON tags(parent_id);
        CREATE TABLE IF NOT EXISTS tag_aliases (
          alias_key TEXT PRIMARY KEY NOT NULL,
          alias TEXT NOT NULL,
          tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
          created_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_tag_aliases_tag_id ON tag_aliases(tag_id);
        PRAGMA user_version = 11;
      `);
    }

    if (Number(sqlite.pragma("user_version", { simple: true })) < 12) {
      if (!columns.some((col) => col.name === "image_model_overrides_json")) {
        sqlite.exec("ALTER TABLE ai_providers ADD COLUMN image_model_overrides_json TEXT");
      }
      sqlite.pragma("user_version = 12");
    }

    if (Number(sqlite.pragma("user_version", { simple: true })) < 13) {
      const jobColumns = sqlite
        .prepare("PRAGMA table_info(generation_jobs)")
        .all() as Array<{ name: string }>;
      if (!jobColumns.some((col) => col.name === "parent_job_id")) {
        sqlite.exec("ALTER TABLE generation_jobs ADD COLUMN parent_job_id TEXT REFERENCES generation_jobs(id) ON DELETE SET NULL");
      }
      if (!jobColumns.some((col) => col.name === "parent_media_id")) {
        sqlite.exec("ALTER TABLE generation_jobs ADD COLUMN parent_media_id TEXT REFERENCES media_assets(id) ON DELETE SET NULL");
      }
      if (!jobColumns.some((col) => col.name === "candidates_json")) {
        sqlite.exec("ALTER TABLE generation_jobs ADD COLUMN candidates_json TEXT");
      }

      sqlite.exec(`
        CREATE INDEX IF NOT EXISTS idx_generation_jobs_parent ON generation_jobs(parent_job_id);
        CREATE TABLE IF NOT EXISTS background_tasks (
          id TEXT PRIMARY KEY NOT NULL,
          kind TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'PENDING',
          stage TEXT NOT NULL DEFAULT 'QUEUED',
          actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          target_type TEXT,
          target_id TEXT,
          request_id TEXT,
          related_job_id TEXT,
          total_items INTEGER NOT NULL DEFAULT 0,
          processed_items INTEGER NOT NULL DEFAULT 0,
          succeeded_items INTEGER NOT NULL DEFAULT 0,
          failed_items INTEGER NOT NULL DEFAULT 0,
          current_item TEXT,
          summary_json TEXT,
          logs_json TEXT NOT NULL DEFAULT '[]',
          error_stage TEXT,
          error_message TEXT,
          created_at INTEGER NOT NULL,
          started_at INTEGER,
          updated_at INTEGER NOT NULL,
          completed_at INTEGER
        );
        CREATE INDEX IF NOT EXISTS idx_bg_tasks_kind_created ON background_tasks(kind, created_at);
        CREATE INDEX IF NOT EXISTS idx_bg_tasks_status_updated ON background_tasks(status, updated_at);
        CREATE INDEX IF NOT EXISTS idx_bg_tasks_request_id ON background_tasks(request_id);
        CREATE INDEX IF NOT EXISTS idx_bg_tasks_job_id ON background_tasks(related_job_id);
        CREATE TABLE IF NOT EXISTS api_call_logs (
          id TEXT PRIMARY KEY NOT NULL,
          request_id TEXT NOT NULL,
          actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          pat_id TEXT,
          caller_name TEXT,
          method TEXT NOT NULL,
          path TEXT NOT NULL,
          status_code INTEGER NOT NULL,
          duration_ms INTEGER NOT NULL DEFAULT 0,
          related_task_id TEXT,
          related_job_id TEXT,
          error_code TEXT,
          error_summary TEXT,
          ip_address TEXT,
          created_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_api_logs_created ON api_call_logs(created_at);
        CREATE INDEX IF NOT EXISTS idx_api_logs_request_id ON api_call_logs(request_id);
        CREATE INDEX IF NOT EXISTS idx_api_logs_status_created ON api_call_logs(status_code, created_at);
        CREATE INDEX IF NOT EXISTS idx_api_logs_path_created ON api_call_logs(path, created_at);
        PRAGMA user_version = 13;
      `);
    }

    if (Number(sqlite.pragma("user_version", { simple: true })) < 14) {
      sqlite.exec(`
        CREATE VIRTUAL TABLE IF NOT EXISTS prompts_fts USING fts5(
          title,
          prompt_zh,
          prompt_en,
          notes,
          model_hint,
          content='prompts',
          content_rowid='rowid',
          tokenize='trigram'
        );
        CREATE TRIGGER IF NOT EXISTS prompts_fts_ai AFTER INSERT ON prompts BEGIN
          INSERT INTO prompts_fts(rowid, title, prompt_zh, prompt_en, notes, model_hint)
          VALUES (new.rowid, new.title, new.prompt_zh, new.prompt_en, new.notes, coalesce(new.model_hint, ''));
        END;
        CREATE TRIGGER IF NOT EXISTS prompts_fts_ad AFTER DELETE ON prompts BEGIN
          INSERT INTO prompts_fts(prompts_fts, rowid, title, prompt_zh, prompt_en, notes, model_hint)
          VALUES ('delete', old.rowid, old.title, old.prompt_zh, old.prompt_en, old.notes, coalesce(old.model_hint, ''));
        END;
        CREATE TRIGGER IF NOT EXISTS prompts_fts_au AFTER UPDATE OF title, prompt_zh, prompt_en, notes, model_hint ON prompts BEGIN
          INSERT INTO prompts_fts(prompts_fts, rowid, title, prompt_zh, prompt_en, notes, model_hint)
          VALUES ('delete', old.rowid, old.title, old.prompt_zh, old.prompt_en, old.notes, coalesce(old.model_hint, ''));
          INSERT INTO prompts_fts(rowid, title, prompt_zh, prompt_en, notes, model_hint)
          VALUES (new.rowid, new.title, new.prompt_zh, new.prompt_en, new.notes, coalesce(new.model_hint, ''));
        END;
        INSERT INTO prompts_fts(prompts_fts) VALUES('rebuild');
        PRAGMA user_version = 14;
      `);
    }

    if (Number(sqlite.pragma("user_version", { simple: true })) < 15) {
      sqlite.exec(`
        CREATE TABLE IF NOT EXISTS generation_batches (
          id TEXT PRIMARY KEY NOT NULL,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          title TEXT NOT NULL DEFAULT '未命名分镜故事',
          source TEXT NOT NULL DEFAULT 'UI_CROSS',
          status TEXT NOT NULL DEFAULT 'DRAFT',
          global_style_prompt TEXT NOT NULL DEFAULT '',
          global_refs_json TEXT NOT NULL DEFAULT '[]',
          provider_id TEXT REFERENCES ai_providers(id) ON DELETE SET NULL,
          model_id TEXT,
          aspect_ratio TEXT,
          resolution TEXT,
          concurrency INTEGER NOT NULL DEFAULT 2,
          cost_options_json TEXT NOT NULL DEFAULT '{}',
          total_items INTEGER NOT NULL DEFAULT 0,
          done_items INTEGER NOT NULL DEFAULT 0,
          failed_items INTEGER NOT NULL DEFAULT 0,
          background_task_id TEXT REFERENCES background_tasks(id) ON DELETE SET NULL,
          idempotency_key TEXT,
          webhook_url TEXT,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          completed_at INTEGER
        );
        CREATE INDEX IF NOT EXISTS idx_gen_batches_user_created ON generation_batches(user_id, created_at);
        CREATE INDEX IF NOT EXISTS idx_gen_batches_status ON generation_batches(status);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_gen_batches_user_idem ON generation_batches(user_id, idempotency_key) WHERE idempotency_key IS NOT NULL;

        CREATE TABLE IF NOT EXISTS generation_batch_items (
          id TEXT PRIMARY KEY NOT NULL,
          batch_id TEXT NOT NULL REFERENCES generation_batches(id) ON DELETE CASCADE,
          sort_order INTEGER NOT NULL DEFAULT 0,
          code TEXT NOT NULL DEFAULT 'P01',
          title TEXT NOT NULL DEFAULT '',
          shot_size TEXT NOT NULL DEFAULT '',
          camera_angle TEXT NOT NULL DEFAULT '',
          prompt TEXT NOT NULL DEFAULT '',
          negative_prompt TEXT NOT NULL DEFAULT '',
          dialogue TEXT NOT NULL DEFAULT '',
          chain_prev INTEGER NOT NULL DEFAULT 0,
          muted_global_ref_ids_json TEXT NOT NULL DEFAULT '[]',
          panel_refs_json TEXT NOT NULL DEFAULT '[]',
          status TEXT NOT NULL DEFAULT 'DRAFT',
          job_id TEXT REFERENCES generation_jobs(id) ON DELETE SET NULL,
          retry_count INTEGER NOT NULL DEFAULT 0,
          error_message TEXT,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_gen_batch_items_batch_order ON generation_batch_items(batch_id, sort_order);
        CREATE INDEX IF NOT EXISTS idx_gen_batch_items_status ON generation_batch_items(status);
        CREATE INDEX IF NOT EXISTS idx_gen_batch_items_job ON generation_batch_items(job_id);
        PRAGMA user_version = 15;
      `);
    }

    if (Number(sqlite.pragma("user_version", { simple: true })) < 16) {
      const batchColumns = sqlite
        .prepare("PRAGMA table_info(generation_batches)")
        .all() as Array<{ name: string }>;
      if (!batchColumns.some((col) => col.name === "global_bubble_style")) {
        sqlite.exec("ALTER TABLE generation_batches ADD COLUMN global_bubble_style TEXT NOT NULL DEFAULT ''");
      }

      const itemColumns = sqlite
        .prepare("PRAGMA table_info(generation_batch_items)")
        .all() as Array<{ name: string }>;
      if (!itemColumns.some((col) => col.name === "bubble_style")) {
        sqlite.exec("ALTER TABLE generation_batch_items ADD COLUMN bubble_style TEXT NOT NULL DEFAULT ''");
      }

      sqlite.pragma("user_version = 16");
    }
  }).immediate();
}

function getContainer(): DbContainer {
  const dbPath = getDbPath();
  if (globalThis.__refboxDbContainer) {
    if (globalThis.__refboxDbContainer.dbPath === dbPath) {
      if (globalThis.__refboxDbContainer.schemaVersion !== CURRENT_SCHEMA_VERSION) {
        ensureSchemaMigrations(globalThis.__refboxDbContainer.sqlite);
        globalThis.__refboxDbContainer.db = drizzle(
          globalThis.__refboxDbContainer.sqlite,
          { schema }
        );
        globalThis.__refboxDbContainer.schemaVersion = CURRENT_SCHEMA_VERSION;
      }
      globalThis.__refboxDbContainer.stopRetentionCleanup ??= scheduleRetentionCleanup();
      return globalThis.__refboxDbContainer;
    }
    globalThis.__refboxDbContainer.stopRetentionCleanup?.();
    try {
      globalThis.__refboxDbContainer.sqlite.close();
    } catch {
      // ignore close errors on path switch
    }
    globalThis.__refboxDbContainer = undefined;
  }

  ensureDataDirs();
  const parentDir = path.dirname(dbPath);
  if (!fs.existsSync(parentDir)) {
    fs.mkdirSync(parentDir, { recursive: true });
  }

  const sqlite = new Database(dbPath);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");

  sqlite.exec(BOOTSTRAP_SQL);
  ensureSchemaMigrations(sqlite);
  ensureDefaultLocalStorage(sqlite);

  const db = drizzle(sqlite, { schema });
  const container: DbContainer = {
    dbPath,
    sqlite,
    db,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    stopRetentionCleanup: scheduleRetentionCleanup(),
  };
  globalThis.__refboxDbContainer = container;

  return container;
}

export function getDb(): RefBoxDb {
  return getContainer().db;
}

export function getSqlite(): Database.Database {
  return getContainer().sqlite;
}
