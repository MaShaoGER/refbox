"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { FullScreenLoader } from "@/components/full-screen-loader";
import {
  DEFAULT_DAILY_AI_QUOTA,
  type AuthMeResponse,
  type PublicSiteSettings,
  type SafeUser,
} from "@/types/api";
import { api } from "@/hooks/api";

export const DEFAULT_SITE: PublicSiteSettings = {
  siteName: "RefBox",
  siteSubtitle: "AI 参考库与视觉生成工作台",
  registrationMode: "ADMIN_ONLY",
  allowGuestBrowse: true,
  defaultVisibility: "PUBLIC",
  guestPermissions: {
    browsePublic: true,
    viewNsfw: false,
  },
  defaultUserDailyAiQuota: DEFAULT_DAILY_AI_QUOTA,
  siteDailyAiQuota: 100,
};

export interface AuthContextValue {
  user: SafeUser | null;
  site: PublicSiteSettings | null;
  /** null until the first /api/auth/me response arrives */
  initialized: boolean | null;
  loading: boolean;
  isAdmin: boolean;
  refresh: () => Promise<AuthMeResponse | null>;
  logout: () => Promise<void>;
  setUser: (user: SafeUser | null) => void;
}

const AuthContext = React.createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = React.useState<SafeUser | null>(null);
  const [site, setSite] = React.useState<PublicSiteSettings | null>(null);
  const [initialized, setInitialized] = React.useState<boolean | null>(null);
  const [loading, setLoading] = React.useState(true);

  const refresh = React.useCallback(async () => {
    try {
      const data = await api<AuthMeResponse>("/api/auth/me");
      setUser(data.user);
      setSite(data.site);
      setInitialized(data.initialized);
      return data;
    } catch {
      setUser(null);
      setSite((s) => s ?? DEFAULT_SITE);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void refresh();
  }, [refresh]);

  const logout = React.useCallback(async () => {
    try {
      await api("/api/auth/logout", { method: "POST" });
    } catch {
      /* ignore */
    }
    setUser(null);
    await refresh();
    router.push("/");
    router.refresh();
  }, [refresh, router]);

  // First-run redirects
  React.useEffect(() => {
    if (loading || initialized === null) return;
    const onSetup = pathname === "/setup" || pathname?.startsWith("/setup/");
    if (initialized === false && !onSetup) router.replace("/setup");
    else if (initialized === true && onSetup) router.replace("/");
  }, [loading, initialized, pathname, router]);

  // Keep document title in sync with site name
  React.useEffect(() => {
    if (!site) return;
    const base = `${site.siteName} · ${site.siteSubtitle}`;
    if (typeof document !== "undefined" && !document.title.includes(site.siteName)) {
      document.title = base;
    }
  }, [site]);

  const value = React.useMemo<AuthContextValue>(
    () => ({
      user,
      site,
      initialized,
      loading,
      isAdmin: user?.role === "ADMIN",
      refresh,
      logout,
      setUser,
    }),
    [user, site, initialized, loading, refresh, logout]
  );

  const onSetup = pathname === "/setup" || pathname?.startsWith("/setup/");
  const redirecting =
    !loading && ((initialized === false && !onSetup) || (initialized === true && onSetup));

  return (
    <AuthContext.Provider value={value}>
      <AnimatePresence mode="wait">
        {redirecting ? (
          <FullScreenLoader key="loader" label="正在跳转…" />
        ) : (
          <motion.div
            key="content"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.14 }}
            className="flex flex-1 flex-col"
          >
            {children}
          </motion.div>
        )}
      </AnimatePresence>
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = React.useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within <AuthProvider>");
  return ctx;
}

export { FullScreenLoader };
