import { and, eq, inArray, or, sql, type SQL } from "drizzle-orm";
import { getDb } from "@/db";
import { mediaAssets, prompts, users } from "@/db/schema";
import { getPublicSiteSettings } from "@/lib/settings";
import type {
  PermissionKey,
  PermissionPresetId,
  PublicSiteSettings,
  SafeUser,
  UserPermissions,
  UserRole,
  Visibility,
} from "@/types/api";

export const ADMIN_ALL_PERMISSIONS: UserPermissions = {
  browsePublic: true,
  browseAuthOnly: true,
  viewNsfw: true,
  createPrivate: true,
  publishAuthOnly: true,
  publishPublic: true,
  batchImport: true,
  aiSharedProvider: true,
  aiPersonalProvider: true,
  aiGenerate: true,
  aiAssist: true,
  patManage: true,
};

export const LEGACY_NULL_USER_PERMISSIONS: UserPermissions = {
  ...ADMIN_ALL_PERMISSIONS,
};

export const PERMISSION_PRESETS: Record<PermissionPresetId, UserPermissions> = {
  readonly: {
    browsePublic: true,
    browseAuthOnly: true,
    viewNsfw: false,
    createPrivate: false,
    publishAuthOnly: false,
    publishPublic: false,
    batchImport: false,
    aiSharedProvider: false,
    aiPersonalProvider: false,
    aiGenerate: false,
    aiAssist: false,
    patManage: false,
  },
  creator: {
    browsePublic: true,
    browseAuthOnly: true,
    viewNsfw: false,
    createPrivate: true,
    publishAuthOnly: true,
    publishPublic: false,
    batchImport: false,
    aiSharedProvider: true,
    aiPersonalProvider: true,
    aiGenerate: true,
    aiAssist: true,
    patManage: true,
  },
  contributor: {
    ...ADMIN_ALL_PERMISSIONS,
  },
};

export const PERMISSION_KEYS: readonly PermissionKey[] = [
  "browsePublic",
  "browseAuthOnly",
  "viewNsfw",
  "createPrivate",
  "publishAuthOnly",
  "publishPublic",
  "batchImport",
  "aiSharedProvider",
  "aiPersonalProvider",
  "aiGenerate",
  "aiAssist",
  "patManage",
] as const;

export function normalizePermissionsPatch(
  base: UserPermissions,
  patch: Partial<UserPermissions> | Record<string, unknown> | null | undefined
): UserPermissions {
  const next: UserPermissions = { ...base };
  if (!patch || typeof patch !== "object") {
    return next;
  }
  const source = patch as Record<string, unknown>;
  for (const key of PERMISSION_KEYS) {
    if (typeof source[key] === "boolean") {
      next[key] = source[key];
    }
  }
  return next;
}

export function resolveUserPermissions(
  role: UserRole,
  permissionsJson?: string | null
): UserPermissions {
  if (role === "ADMIN") {
    return { ...ADMIN_ALL_PERMISSIONS };
  }
  if (!permissionsJson) {
    return { ...LEGACY_NULL_USER_PERMISSIONS };
  }
  try {
    const parsed = JSON.parse(permissionsJson) as unknown;
    return normalizePermissionsPatch(PERMISSION_PRESETS.creator, parsed as Record<string, unknown>);
  } catch {
    return { ...LEGACY_NULL_USER_PERMISSIONS };
  }
}

export function hasPermission(
  user: SafeUser | null,
  key: PermissionKey
): boolean {
  if (!user) return false;
  if (user.role === "ADMIN") return true;
  return Boolean(user.permissions?.[key]);
}

export function canViewNsfw(
  user: SafeUser | null,
  settings?: PublicSiteSettings
): boolean {
  if (user?.role === "ADMIN") {
    return true;
  }
  if (user) {
    return Boolean(user.permissions?.viewNsfw);
  }
  const site = settings ?? getPublicSiteSettings();
  return Boolean(site.guestPermissions?.viewNsfw);
}

export function canPublishWithVisibility(
  user: SafeUser | null,
  visibility: Visibility
): boolean {
  if (!user) return false;
  if (user.role === "ADMIN") return true;
  if (!user.permissions?.createPrivate) return false;
  if (visibility === "PRIVATE") return true;
  if (visibility === "AUTH_ONLY") return Boolean(user.permissions?.publishAuthOnly);
  if (visibility === "PUBLIC") return Boolean(user.permissions?.publishPublic);
  return false;
}

export function canViewPrompt(
  user: SafeUser | null,
  prompt: { visibility: Visibility; authorId: string },
  settings?: PublicSiteSettings
): boolean {
  if (user?.role === "ADMIN") {
    return true;
  }
  if (user) {
    if (prompt.visibility === "PUBLIC") {
      return Boolean(user.permissions?.browsePublic) || prompt.authorId === user.id;
    }
    if (prompt.visibility === "AUTH_ONLY") {
      return Boolean(user.permissions?.browseAuthOnly) || prompt.authorId === user.id;
    }
    return prompt.authorId === user.id;
  }
  const site = settings ?? getPublicSiteSettings();
  const guestCanBrowse = site.allowGuestBrowse && (site.guestPermissions?.browsePublic ?? true);
  return guestCanBrowse && prompt.visibility === "PUBLIC";
}

