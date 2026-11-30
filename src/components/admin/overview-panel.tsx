"use client";

import * as React from "react";
import {
  Activity,
  Copy,
  Globe2,
  HardDrive,
  ImageIcon,
  Lock,
  RefreshCw,
  Ticket,
  Users,
  UserCheck,
  EyeOff,
} from "lucide-react";
import type { AdminOverviewResponse, AuditLogDTO } from "@/types/api";
import { useCategoryCatalog } from "@/components/category-catalog";
import { api, errorMessage } from "@/hooks/api";
import { formatBytes, formatDate, formatRelative } from "@/components/labels";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { PanelError, PanelHeader } from "./shared";
import { cn } from "@/lib/utils";

const ACTION_LABELS: Record<string, string> = {
  "setup.init": "完成站点初始化",
  "auth.login": "登录",
  "auth.logout": "退出登录",
  "auth.register": "注册账号",
  "auth.profile.update": "更新个人资料",
  "profile.update": "更新个人资料",
  "prompt.create": "新建参考",
  "prompt.update": "编辑参考",
  "prompt.delete": "删除参考",
  "media.upload": "上传媒体",
  "settings.update": "修改站点设置",
  "admin.settings.update": "修改站点设置",
  "user.create": "创建用户",
  "user.update": "更新用户",
  "user.delete": "删除用户",
  "admin.user.create": "创建用户",
  "admin.user.update": "更新用户",
  "admin.user.delete": "删除用户",
  "invite.create": "创建邀请码",
  "invite.update": "更新邀请码",
  "invite.delete": "删除邀请码",
  "admin.invite.create": "创建邀请码",
  "admin.invite.update": "更新邀请码",
  "admin.invite.delete": "删除邀请码",
  "admin.storage.create": "添加存储源",
  "admin.storage.update": "更新存储源",
  "admin.storage.delete": "删除存储源",
  "admin.storage.test": "测试存储连通性",
  "admin.storage.import": "批量导入远端素材",
  "admin.ai.create": "添加全局 AI 渠道",
  "admin.ai.update": "更新全局 AI 渠道",
  "admin.ai.delete": "删除全局 AI 渠道",
  "admin.ai.test": "测试 AI 渠道连通性",
  "ai.provider.create": "添加个人 AI 渠道",
  "ai.provider.update": "更新个人 AI 渠道",
  "ai.provider.delete": "删除个人 AI 渠道",
  "ai.generate": "工作台生图",
};

function actionLabel(action: string) {
  return ACTION_LABELS[action] ?? action;
}

function StatCard({
  icon,
  label,
  value,
  sub,
  accent,
}: {
  icon: React.ReactNode;
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  accent?: boolean;
}) {
  return (
    <Card className="relative overflow-hidden p-5">
      {accent && (
        <div className="pointer-events-none absolute -right-10 -top-10 size-32 rounded-full bg-amber/10 blur-2xl" />
      )}
      <div className="relative flex items-center justify-between">
        <span className="text-xs font-medium text-muted">{label}</span>
        <span
          className={cn(
            "flex size-8 items-center justify-center rounded-lg border border-white/[0.06] bg-white/[0.03] text-muted [&_svg]:size-4",
            accent && "text-amber"
          )}
        >
          {icon}
        </span>
      </div>
      <div className="relative mt-3 text-[28px] font-semibold leading-none tracking-tight text-ivory tabular-nums">
        {value}
      </div>
      {sub && <div className="relative mt-2.5 text-xs text-muted">{sub}</div>}
    </Card>
  );
}

function AuditRow({ log }: { log: AuditLogDTO }) {
  const who = log.actorDisplayName || log.actorUsername || "系统";
  return (
    <li className="flex items-start gap-3 px-5 py-3.5 transition-colors hover:bg-white/[0.02]">
      <div className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border border-white/[0.08] bg-white/[0.04] text-[11px] font-semibold text-ivory/80 uppercase">
        {who.slice(0, 1)}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-sm text-ivory/90">
          <span className="font-medium text-ivory">{who}</span>
          <span className="mx-1.5 text-muted">·</span>
          {actionLabel(log.action)}
        </p>
        <p className="mt-0.5 truncate font-mono text-[11px] text-subtle">
          {log.action}
          {log.targetType ? ` · ${log.targetType}` : ""}
          {log.targetId ? `:${log.targetId.slice(0, 10)}` : ""}
          {log.ipAddress ? ` · ${log.ipAddress}` : ""}
        </p>
      </div>
      <time
        className="shrink-0 text-xs text-muted"
        title={formatDate(log.createdAt, true)}
      >
        {formatRelative(log.createdAt)}
      </time>
    </li>
  );
}

