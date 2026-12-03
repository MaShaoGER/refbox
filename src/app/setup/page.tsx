"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, Sparkles } from "lucide-react";
import { toast } from "sonner";
import type { RegistrationMode, SetupInitResponse } from "@/types/api";
import { REGISTRATION_MODES } from "@/types/api";
import { cn } from "@/lib/utils";
import { api, errorMessage } from "@/hooks/api";
import { useAuth, FullScreenLoader } from "@/components/auth-provider";
import { BrandMark } from "@/components/brand";
import { SectionDotField } from "@/components/section-dot-field";
import { REGISTRATION_META } from "@/components/labels";
import { Button } from "@/components/ui/button";
import { Input, Field } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { motion } from "motion/react";
import { DURATION, EASE_INDUSTRIAL } from "@/lib/motion";

export default function SetupPage() {
  const router = useRouter();
  const { initialized, loading, refresh } = useAuth();

  const [siteName, setSiteName] = React.useState("RefBox");
  const [siteSubtitle, setSiteSubtitle] = React.useState("AI 参考库与视觉生成工作台");
  const [registrationMode, setRegistrationMode] = React.useState<RegistrationMode>("ADMIN_ONLY");
  const [seedDemoData, setSeedDemoData] = React.useState(true);

  const [username, setUsername] = React.useState("admin");
  const [displayName, setDisplayName] = React.useState("管理员");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [confirm, setConfirm] = React.useState("");
  const [setupToken, setSetupToken] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);

  if (loading || initialized === null) return <FullScreenLoader label="检查初始化状态…" />;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (username.trim().length < 3) {
      toast.error("管理员用户名至少 3 个字符");
      return;
    }
    if (password.length < 12) {
      toast.error("密码至少 12 位");
      return;
    }
    if (password !== confirm) {
      toast.error("两次输入的密码不一致");
      return;
    }

    setSubmitting(true);
    try {
      const res = await api<SetupInitResponse>("/api/setup/init", {
        method: "POST",
        json: {
          siteName: siteName.trim() || "RefBox",
          siteSubtitle: siteSubtitle.trim() || "AI 参考库与视觉生成工作台",
          registrationMode,
          seedDemoData,
          username: username.trim(),
          displayName: displayName.trim() || username.trim(),
          email: email.trim() || undefined,
          password,
          setupToken: setupToken.trim() || undefined,
        },
      });
      await refresh();
      toast.success(
        res.seededCount > 0
          ? `初始化完成，已导入 ${res.seededCount} 条 Posewear 示例参考`
          : "站点初始化完成"
      );
      router.replace("/");
    } catch (err) {
      toast.error(errorMessage(err, "初始化失败"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: DURATION.panel, ease: EASE_INDUSTRIAL }}
      className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center px-4 py-10 sm:py-14"
    >
      <div className="mb-8">
        <div className="section-dot-surface relative mb-3 flex w-fit items-center gap-2.5">
          <SectionDotField />
          <BrandMark className="size-3.5" />
          <span className="swiss-mono">First-Run Studio Setup</span>
        </div>
        <h1 className="text-3xl font-bold tracking-[-0.03em] text-fg sm:text-4xl">
          初始化站点
        </h1>
        <p className="mt-2 text-sm text-muted">
          设置站点信息与首位管理员，稍后可在后台修改。
        </p>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-5">
        <Card>
          <CardHeader>
            <CardTitle>站点配置</CardTitle>
            <CardDescription>名称、注册策略与示例数据</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="站点名称" required htmlFor="setup-site-name">
                <Input
                  id="setup-site-name"
                  value={siteName}
                  onChange={(e) => setSiteName(e.target.value)}
                  maxLength={64}
                  required
                />
              </Field>
              <Field label="站点副标题" htmlFor="setup-site-sub">
                <Input
                  id="setup-site-sub"
                  value={siteSubtitle}
                  onChange={(e) => setSiteSubtitle(e.target.value)}
                  maxLength={120}
                />
              </Field>
            </div>

            <Field label="注册模式">
              <div className="grid grid-cols-1 gap-0 border border-line sm:grid-cols-3">
                {REGISTRATION_MODES.map((m, idx) => {
                  const active = registrationMode === m;
                  const meta = REGISTRATION_META[m];
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setRegistrationMode(m)}
                      className={cn(
                        "flex flex-col gap-1 border-b border-line p-3.5 text-left transition-colors last:border-b-0 sm:border-b-0 sm:border-r sm:last:border-r-0",
                        active
                          ? "bg-g2 shadow-[inset_0_0_0_1px_var(--accent)]"
                          : idx === 0 ? "bg-g1 hover:bg-g2" : idx === 1 ? "bg-g2 hover:bg-g3" : "bg-g3 hover:bg-g4"
                      )}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[13px] font-semibold text-fg">{meta.label}</span>
                        {active && (
                          <span className="inline-flex size-4 items-center justify-center bg-accent text-black">
                            <Check className="size-3" />
                          </span>
                        )}
                      </div>
                      <span className="text-[11.5px] leading-relaxed text-muted">{meta.desc}</span>
                    </button>
                  );
                })}
              </div>
            </Field>

            <div className="flex items-center justify-between gap-4 border border-line bg-g0 px-4 py-3.5">
              <div className="flex items-start gap-3">
                <Sparkles className="mt-0.5 size-4 shrink-0 text-accent" />
                <div>
                  <div className="text-sm font-medium text-fg">导入示例参考库</div>
                  <p className="text-xs text-muted">
                    内置 12 张参考图与双语提示词
                  </p>
                </div>
              </div>
              <Switch checked={seedDemoData} onCheckedChange={setSeedDemoData} />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>管理员账号</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="用户名" required htmlFor="setup-username" hint="支持字母、数字、_、-">
                <Input
                  id="setup-username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  autoComplete="username"
                  required
                />
              </Field>
              <Field label="显示名称" htmlFor="setup-display">
                <Input
                  id="setup-display"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="管理员"
                />
              </Field>
            </div>

            <Field label="初始化令牌" htmlFor="setup-token" hint="生产部署时填写服务端配置的令牌">
              <Input
                id="setup-token"
                type="password"
                autoComplete="off"
                maxLength={256}
                value={setupToken}
                onChange={(e) => setSetupToken(e.target.value)}
              />
            </Field>

            <Field label="邮箱（可选）" htmlFor="setup-email">
              <Input
                id="setup-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@example.com"
                autoComplete="email"
              />
            </Field>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="密码" required htmlFor="setup-pass" hint="至少 12 位">
                <Input
                  id="setup-pass"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="new-password"
                  required
                />
              </Field>
              <Field label="确认密码" required htmlFor="setup-confirm">
                <Input
                  id="setup-confirm"
                  type="password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  autoComplete="new-password"
                  required
                />
              </Field>
            </div>
          </CardContent>
        </Card>

        <Button type="submit" variant="primary" size="lg" loading={submitting} className="w-full">
          完成初始化并进入 {siteName.trim() || "RefBox"}
        </Button>
      </form>
    </motion.div>
  );
}
