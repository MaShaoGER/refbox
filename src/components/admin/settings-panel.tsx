"use client";

import * as React from "react";
import { Check, Database, Download, Globe2, KeyRound, ShieldCheck, Ticket, Trash2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import type {
  AdminUpdateSettingsRequest,
  PublicSiteSettings,
  RegistrationMode,
  Visibility,
} from "@/types/api";
import { REGISTRATION_MODES, VISIBILITIES } from "@/types/api";
import { api, errorMessage } from "@/hooks/api";
import { useAuth } from "@/components/auth-provider";
import { REGISTRATION_META, VISIBILITY_META } from "@/components/labels";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PanelError, PanelHeader } from "./shared";
import { cn } from "@/lib/utils";

const MODE_ICONS: Record<RegistrationMode, React.ReactNode> = {
  OPEN: <UserPlus />,
  INVITE_ONLY: <Ticket />,
  ADMIN_ONLY: <KeyRound />,
};

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
 <Card className="p-5 sm:p-6">
 <div className="mb-5">
 <h3 className="text-sm font-semibold text-fg">{title}</h3>
 {description && <p className="mt-1 text-xs text-muted">{description}</p>}
      </div>
      {children}
    </Card>
  );
}

function parseQuotaDraft(raw: string, max: number): number | null {
  const trimmed = raw.trim();
  if (!trimmed || !/^-?\d+$/.test(trimmed)) return null;
  const n = Number.parseInt(trimmed, 10);
  if (n === 0) return -1;
  if (n === -1 || (n >= 1 && n <= max)) return n;
  return null;
}

