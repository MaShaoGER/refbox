"use client";

import * as React from "react";
import { Check, Globe2, KeyRound, ShieldCheck, Ticket, UserPlus } from "lucide-react";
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
        <h3 className="text-sm font-semibold text-ivory">{title}</h3>
        {description && <p className="mt-1 text-xs text-muted">{description}</p>}
      </div>
      {children}
    </Card>
  );
}

export function SettingsPanel() {
  const { refresh } = useAuth();
  const [initial, setInitial] = React.useState<PublicSiteSettings | null>(null);
  const [form, setForm] = React.useState<PublicSiteSettings | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  const load = React.useCallback(async () => {
    setError(null);
    try {
      const res = await api<{ site: PublicSiteSettings }>("/api/admin/settings");
      setInitial(res.site);
      setForm(res.site);
    } catch (err) {
      setError(errorMessage(err, "加载站点设置失败"));
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  const dirty =
    !!form && !!initial && JSON.stringify(form) !== JSON.stringify(initial);

  const update = <K extends keyof PublicSiteSettings>(key: K, value: PublicSiteSettings[K]) =>
    setForm((f) => (f ? { ...f, [key]: value } : f));

  const save = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!form) return;
    if (!form.siteName.trim()) {
      toast.error("站点名称不能为空");
      return;
    }
    setSaving(true);
    try {
      const body: AdminUpdateSettingsRequest = {
        siteName: form.siteName.trim(),
        siteSubtitle: form.siteSubtitle.trim(),
        registrationMode: form.registrationMode,
        allowGuestBrowse: form.allowGuestBrowse,
        defaultVisibility: form.defaultVisibility,
      };
      const res = await api<{ site: PublicSiteSettings }>("/api/admin/settings", {
        method: "PATCH",
        json: body,
      });
      setInitial(res.site);
      setForm(res.site);
      await refresh();
      toast.success("站点设置已保存");
    } catch (err) {
      toast.error(errorMessage(err, "保存失败"));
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
                <Button variant="ghost" size="sm" onClick={() => setForm(initial)} disabled={saving}>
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
          <Skeleton className="h-44 rounded-2xl" />
          <Skeleton className="h-56 rounded-2xl" />
          <Skeleton className="h-40 rounded-2xl" />
        </div>
      ) : (
        <form onSubmit={save} className="flex flex-col gap-5">
          <Section title="品牌信息" description="显示在顶部导航、浏览器标题与登录页。">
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

          <Section title="注册策略" description="随时切换，立即对注册页生效。">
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
                      "group relative flex flex-col items-start gap-3 rounded-xl border p-4 text-left transition-all outline-none focus-visible:ring-2 focus-visible:ring-amber/40",
                      active
                        ? "border-amber/50 bg-amber/[0.06] shadow-[0_0_0_1px_rgba(229,169,82,0.25)_inset]"
                        : "border-white/[0.08] bg-white/[0.02] hover:border-white/[0.16] hover:bg-white/[0.04]"
                    )}
                  >
                    <div className="flex w-full items-center justify-between">
                      <span
                        className={cn(
                          "flex size-8 items-center justify-center rounded-lg border [&_svg]:size-4",
                          active
                            ? "border-amber/30 bg-amber/15 text-amber"
                            : "border-white/[0.08] bg-white/[0.04] text-muted"
                        )}
                      >
                        {MODE_ICONS[mode]}
                      </span>
                      <span
                        className={cn(
                          "flex size-4 items-center justify-center rounded-full border",
                          active ? "border-amber bg-amber" : "border-white/20"
                        )}
                      >
                        {active && <span className="size-1.5 rounded-full bg-canvas" />}
                      </span>
                    </div>
                    <div>
                      <div className="text-sm font-medium text-ivory">{meta.label}</div>
                      <div className="mt-1 text-xs leading-relaxed text-muted">{meta.desc}</div>
                    </div>
                    <code className="font-mono text-[10px] text-subtle">{mode}</code>
                  </button>
                );
              })}
            </div>
          </Section>

          <Section title="访问与可见性" description="控制访客边界与新建参考的默认可见范围。">
            <div className="flex flex-col divide-y divide-white/[0.06]">
              <div className="flex items-start justify-between gap-6 pb-5">
                <div className="flex gap-3">
                  <Globe2 className="mt-0.5 size-4 shrink-0 text-muted" />
                  <div>
                    <label htmlFor="allowGuestBrowse" className="text-sm font-medium text-ivory">
                      允许访客浏览公开参考
                    </label>
                    <p className="mt-1 text-xs leading-relaxed text-muted">
                      开启后，未登录访客可浏览、检索并复制「公开」参考；关闭后画廊需登录访问。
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
                    <div className="text-sm font-medium text-ivory">默认可见性</div>
                    <p className="mt-1 text-xs leading-relaxed text-muted">
                      新建参考时预选的可见范围，作者仍可逐条修改。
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
        </form>
      )}
    </div>
  );
}
