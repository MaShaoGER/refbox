const DEFAULT_WINDOW_MS = 15 * 60 * 1000;
const DEFAULT_IP_MAX_FAILURES = 20;
const DEFAULT_ID_MAX_FAILURES = 8;

interface RateLimitStore {
  byIp: Map<string, number[]>;
  byId: Map<string, number[]>;
  lastPrunedAt: number;
}

declare global {
  var __refboxLoginRateLimit: RateLimitStore | undefined;
}

function getStore(): RateLimitStore {
  if (!globalThis.__refboxLoginRateLimit) {
    globalThis.__refboxLoginRateLimit = {
      byIp: new Map(),
      byId: new Map(),
      lastPrunedAt: Date.now(),
    };
  }
  return globalThis.__refboxLoginRateLimit;
}

function pruneTimestamps(list: number[] | undefined, cutoff: number): number[] {
  if (!list || list.length === 0) return [];
  return list.filter((ts) => ts > cutoff);
}

function maybePruneStore(store: RateLimitStore, now: number, windowMs: number): void {
  if (now - store.lastPrunedAt < 60_000) return;
  const cutoff = now - windowMs;
  for (const [k, list] of store.byIp.entries()) {
    const active = pruneTimestamps(list, cutoff);
    if (active.length === 0) store.byIp.delete(k);
    else store.byIp.set(k, active);
  }
  for (const [k, list] of store.byId.entries()) {
    const active = pruneTimestamps(list, cutoff);
    if (active.length === 0) store.byId.delete(k);
    else store.byId.set(k, active);
  }
  store.lastPrunedAt = now;
}

export interface RateLimitCheckOptions {
  now?: number;
  windowMs?: number;
  ipMax?: number;
  idMax?: number;
}

export function checkLoginRateLimit(
  ip: string,
  identifier: string,
  options: RateLimitCheckOptions = {}
): { allowed: boolean; retryAfterSec: number } {
  const now = options.now ?? Date.now();
  const windowMs = options.windowMs ?? DEFAULT_WINDOW_MS;
  const ipMax = options.ipMax ?? DEFAULT_IP_MAX_FAILURES;
  const idMax = options.idMax ?? DEFAULT_ID_MAX_FAILURES;

  const store = getStore();
  maybePruneStore(store, now, windowMs);

  const cutoff = now - windowMs;
  const ipKey = ip.trim() || "unknown";
  const idKey = identifier.trim().toLowerCase();

  const ipRecent = pruneTimestamps(store.byIp.get(ipKey), cutoff);
  if (ipRecent.length === 0) store.byIp.delete(ipKey);
  else store.byIp.set(ipKey, ipRecent);

  const idRecent = idKey ? pruneTimestamps(store.byId.get(idKey), cutoff) : [];
  if (idKey) {
    if (idRecent.length === 0) store.byId.delete(idKey);
    else store.byId.set(idKey, idRecent);
  }

  let retryMs = 0;
  if (ipRecent.length >= ipMax && ipRecent[0] !== undefined) {
    retryMs = Math.max(retryMs, ipRecent[0] + windowMs - now);
  }
  if (idKey && idRecent.length >= idMax && idRecent[0] !== undefined) {
    retryMs = Math.max(retryMs, idRecent[0] + windowMs - now);
  }

  if (retryMs > 0) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil(retryMs / 1000)),
    };
  }

  return { allowed: true, retryAfterSec: 0 };
}

export function recordLoginFailure(
  ip: string,
  identifier: string,
  now = Date.now(),
  windowMs = DEFAULT_WINDOW_MS
): void {
  const store = getStore();
  const cutoff = now - windowMs;
  const ipKey = ip.trim() || "unknown";
  const idKey = identifier.trim().toLowerCase();

  const ipRecent = pruneTimestamps(store.byIp.get(ipKey), cutoff);
  ipRecent.push(now);
  store.byIp.set(ipKey, ipRecent);

  if (idKey) {
    const idRecent = pruneTimestamps(store.byId.get(idKey), cutoff);
    idRecent.push(now);
    store.byId.set(idKey, idRecent);
  }
}

export function clearLoginFailures(identifier: string): void {
  const idKey = identifier.trim().toLowerCase();
  if (!idKey) return;
  getStore().byId.delete(idKey);
}

export function resetAllLoginRateLimits(): void {
  globalThis.__refboxLoginRateLimit = undefined;
}