export function SettingsPanel({ onSaveResult }: { onSaveResult?: (result: "success" | "error") => void }) {
  const { refresh } = useAuth();
  const [initial, setInitial] = React.useState<PublicSiteSettings | null>(null);
  const [form, setForm] = React.useState<PublicSiteSettings | null>(null);
  const [siteQuotaDraft, setSiteQuotaDraft] = React.useState("");
  const [userQuotaDraft, setUserQuotaDraft] = React.useState("");
  const [initialOriginsRaw, setInitialOriginsRaw] = React.useState("");
  const [originsRaw, setOriginsRaw] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [cleaning, setCleaning] = React.useState(false);

  const load = React.useCallback(async () => {
    setError(null);
    try {
      const res = await api<{ site: PublicSiteSettings; aiAllowedOrigins?: string[] }>("/api/admin/settings");
      setInitial(res.site);
      setForm(res.site);
      setSiteQuotaDraft(String(res.site.siteDailyAiQuota));
      setUserQuotaDraft(String(res.site.defaultUserDailyAiQuota));
      const joined = (res.aiAllowedOrigins ?? []).join("\n");
      setInitialOriginsRaw(joined);
      setOriginsRaw(joined);
    } catch (err) {
      setError(errorMessage(err, "加载站点设置失败"));
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  const dirty =
    !!form &&
    !!initial &&
    (JSON.stringify(form) !== JSON.stringify(initial) ||
      siteQuotaDraft.trim() !== String(initial.siteDailyAiQuota) ||
      userQuotaDraft.trim() !== String(initial.defaultUserDailyAiQuota) ||
      originsRaw.trim() !== initialOriginsRaw.trim());

  const update = <K extends keyof PublicSiteSettings>(key: K, value: PublicSiteSettings[K]) =>
    setForm((f) => (f ? { ...f, [key]: value } : f));

  const runCleanup = async () => {
    setCleaning(true);
    try {
      const res = await api<{
        result: {
          sessions: number;
          pixabaySearchCache: number;
          aiUsage: number;
          apiCallLogs: number;
          backgroundTasks: number;
          totalDeleted: number;
        };
      }>("/api/admin/maintenance/cleanup", { method: "POST" });
      const r = res.result;
      toast.success(
        `已清理 ${r.totalDeleted} 条记录（过期会话 ${r.sessions} · 图库缓存 ${r.pixabaySearchCache} · 用量 ${r.aiUsage} · API日志 ${r.apiCallLogs} · 任务 ${r.backgroundTasks}）`
      );
    } catch (err) {
      toast.error(errorMessage(err, "执行清理失败"));
    } finally {
      setCleaning(false);
    }
  };

  const save = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!form) return;
    if (!form.siteName.trim()) {
      toast.error("站点名称不能为空");
      return;
    }
    const parsedSiteQuota = parseQuotaDraft(siteQuotaDraft, 1000000);
    const parsedUserQuota = parseQuotaDraft(userQuotaDraft, 100000);
    if (parsedSiteQuota === null || parsedUserQuota === null) {
      toast.error("请输入有效的配额数值（-1 表示不限，或输入合法正整数）");
      return;
    }
    setSaving(true);
    try {
      const parsedOrigins = originsRaw
        .split(/[\n,，]/)
        .map((s) => s.trim())
        .filter(Boolean);
      const body: AdminUpdateSettingsRequest = {
        siteName: form.siteName.trim(),
        siteSubtitle: form.siteSubtitle.trim(),
        registrationMode: form.registrationMode,
        allowGuestBrowse: form.allowGuestBrowse,
        defaultVisibility: form.defaultVisibility,
        defaultUserDailyAiQuota: parsedUserQuota,
        siteDailyAiQuota: parsedSiteQuota,
        aiAllowedOrigins: parsedOrigins,
      };
      const res = await api<{ site: PublicSiteSettings; aiAllowedOrigins?: string[] }>("/api/admin/settings", {
        method: "PATCH",
        json: body,
      });
      setInitial(res.site);
      setForm(res.site);
      setSiteQuotaDraft(String(res.site.siteDailyAiQuota));
      setUserQuotaDraft(String(res.site.defaultUserDailyAiQuota));
      const joined = (res.aiAllowedOrigins ?? []).join("\n");
      setInitialOriginsRaw(joined);
      setOriginsRaw(joined);
      await refresh();
      toast.success("站点设置已保存");
      onSaveResult?.("success");
    } catch (err) {
      toast.error(errorMessage(err, "保存失败"));
      onSaveResult?.("error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PanelHeader
        title="站点设置"
        description="品牌信息、注册策略与访客访问边界。"
        actions={
          form && (
            <>
              {dirty && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    if (!initial) return;
                    setForm(initial);
                    setSiteQuotaDraft(String(initial.siteDailyAiQuota));
                    setUserQuotaDraft(String(initial.defaultUserDailyAiQuota));
                    setOriginsRaw(initialOriginsRaw);
                  }}
                  disabled={saving}
                >
                  撤销更改
                </Button>
              )}
 <Button variant="primary" size="sm" onClick={() => save()} loading={saving} disabled={!dirty}>
                <Check />
                保存设置
              </Button>
            </>
          )
        }
      />

      {error ? (
        <PanelError message={error} onRetry={load} />
      ) : !form ? (
 <div className="flex flex-col gap-4">
 <Skeleton className="h-44 rounded-none" />
 <Skeleton className="h-56 rounded-none" />
 <Skeleton className="h-40 rounded-none" />
        </div>
      ) : (
 <form onSubmit={save} className="flex flex-col gap-5">
 <Section title="品牌信息">
 <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
 <Field label="站点名称" htmlFor="siteName" required>
                <Input
 id="siteName"
                  value={form.siteName}
                  maxLength={64}
 onChange={(e) => update("siteName", e.target.value)}
 placeholder="RefBox"
                />
              </Field>
 <Field label="副标题" htmlFor="siteSubtitle">
                <Input
 id="siteSubtitle"
                  value={form.siteSubtitle}
                  maxLength={120}
 onChange={(e) => update("siteSubtitle", e.target.value)}
 placeholder="AI 参考库与视觉生成工作台"
                />
              </Field>
            </div>
          </Section>

 <Section title="注册策略">
 <div role="radiogroup" className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {REGISTRATION_MODES.map((mode) => {
                const active = form.registrationMode === mode;
                const meta = REGISTRATION_META[mode];
                return (
                  <button
                    key={mode}
 type="button"
 role="radio"
                    aria-checked={active}
 onClick={() => update("registrationMode", mode)}
                    className={cn(
 "group relative flex flex-col items-start gap-3 rounded-none border p-4 text-left transition-[color,background-color,border-color] duration-150 ease-[var(--ease-press)] outline-none focus-visible:outline-1 focus-visible:outline-accent",
                      active
 ? "border-accent bg-g2"
 : "border-line bg-g0 hover:border-line hover:bg-g0"
                    )}
                  >
 <div className="flex w-full items-center justify-between">
                      <span
                        className={cn(
 "flex size-8 items-center justify-center rounded-none border [&_svg]:size-4",
                          active
 ? "border-accent bg-accent font-semibold text-black"
 : "border-line bg-g0 text-muted"
                        )}
                      >
                        {MODE_ICONS[mode]}
                      </span>
                      <span
                        className={cn(
 "flex size-4 items-center justify-center rounded-none border",
 active ? "border-accent bg-accent" : "border-line"
                        )}
                      >
 {active && <span className="size-1.5 rounded-none bg-g0" />}
                      </span>
                    </div>
                    <div>
 <div className="text-sm font-medium text-fg">{meta.label}</div>
 <div className="mt-1 text-xs leading-relaxed text-muted">{meta.desc}</div>
                    </div>
 <code className="font-mono text-[10px] text-subtle">{mode}</code>
                  </button>
                );
              })}
            </div>
          </Section>

 <Section title="访问与可见性">
 <div className="flex flex-col divide-y divide-white/[0.06]">
 <div className="flex items-start justify-between gap-6 pb-5">
 <div className="flex gap-3">
 <Globe2 className="mt-0.5 size-4 shrink-0 text-muted" />
                  <div>
 <label htmlFor="allowGuestBrowse" className="text-sm font-medium text-fg">
                      允许访客浏览公开参考
                    </label>
 <p className="mt-1 text-xs leading-relaxed text-muted">
                      关闭后画廊需登录访问。
                    </p>
                  </div>
                </div>
                <Switch
 id="allowGuestBrowse"
                  checked={form.allowGuestBrowse}
 onCheckedChange={(v) => update("allowGuestBrowse", v)}
                />
              </div>
 <div className="flex flex-col gap-4 pt-5 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
 <div className="flex gap-3">
 <ShieldCheck className="mt-0.5 size-4 shrink-0 text-muted" />
                  <div>
 <div className="text-sm font-medium text-fg">默认可见性</div>
 <p className="mt-1 text-xs leading-relaxed text-muted">
                      新建参考预选范围，作者可单独修改。
                    </p>
                  </div>
                </div>
 <div className="w-full sm:w-56">
                  <Select
                    value={form.defaultVisibility}
 onValueChange={(v) => update("defaultVisibility", v as Visibility)}
                  >
 <SelectTrigger aria-label="默认可见性">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {VISIBILITIES.map((v) => (
                        <SelectItem key={v} value={v}>
                          {VISIBILITY_META[v].label} · {VISIBILITY_META[v].desc}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>
          </Section>

          <Section
            title="AI 共享配额"
            description="限制共享渠道每日调用次数，个人渠道不受限。"
          >
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Field
                label="站点共享每日总配额"
                htmlFor="siteDailyAiQuota"
                hint="-1 为不限"
              >
                <Input
                  id="siteDailyAiQuota"
                  type="text"
                  inputMode="numeric"
                  value={siteQuotaDraft}
                  onChange={(e) => {
                    const next = e.target.value;
                    if (!/^-?\d*$/.test(next)) return;
                    setSiteQuotaDraft(next);
                    const parsed = parseQuotaDraft(next, 1000000);
                    if (parsed !== null && next.trim() !== "0") {
                      update("siteDailyAiQuota", parsed);
                    }
                  }}
                  onBlur={() => {
                    const parsed = parseQuotaDraft(siteQuotaDraft, 1000000);
                    if (parsed !== null) {
                      update("siteDailyAiQuota", parsed);
                      setSiteQuotaDraft(String(parsed));
                    } else {
                      setSiteQuotaDraft(String(form.siteDailyAiQuota));
                    }
                  }}
                />
              </Field>
              <Field
                label="用户默认每日配额"
                htmlFor="defaultUserDailyAiQuota"
                hint="用户配额设为 0 时跟随此值；设为 -1 表示不限"
              >
                <Input
                  id="defaultUserDailyAiQuota"
                  type="text"
                  inputMode="numeric"
                  value={userQuotaDraft}
                  onChange={(e) => {
                    const next = e.target.value;
                    if (!/^-?\d*$/.test(next)) return;
                    setUserQuotaDraft(next);
                    const parsed = parseQuotaDraft(next, 100000);
                    if (parsed !== null && next.trim() !== "0") {
                      update("defaultUserDailyAiQuota", parsed);
                    }
                  }}
                  onBlur={() => {
                    const parsed = parseQuotaDraft(userQuotaDraft, 100000);
                    if (parsed !== null) {
                      update("defaultUserDailyAiQuota", parsed);
                      setUserQuotaDraft(String(parsed));
                    } else {
                      setUserQuotaDraft(String(form.defaultUserDailyAiQuota));
                    }
                  }}
                />
              </Field>
            </div>
          </Section>

          <Section
            title="AI 出站域名白名单（可选严格模式）"
            description="默认放行所有公网 HTTPS 域名（自动拦截内网 IP 防 SSRF）；仅当下方填写了域名时，才限制为仅放行列表内域名。"
          >
            <Field
              label="允许的 AI 渠道 Origin（每行或逗号分隔，留空不限制）"
              htmlFor="aiAllowedOrigins"
              hint="例如：https://api.openai.com"
            >
              <Textarea
                id="aiAllowedOrigins"
                rows={3}
                value={originsRaw}
                onChange={(e) => setOriginsRaw(e.target.value)}
                placeholder="留空则允许任意公网 HTTPS 中转站（NewAPI / OneAPI 等）"
                className="font-mono text-xs"
              />
            </Field>
          </Section>

          <Section
            title="数据备份与存储维护"
            description="在线导出 SQLite 一致性快照与提示词库 JSON；清理过期会话、缓存与 30/90 天历史日志。"
          >
            <div className="flex flex-wrap items-center gap-3">
              <Button type="button" variant="secondary" size="sm" asChild>
                <a href="/api/admin/backup/sqlite" download>
                  <Database />
                  下载 SQLite 快照
                </a>
              </Button>
              <Button type="button" variant="secondary" size="sm" asChild>
                <a href="/api/admin/backup/prompts" download>
                  <Download />
                  导出提示词库 JSON
                </a>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                loading={cleaning}
                onClick={() => void runCleanup()}
              >
                <Trash2 />
                清理过期会话与日志
              </Button>
            </div>
          </Section>
        </form>
      )}
    </div>
  );
}
