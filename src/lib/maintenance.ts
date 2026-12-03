import { getSqlite } from "@/db";

export const DEFAULT_RETENTION_DAYS = {
  aiUsage: 90,
  apiCallLogs: 30,
  backgroundTasks: 30,
} as const;

export interface RetentionCleanupOptions {
  aiUsageDays?: number;
  apiCallLogsDays?: number;
  backgroundTasksDays?: number;
  now?: number;
}

export interface RetentionCleanupResult {
  sessions: number;
  pixabaySearchCache: number;
  aiUsage: number;
  apiCallLogs: number;
  backgroundTasks: number;
  totalDeleted: number;
  ranAt: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function runRetentionCleanup(
  options: RetentionCleanupOptions = {}
): RetentionCleanupResult {
  const now = options.now ?? Date.now();
  const aiUsageDays = options.aiUsageDays ?? DEFAULT_RETENTION_DAYS.aiUsage;
  const apiCallLogsDays = options.apiCallLogsDays ?? DEFAULT_RETENTION_DAYS.apiCallLogs;
  const backgroundTasksDays =
    options.backgroundTasksDays ?? DEFAULT_RETENTION_DAYS.backgroundTasks;

  const sqlite = getSqlite();

  return sqlite.transaction(() => {
    const sessionsDeleted = sqlite
      .prepare("DELETE FROM sessions WHERE expires_at < ?")
      .run(now).changes;

    const pixabayDeleted = sqlite
      .prepare("DELETE FROM pixabay_search_cache WHERE expires_at < ?")
      .run(now).changes;

    const aiUsageDeleted = sqlite
      .prepare("DELETE FROM ai_usage WHERE created_at < ?")
      .run(now - aiUsageDays * DAY_MS).changes;

    const apiLogsDeleted = sqlite
      .prepare("DELETE FROM api_call_logs WHERE created_at < ?")
      .run(now - apiCallLogsDays * DAY_MS).changes;

    const tasksDeleted = sqlite
      .prepare(
        "DELETE FROM background_tasks WHERE status IN ('SUCCEEDED', 'FAILED', 'CANCELLED') AND updated_at < ?"
      )
      .run(now - backgroundTasksDays * DAY_MS).changes;

    return {
      sessions: sessionsDeleted,
      pixabaySearchCache: pixabayDeleted,
      aiUsage: aiUsageDeleted,
      apiCallLogs: apiLogsDeleted,
      backgroundTasks: tasksDeleted,
      totalDeleted:
        sessionsDeleted +
        pixabayDeleted +
        aiUsageDeleted +
        apiLogsDeleted +
        tasksDeleted,
      ranAt: now,
    };
  })();
}

export function scheduleRetentionCleanup(): () => void {
  function run() {
    try {
      runRetentionCleanup();
    } catch (err) {
      console.error("[RefBox] Scheduled retention cleanup failed:", err);
    } finally {
      timer = setTimeout(run, DAY_MS);
      timer.unref();
    }
  }

  let timer = setTimeout(run, 10_000);
  timer.unref();
  return () => clearTimeout(timer);
}
