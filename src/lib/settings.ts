import { sql } from "drizzle-orm";
import { getDb } from "@/db";
import { siteSettings, users } from "@/db/schema";
import type {
  PublicSiteSettings,
  RegistrationMode,
  Visibility,
} from "@/types/api";

export const DEFAULT_SITE_SETTINGS: PublicSiteSettings = {
  siteName: "RefBox",
  siteSubtitle: "AI 参考库与视觉生成工作台",
  registrationMode: "ADMIN_ONLY",
  allowGuestBrowse: false,
  defaultVisibility: "PRIVATE",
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

export function isInitialized(): boolean {
  const db = getDb();
  const row = db
    .select({ count: sql<number>`count(*)` })
    .from(users)
    .get();
  return (row?.count ?? 0) > 0;
}

export function getPublicSiteSettings(): PublicSiteSettings {
  const db = getDb();
  const rows = db.select().from(siteSettings).all();
  const map = new Map<string, string>();
  for (const row of rows) {
    map.set(row.key, row.value);
  }

  const regRaw = map.get("registration_mode") as RegistrationMode | undefined;
  const visRaw = map.get("default_visibility") as Visibility | undefined;
  const allowGuestRaw = map.get("allow_guest_browse");

  return {
    siteName: map.get("site_name")?.trim() || DEFAULT_SITE_SETTINGS.siteName,
    siteSubtitle:
      map.get("site_subtitle")?.trim() || DEFAULT_SITE_SETTINGS.siteSubtitle,
    registrationMode:
      regRaw && VALID_REG_MODES.has(regRaw)
        ? regRaw
        : DEFAULT_SITE_SETTINGS.registrationMode,
    allowGuestBrowse:
      allowGuestRaw !== undefined
        ? allowGuestRaw === "true"
        : DEFAULT_SITE_SETTINGS.allowGuestBrowse,
    defaultVisibility:
      visRaw && VALID_VISIBILITIES.has(visRaw)
        ? visRaw
        : DEFAULT_SITE_SETTINGS.defaultVisibility,
  };
}

export function updateSiteSettings(
  patch: Partial<PublicSiteSettings>
): PublicSiteSettings {
  const db = getDb();
  const now = Date.now();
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
  if (patch.allowGuestBrowse !== undefined) {
    entries.push(["allow_guest_browse", patch.allowGuestBrowse ? "true" : "false"]);
  }
  if (patch.defaultVisibility !== undefined) {
    entries.push(["default_visibility", patch.defaultVisibility]);
  }

  for (const [key, value] of entries) {
    db.insert(siteSettings)
      .values({ key, value, updatedAt: now })
      .onConflictDoUpdate({
        target: siteSettings.key,
        set: { value, updatedAt: now },
      })
      .run();
  }

  return getPublicSiteSettings();
}