export function OverviewPanel() {
  const { categories, meta: categoryMeta } = useCategoryCatalog();
  const [data, setData] = React.useState<AdminOverviewResponse | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await api<AdminOverviewResponse>("/api/admin/overview"));
    } catch (err) {
      setError(errorMessage(err, "加载概览失败"));
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  const s = data?.stats;
  const maxCat = data
    ? Math.max(1, ...categories.map(({ key }) => data.categoryBreakdown[key] ?? 0))
    : 1;

  return (
    <div>
      <PanelHeader
        title="概览"
        description="站点运行状态、内容分布与最近操作记录。"
        actions={
          <Button size="sm" variant="ghost" onClick={load} disabled={loading}>
            <RefreshCw className={cn(loading && "animate-spin")} />
            刷新
          </Button>
        }
      />

      {error ? (
        <PanelError message={error} onRetry={load} />
      ) : !data || !s ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-[124px] rounded-2xl" />
          ))}
          <Skeleton className="h-64 rounded-2xl sm:col-span-2 xl:col-span-4" />
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              icon={<Users />}
              label="用户总数"
              value={s.totalUsers}
              sub={
                <span className="inline-flex items-center gap-1">
                  <UserCheck className="size-3" /> {s.activeUsers} 个活跃账号
                </span>
              }
            />
            <StatCard
              accent
              icon={<ImageIcon />}
              label="参考卡片"
              value={s.totalPrompts}
              sub={
                <span className="flex flex-wrap gap-x-2.5 gap-y-1">
                  <span className="inline-flex items-center gap-1">
                    <Globe2 className="size-3" />
                    公开 {s.publicPrompts}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Lock className="size-3" />
                    仅登录 {s.authOnlyPrompts}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <EyeOff className="size-3" />
                    私有 {s.privatePrompts}
                  </span>
                </span>
              }
            />
            <StatCard
              icon={<HardDrive />}
              label="媒体资源"
              value={s.totalMedia}
              sub={`占用 ${formatBytes(s.totalMediaBytes)}`}
            />
            <StatCard
              icon={<Ticket />}
              label="有效邀请码"
              value={s.activeInvites}
              sub={
                <span className="inline-flex items-center gap-1">
                  <Copy className="size-3" /> 累计复制 {s.totalCopies} 次
                </span>
              }
            />
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-5">
            <Card className="p-5 xl:col-span-2">
              <div className="mb-4 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-ivory">分类分布</h3>
                <Badge variant="muted" size="sm">
                  {data.site.siteName}
                </Badge>
              </div>
              <ul className="flex flex-col gap-3.5">
                {categories.map(({ key: c }) => {
                  const n = data.categoryBreakdown[c] ?? 0;
                  const meta = categoryMeta(c);
                  return (
                    <li key={c}>
                      <div className="mb-1.5 flex items-center justify-between text-xs">
                        <span className="inline-flex items-center gap-2 text-ivory/85">
                          <span className={cn("size-1.5 rounded-full", meta.dot)} style={{ backgroundColor: meta.color }} />
                          {meta.zh}
                          <span className="text-subtle">{meta.en}</span>
                        </span>
                        <span className="tabular-nums text-muted">{n}</span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.05]">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-amber/70 to-ivory/80 transition-[width] duration-700"
                          style={{ width: `${(n / maxCat) * 100}%` }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            </Card>

            <Card className="overflow-hidden xl:col-span-3">
              <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-4">
                <h3 className="inline-flex items-center gap-2 text-sm font-semibold text-ivory">
                  <Activity className="size-4 text-amber" />
                  最近审计日志
                </h3>
                <span className="text-xs text-muted">{data.recentAudits.length} 条</span>
              </div>
              {data.recentAudits.length === 0 ? (
                <p className="px-5 py-12 text-center text-sm text-muted">暂无操作记录</p>
              ) : (
                <ul className="max-h-[420px] divide-y divide-white/[0.05] overflow-y-auto">
                  {data.recentAudits.map((log) => (
                    <AuditRow key={log.id} log={log} />
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
