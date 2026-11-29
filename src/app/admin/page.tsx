"use client";

import * as React from "react";
import {
  Compass,
  HardDrive,
  LayoutDashboard,
  Sliders,
  Ticket,
  Users,
} from "lucide-react";
import { useAuth, FullScreenLoader } from "@/components/auth-provider";
import { ForbiddenGate, LoginRequiredGate, PageHeader } from "@/components/studio";
import { OverviewPanel } from "@/components/admin/overview-panel";
import { SettingsPanel } from "@/components/admin/settings-panel";
import { StoragePanel } from "@/components/admin/storage-panel";
import { UsersPanel } from "@/components/admin/users-panel";
import { InvitesPanel } from "@/components/admin/invites-panel";
import { RoadmapPanel } from "@/components/admin/roadmap-panel";
import { cn } from "@/lib/utils";

type AdminTab =
  | "overview"
  | "storage"
  | "settings"
  | "users"
  | "invites"
  | "roadmap";

const NAV_ITEMS: Array<{
  id: AdminTab;
  label: string;
  sub: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "overview", label: "概览", sub: "Overview", icon: LayoutDashboard },
  { id: "storage", label: "存储源", sub: "S3 / DAV", icon: HardDrive },
  { id: "settings", label: "站点设置", sub: "Settings", icon: Sliders },
  { id: "users", label: "用户管理", sub: "Users", icon: Users },
  { id: "invites", label: "邀请码", sub: "Invites", icon: Ticket },
  { id: "roadmap", label: "路线预览", sub: "Phase 3–4", icon: Compass },
];

export default function AdminPage() {
  const { user, site, loading, isAdmin } = useAuth();
  const [tab, setTab] = React.useState<AdminTab>("overview");

  if (loading) return <FullScreenLoader label="加载管理控制台…" />;
  if (!user) {
    return (
      <LoginRequiredGate
        title="请登录管理员账号"
        description="管理后台仅限管理员访问。"
        next="/admin"
      />
    );
  }
  if (!isAdmin) {
    return <ForbiddenGate description="当前账号为普通用户，无法访问站点管理后台。" />;
  }

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <PageHeader
        eyebrow="Admin Console"
        title="管理后台"
        description={`${site?.siteName ?? "RefBox"} 站点配置、成员权限与访问控制。`}
        className="mb-8"
      />

      {/* Mobile horizontal scroll tabs */}
      <nav
        aria-label="管理后台导航"
        className="no-scrollbar mb-6 flex gap-1.5 overflow-x-auto pb-1 lg:hidden"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={cn(
                "inline-flex shrink-0 items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-medium transition-all duration-150 active:scale-[0.98]",
                active
                  ? "border-amber/40 bg-amber/10 text-ivory"
                  : "border-white/[0.08] bg-white/[0.02] text-muted hover:text-ivory"
              )}
            >
              <Icon className={cn("size-3.5", active && "text-amber")} />
              {item.label}
            </button>
          );
        })}
      </nav>

      <div className="flex flex-col gap-8 lg:flex-row">
        {/* Desktop left sidebar */}
        <aside className="hidden w-56 shrink-0 lg:block">
          <nav
            aria-label="管理后台侧栏"
            className="sticky top-24 flex flex-col gap-1 rounded-2xl border border-white/[0.08] bg-surface p-2"
          >
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={cn(
                    "flex items-center justify-between rounded-xl px-3 py-2.5 text-left transition-all duration-150 active:scale-[0.98]",
                    active
                      ? "bg-white/[0.08] text-ivory shadow-[0_1px_0_rgba(255,255,255,0.06)_inset]"
                      : "text-muted hover:bg-white/[0.04] hover:text-ivory"
                  )}
                >
                  <span className="flex items-center gap-2.5 text-[13.5px] font-medium">
                    <Icon className={cn("size-4", active ? "text-amber" : "text-muted")} />
                    {item.label}
                  </span>
                  <span className="text-[10.5px] text-subtle">{item.sub}</span>
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Active panel */}
        <section key={tab} className="min-w-0 flex-1 animate-slide-up">
          {tab === "overview" && <OverviewPanel />}
          {tab === "storage" && <StoragePanel />}
          {tab === "settings" && <SettingsPanel />}
          {tab === "users" && <UsersPanel />}
          {tab === "invites" && <InvitesPanel />}
          {tab === "roadmap" && <RoadmapPanel />}
        </section>
      </div>
    </div>
  );
}
