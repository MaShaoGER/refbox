import { sql } from "drizzle-orm";
import { getDb } from "@/db";
import { siteSettings, users } from "@/db/schema";
import {
  DEFAULT_DAILY_AI_QUOTA,
  type GuestPermissions,
  type PublicSiteSettings,
  type RegistrationMode,
  type UserPermissions,
  type Visibility,
} from "@/types/api";
import { normalizePermissionsPatch, PERMISSION_PRESETS } from "@/lib/permissions";

function getEnvSiteDailyLimit(): number {
  const configured = Number(process.env.REFBOX_AI_DAILY_LIMIT);
  if (Number.isSafeInteger(configured) && configured > 0) {
    return configured;
  }
  return 100;
}

export const DEFAULT_GUEST_PERMISSIONS: GuestPermissions = {
  browsePublic: false,
  viewNsfw: false,
};

export const DEFAULT_SITE_SETTINGS: PublicSiteSettings = {
  siteName: "RefBox",
  siteSubtitle: "AI 参考库与视觉生成工作台",
  registrationMode: "ADMIN_ONLY",
  allowGuestBrowse: false,
  defaultVisibility: "PRIVATE",
  guestPermissions: { ...DEFAULT_GUEST_PERMISSIONS },
  defaultUserDailyAiQuota: DEFAULT_DAILY_AI_QUOTA,
  siteDailyAiQuota: 100,
};

const VALID_REG_MODES = new Set<RegistrationMode>([
  "OPEN",
  "INVITE_ONLY",
  "ADMIN_ONLY",
]);
const VALID_VISIBILITIES = new Set<Visibility>([
  "PUBLIC",
  "AUTH_ONLY",
  "PRIVATE",
]);

function readSettingsMap(): Map<string, string> {
  const db = getDb();
  const rows = db.select().from(siteSettings).all();
  const map = new Map<string, string>();
  for (const row of rows) {
    map.set(row.key, row.value);
  }
  return map;
}

function upsertSettingEntries(entries: Array<[string, string]>): void {
  if (entries.length === 0) return;
  const db = getDb();
  const now = Date.now();
  for (const [key, value] of entries) {
    db.insert(siteSettings)
      .values({ key, value, updatedAt: now })
      .onConflictDoUpdate({
        target: siteSettings.key,
        set: { value, updatedAt: now },
      })
      .run();
  }
}

function parseQuotaSetting(raw: string | undefined, fallback: number): number {
  if (raw === undefined) return fallback;
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed)) return fallback;
  if (parsed === -1 || parsed > 0) return parsed;
  return fallback;
}

function parseGuestPermissionsFromMap(map: Map<string, string>): GuestPermissions {
  const allowGuestRaw = map.get("allow_guest_browse");
  const fallbackBrowse =
    allowGuestRaw !== undefined
      ? allowGuestRaw === "true"
      : DEFAULT_SITE_SETTINGS.allowGuestBrowse;

  const rawJson = map.get("guest_permissions_json");
  if (!rawJson) {
    return {
      browsePublic: fallbackBrowse,
      viewNsfw: false,
    };
  }
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    const browsePublic =
      allowGuestRaw !== undefined
        ? allowGuestRaw === "true"
        : typeof parsed.browsePublic === "boolean"
          ? parsed.browsePublic
          : fallbackBrowse;
    const viewNsfw = typeof parsed.viewNsfw === "boolean" ? parsed.viewNsfw : false;
    return { browsePublic, viewNsfw };
  } catch {
    return { browsePublic: fallbackBrowse, viewNsfw: false };
  }
}

export function isInitialized(): boolean {
  const db = getDb();
  const row = db
    .select({ count: sql<number>`count(*)` })
    .from(users)
    .get();
  return (row?.count ?? 0) > 0;
}

export function getGuestPermissions(): GuestPermissions {
  return parseGuestPermissionsFromMap(readSettingsMap());
}

export function updateGuestPermissions(
  patch: Partial<GuestPermissions>
): GuestPermissions {
  const current = getGuestPermissions();
  const next: GuestPermissions = {
    browsePublic:
      typeof patch.browsePublic === "boolean"
        ? patch.browsePublic
        : current.browsePublic,
    viewNsfw:
      typeof patch.viewNsfw === "boolean"
        ? patch.viewNsfw
        : current.viewNsfw,
  };
  upsertSettingEntries([
    ["guest_permissions_json", JSON.stringify(next)],
    ["allow_guest_browse", next.browsePublic ? "true" : "false"],
  ]);
  return next;
}

