"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import {
  Compass,
  Download,
  FolderSearch,
  HardDrive,
  LayoutDashboard,
  ListTree,
  ScrollText,
  Shield,
  Sliders,
  Sparkles,
  Tags,
  Ticket,
  Users,
} from "lucide-react";
import { useAuth, FullScreenLoader } from "@/components/auth-provider";
import { ForbiddenGate, LoginRequiredGate, SectionHero } from "@/components/studio";
import { useSectionDotFeedback } from "@/components/section-dot-field";
import { OverviewPanel } from "@/components/admin/overview-panel";
import { CategoriesPanel } from "@/components/admin/categories-panel";
import { TagsPanel } from "@/components/admin/tags-panel";
import { SettingsPanel } from "@/components/admin/settings-panel";
import { StoragePanel } from "@/components/admin/storage-panel";
import { ExternalArtworksPanel } from "@/components/admin/external-artworks-panel";
import { AiProvidersPanel } from "@/components/admin/ai-providers-panel";
import { UsersPanel } from "@/components/admin/users-panel";
import { PermissionsPanel } from "@/components/admin/permissions-panel";
import { InvitesPanel } from "@/components/admin/invites-panel";
import { RuntimeLogsPanel } from "@/components/admin/runtime-logs-panel";
import { SystemUpdatePanel } from "@/components/admin/system-update-panel";
import { RoadmapPanel } from "@/components/admin/roadmap-panel";
import { cn } from "@/lib/utils";
import { ResizeHandle, usePersistedSize } from "@/components/ui/resizable-panel";
import { motion } from "motion/react";
import { DURATION, EASE_INDUSTRIAL, SPRING_TACTILE } from "@/lib/motion";

type AdminTab =
  | "overview"
  | "ai"
  | "storage"
  | "external-artworks"
  | "categories"
  | "tags"
  | "settings"
  | "users"
  | "permissions"
  | "invites"
  | "logs"
  | "system-update"
  | "roadmap";

const NAV_ITEMS: Array<{
  id: AdminTab;
  label: string;
  sub: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "overview", label: "概览", sub: "Overview", icon: LayoutDashboard },
  { id: "ai", label: "AI 渠道", sub: "Gemini / OAI", icon: Sparkles },
  { id: "storage", label: "存储源", sub: "S3 / DAV", icon: HardDrive },
  { id: "external-artworks", label: "外部素材采集", sub: "图库", icon: FolderSearch },
  { id: "categories", label: "分类管理", sub: "Categories", icon: ListTree },
  { id: "tags", label: "标签管理", sub: "Quick Tags", icon: Tags },
  { id: "settings", label: "站点设置", sub: "Settings", icon: Sliders },
  { id: "users", label: "用户管理", sub: "Users", icon: Users },
  { id: "permissions", label: "权限管理", sub: "RBAC / PAT", icon: Shield },
  { id: "invites", label: "邀请码", sub: "Invites", icon: Ticket },
  { id: "logs", label: "运行日志", sub: "Logs", icon: ScrollText },
  { id: "system-update", label: "系统更新", sub: "Updates", icon: Download },
  { id: "roadmap", label: "路线预览", sub: "Roadmap", icon: Compass },
];

const VALID_TABS = new Set<AdminTab>(NAV_ITEMS.map((i) => i.id));