export function canEditPrompt(
  user: SafeUser | null,
  prompt: { authorId: string }
): boolean {
  if (!user) return false;
  if (user.role === "ADMIN") return true;
  return prompt.authorId === user.id && Boolean(user.permissions?.createPrivate);
}

export function canViewMedia(
  user: SafeUser | null,
  asset: { visibility: Visibility; ownerId: string | null },
  settings?: PublicSiteSettings
): boolean {
  if (user?.role === "ADMIN") {
    return true;
  }
  if (user && asset.ownerId && asset.ownerId === user.id) {
    return true;
  }
  if (asset.visibility === "PRIVATE") {
    return false;
  }
  if (asset.visibility === "AUTH_ONLY") {
    return Boolean(user && user.permissions?.browseAuthOnly);
  }
  // PUBLIC
  if (user) {
    return Boolean(user.permissions?.browsePublic);
  }
  const site = settings ?? getPublicSiteSettings();
  return site.allowGuestBrowse && (site.guestPermissions?.browsePublic ?? true);
}

export function buildPromptVisibilityWhere(
  user: SafeUser | null,
  settings?: PublicSiteSettings
): SQL | undefined {
  if (user?.role === "ADMIN") {
    return undefined;
  }
  if (user) {
    const clauses: SQL[] = [
      and(eq(prompts.visibility, "PRIVATE"), eq(prompts.authorId, user.id))!,
    ];
    if (user.permissions?.browsePublic) {
      clauses.push(eq(prompts.visibility, "PUBLIC"));
    } else {
      clauses.push(and(eq(prompts.visibility, "PUBLIC"), eq(prompts.authorId, user.id))!);
    }
    if (user.permissions?.browseAuthOnly) {
      clauses.push(eq(prompts.visibility, "AUTH_ONLY"));
    } else {
      clauses.push(and(eq(prompts.visibility, "AUTH_ONLY"), eq(prompts.authorId, user.id))!);
    }
    return or(...clauses);
  }
  const site = settings ?? getPublicSiteSettings();
  const guestCanBrowse = site.allowGuestBrowse && (site.guestPermissions?.browsePublic ?? true);
  if (!guestCanBrowse) {
    return sql`1 = 0`;
  }
  return eq(prompts.visibility, "PUBLIC");
}

export const VISIBILITY_RANK: Record<Visibility, number> = {
  PRIVATE: 0,
  AUTH_ONLY: 1,
  PUBLIC: 2,
};

/**
 * Only cards by the media owner or an administrator can determine its visibility.
 */
export function syncMediaVisibility(
  mediaIds: string[],
  actor: SafeUser
): void {
  const uniqueIds = Array.from(new Set(mediaIds.filter(Boolean)));
  if (uniqueIds.length === 0) return;

  const db = getDb();
  const assets = db
    .select({ id: mediaAssets.id, ownerId: mediaAssets.ownerId })
    .from(mediaAssets)
    .where(and(
      inArray(mediaAssets.id, uniqueIds),
      actor.role === "ADMIN" ? undefined : eq(mediaAssets.ownerId, actor.id)
    ))
    .all();
  if (assets.length === 0) return;

  const targetIds = assets.map(({ id }) => id);
  const inPlaceholders = sql.join(
    targetIds.map((id) => sql`${id}`),
    sql`, `
  );

  const matchingPrompts = db
    .select({
      visibility: prompts.visibility,
      coverMediaId: prompts.coverMediaId,
      extraMediaIds: prompts.extraMediaIds,
      authorId: prompts.authorId,
      authorRole: users.role,
    })
    .from(prompts)
    .innerJoin(users, eq(prompts.authorId, users.id))
    .where(
      or(
        inArray(prompts.coverMediaId, targetIds),
        sql`(
          ${prompts.extraMediaIds} != '[]'
          AND json_valid(${prompts.extraMediaIds}) = 1
          AND EXISTS (
            SELECT 1 FROM json_each(${prompts.extraMediaIds})
            WHERE json_each.value IN (${inPlaceholders})
          )
        )`
      )
    )
    .all();

  const bestVisibility = new Map<string, Visibility>();
  const ownersById = new Map(assets.map(({ id, ownerId }) => [id, ownerId]));

  for (const p of matchingPrompts) {
    const referenced: string[] = [];
    if (p.coverMediaId && ownersById.has(p.coverMediaId)) {
      referenced.push(p.coverMediaId);
    }
    try {
      const extras = JSON.parse(p.extraMediaIds || "[]") as string[];
      for (const id of extras) {
        if (ownersById.has(id)) referenced.push(id);
      }
    } catch {
      // ignore malformed json
    }

    for (const id of referenced) {
      if (p.authorRole !== "ADMIN" && p.authorId !== ownersById.get(id)) continue;
      const current = bestVisibility.get(id);
      if (
        !current ||
        VISIBILITY_RANK[p.visibility] > VISIBILITY_RANK[current]
      ) {
        bestVisibility.set(id, p.visibility);
      }
    }
  }

  for (const { id } of assets) {
    const nextVis = bestVisibility.get(id) ?? "PRIVATE";
    db.update(mediaAssets)
      .set({ visibility: nextVis })
      .where(eq(mediaAssets.id, id))
      .run();
  }
}