export function getDefaultUserPermissions(): UserPermissions {
  const map = readSettingsMap();
  const rawJson = map.get("default_user_permissions_json");
  if (!rawJson) {
    return { ...PERMISSION_PRESETS.creator };
  }
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    return normalizePermissionsPatch(PERMISSION_PRESETS.creator, parsed);
  } catch {
    return { ...PERMISSION_PRESETS.creator };
  }
}

export function updateDefaultUserPermissions(
  patch: Partial<UserPermissions>
): UserPermissions {
  const current = getDefaultUserPermissions();
  const next = normalizePermissionsPatch(current, patch);
  upsertSettingEntries([
    ["default_user_permissions_json", JSON.stringify(next)],
  ]);
  return next;
}

export function getPublicSiteSettings(): PublicSiteSettings {
  const map = readSettingsMap();

  const regRaw = map.get("registration_mode") as RegistrationMode | undefined;
  const visRaw = map.get("default_visibility") as Visibility | undefined;
  const guestPermissions = parseGuestPermissionsFromMap(map);

  return {
    siteName: map.get("site_name")?.trim() || DEFAULT_SITE_SETTINGS.siteName,
    siteSubtitle:
      map.get("site_subtitle")?.trim() || DEFAULT_SITE_SETTINGS.siteSubtitle,
    registrationMode:
      regRaw && VALID_REG_MODES.has(regRaw)
        ? regRaw
        : DEFAULT_SITE_SETTINGS.registrationMode,
    allowGuestBrowse: guestPermissions.browsePublic,
    defaultVisibility:
      visRaw && VALID_VISIBILITIES.has(visRaw)
        ? visRaw
        : DEFAULT_SITE_SETTINGS.defaultVisibility,
    guestPermissions,
    defaultUserDailyAiQuota: parseQuotaSetting(
      map.get("default_user_daily_ai_quota"),
      DEFAULT_DAILY_AI_QUOTA
    ),
    siteDailyAiQuota: parseQuotaSetting(
      map.get("site_daily_ai_quota"),
      getEnvSiteDailyLimit()
    ),
  };
}

export function normalizeAllowedOriginsList(rawList: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of rawList) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    try {
      const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
      const u = new URL(candidate);
      if (u.protocol !== "https:") continue;
      if (!seen.has(u.origin)) {
        seen.add(u.origin);
        out.push(u.origin);
      }
    } catch {
      // ignore invalid origin entries
    }
  }
  return out;
}

export function getAiAllowedOrigins(): string[] {
  const raw = readSettingsMap().get("ai_allowed_origins_json");
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return normalizeAllowedOriginsList(
      parsed.filter((x): x is string => typeof x === "string")
    );
  } catch {
    return [];
  }
}

export function updateAiAllowedOrigins(origins: string[]): string[] {
  const normalized = normalizeAllowedOriginsList(origins);
  upsertSettingEntries([["ai_allowed_origins_json", JSON.stringify(normalized)]]);
  return normalized;
}

export function updateSiteSettings(
  patch: Partial<PublicSiteSettings>
): PublicSiteSettings {
  const entries: Array<[string, string]> = [];

  if (patch.siteName !== undefined) {
    entries.push(["site_name", patch.siteName.trim() || "RefBox"]);
  }
  if (patch.siteSubtitle !== undefined) {
    entries.push(["site_subtitle", patch.siteSubtitle.trim()]);
  }
  if (patch.registrationMode !== undefined) {
    entries.push(["registration_mode", patch.registrationMode]);
  }
  if (patch.allowGuestBrowse !== undefined || patch.guestPermissions !== undefined) {
    const currentGuest = getGuestPermissions();
    const nextGuest: GuestPermissions = {
      browsePublic:
        patch.guestPermissions?.browsePublic ??
        patch.allowGuestBrowse ??
        currentGuest.browsePublic,
      viewNsfw: patch.guestPermissions?.viewNsfw ?? currentGuest.viewNsfw,
    };
    entries.push(["allow_guest_browse", nextGuest.browsePublic ? "true" : "false"]);
    entries.push(["guest_permissions_json", JSON.stringify(nextGuest)]);
  }
  if (patch.defaultVisibility !== undefined) {
    entries.push(["default_visibility", patch.defaultVisibility]);
  }
  if (patch.defaultUserDailyAiQuota !== undefined) {
    const q = patch.defaultUserDailyAiQuota;
    if (Number.isSafeInteger(q) && (q === -1 || q > 0)) {
      entries.push(["default_user_daily_ai_quota", String(q)]);
    }
  }
  if (patch.siteDailyAiQuota !== undefined) {
    const q = patch.siteDailyAiQuota;
    if (Number.isSafeInteger(q) && (q === -1 || q > 0)) {
      entries.push(["site_daily_ai_quota", String(q)]);
    }
  }

  upsertSettingEntries(entries);
  return getPublicSiteSettings();
}