function AdminConsoleInner() {
  const { user, site, loading, isAdmin } = useAuth();
  const searchParams = useSearchParams();
  const initialTabParam = searchParams.get("tab") as AdminTab | null;
  const [tab, setTab] = React.useState<AdminTab>(() =>
    initialTabParam && VALID_TABS.has(initialTabParam)
      ? initialTabParam
      : "overview"
  );
  const sidebarWidth = usePersistedSize("refbox.adminSidebarW", 240, 190, 360);
  const [dotFeedback, signalDots] = useSectionDotFeedback();

  React.useEffect(() => {
    if (initialTabParam && VALID_TABS.has(initialTabParam)) {
      setTab(initialTabParam);
    }
  }, [initialTabParam]);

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
    return <ForbiddenGate description="当前账号无管理后台权限。" />;
  }

  const STEP_BG = ["bg-g1", "bg-g2", "bg-g3", "bg-g4", "bg-g5"] as const;

  return (
    <div className="flex w-full flex-1 flex-col bg-g0">
      <SectionHero
        number="05"
        dotFeedback={dotFeedback}
        eyebrow="Admin Console"
        eyebrowZh="管理后台"
        title="系统配置与权限管理。"
      />

      {/* Mobile horizontal scroll tabs */}
      <nav
        aria-label="管理后台导航"
        className="no-scrollbar flex overflow-x-auto border-b border-line bg-g0 lg:hidden"
      >
        {NAV_ITEMS.map((item, idx) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={cn(
                "inline-flex h-11 shrink-0 items-center gap-2 border-r border-line px-4 text-xs font-medium transition-colors",
                active
                  ? "bg-accent font-semibold text-black"
                  : cn(STEP_BG[idx % 5], "text-muted hover:text-fg")
              )}
            >
              <Icon className="size-3.5" />
              {item.label}
            </button>
          );
        })}
      </nav>

      <div
        className="grid flex-1 grid-cols-1 lg:grid-cols-[var(--admin-sidebar-w,240px)_1fr]"
        style={
          {
            "--admin-sidebar-w": `${sidebarWidth.size}px`,
          } as React.CSSProperties
        }
      >
        {/* Desktop resizable left sidebar */}
        <aside className="relative hidden border-r border-line bg-g0 py-6 lg:block">
          <ResizeHandle
            axis="x"
            edge="right"
            decorated
            onDelta={sidebarWidth.adjustBy}
            onReset={sidebarWidth.reset}
            className="hidden lg:block"
          />
          <div className="swiss-mono px-6 pb-2.5">Console</div>
          <nav aria-label="管理后台侧栏" className="flex flex-col border-t border-line">
            {NAV_ITEMS.map((item, idx) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={cn(
                    "relative flex h-[42px] items-center justify-between border-b border-line px-6 text-left transition-colors",
                    active
                      ? "bg-g1 text-fg"
                      : cn(STEP_BG[idx % 5], "text-muted hover:text-fg")
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId="admin-nav-active"
                      transition={SPRING_TACTILE}
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 left-0 w-[3px] bg-accent"
                    />
                  )}
                  <span className="flex items-center gap-2.5 text-[13px] font-medium">
                    <Icon className={cn("size-4", active ? "text-accent" : "text-muted")} />
                    {item.label}
                  </span>
                  <span className="font-interface text-[11px] uppercase text-subtle">{item.sub}</span>
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Active panel */}
        <motion.section
          key={tab}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: DURATION.base, ease: EASE_INDUSTRIAL }}
          className="min-w-0 flex-1 p-6 sm:p-8"
        >
          {tab === "overview" && <OverviewPanel />}
          {tab === "ai" && <AiProvidersPanel onSaveResult={signalDots} />}
          {tab === "storage" && <StoragePanel />}
          {tab === "external-artworks" && <ExternalArtworksPanel />}
          {tab === "categories" && <CategoriesPanel />}
          {tab === "tags" && <TagsPanel />}
          {tab === "settings" && <SettingsPanel onSaveResult={signalDots} />}
          {tab === "users" && <UsersPanel />}
          {tab === "permissions" && <PermissionsPanel onSaveResult={signalDots} />}
          {tab === "invites" && <InvitesPanel />}
          {tab === "logs" && <RuntimeLogsPanel />}
          {tab === "system-update" && <SystemUpdatePanel />}
          {tab === "roadmap" && <RoadmapPanel />}
        </motion.section>
      </div>
    </div>
  );
}

export default function AdminPage() {
  return (
    <React.Suspense fallback={<FullScreenLoader label="加载管理控制台…" />}>
      <AdminConsoleInner />
    </React.Suspense>
  );
}
