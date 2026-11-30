"use client";

import { api, ApiError } from "@/hooks/api";
import { QUICK_TAGS_BY_CATEGORY } from "@/components/gallery/quick-tags";
import type { QuickTagConfigMap, QuickTagsConfigResponse } from "@/types/api";

export const QUICK_TAGS_CONFIG_EVENT = "refbox:quick-tags-updated";
const QUICK_TAGS_STORAGE_KEY = "refbox.quickTagsConfig.v2";

function cloneConfig(map: QuickTagConfigMap): QuickTagConfigMap {
  const out: QuickTagConfigMap = {};
  for (const [k, v] of Object.entries(map)) {
    if (Array.isArray(v)) {
      out[k] = Array.from(
        new Set(v.filter((x): x is string => typeof x === "string" && x.trim().length > 0))
      );
    }
  }
  return out;
}

export function getDefaultQuickTagsConfig(): QuickTagConfigMap {
  return cloneConfig(QUICK_TAGS_BY_CATEGORY);
}

function readLocalQuickTagsConfig(): QuickTagConfigMap {
  const defaults = getDefaultQuickTagsConfig();
  if (typeof window === "undefined") return defaults;
  try {
    const raw = window.localStorage.getItem(QUICK_TAGS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return defaults;
    return { ...defaults, ...cloneConfig(parsed as QuickTagConfigMap) };
  } catch {
    return defaults;
  }
}

function writeLocalQuickTagsConfig(scopes: QuickTagConfigMap): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(QUICK_TAGS_STORAGE_KEY, JSON.stringify(scopes));
  } catch {
    /* ignore localStorage quota/private mode errors */
  }
}

function emitQuickTagsUpdated(scopes: QuickTagConfigMap): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<QuickTagConfigMap>(QUICK_TAGS_CONFIG_EVENT, { detail: scopes }));
}

/**
 * Fetch site-wide quick tags configuration per scope ("ALL" and category keys).
 * Falls back gracefully to localStorage + built-in defaults if backend route is not yet available.
 */
export async function fetchQuickTagsConfig(): Promise<QuickTagConfigMap> {
  const defaults = getDefaultQuickTagsConfig();
  try {
    const res = await api<QuickTagsConfigResponse>("/api/tags/quick-config");
    if (res && res.scopes && typeof res.scopes === "object") {
      const merged = { ...defaults, ...cloneConfig(res.scopes) };
      writeLocalQuickTagsConfig(merged);
      return merged;
    }
  } catch {
    /* backend endpoint not ready yet; fall back to localStorage/defaults */
  }
  return readLocalQuickTagsConfig();
}

/**
 * Save quick tags configuration via admin endpoint, falling back to localStorage
 * when the backend endpoint returns 404/405 or is unreachable.
 */
export async function saveQuickTagsConfig(
  scopes: QuickTagConfigMap
): Promise<{ scopes: QuickTagConfigMap; persistedToServer: boolean }> {
  const cleaned = cloneConfig(scopes);
  try {
    const res = await api<QuickTagsConfigResponse>("/api/admin/tags/quick-config", {
      method: "PUT",
      json: { scopes: cleaned },
    });
    const next = res?.scopes ? { ...getDefaultQuickTagsConfig(), ...cloneConfig(res.scopes) } : cleaned;
    writeLocalQuickTagsConfig(next);
    emitQuickTagsUpdated(next);
    return { scopes: next, persistedToServer: true };
  } catch (err) {
    const isFallbackError =
      err instanceof ApiError && (err.status === 404 || err.status === 405 || err.status === 0);
    if (!isFallbackError) {
      throw err;
    }
    writeLocalQuickTagsConfig(cleaned);
    emitQuickTagsUpdated(cleaned);
    return { scopes: cleaned, persistedToServer: false };
  }
}
