"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Lock, Ticket } from "lucide-react";
import { toast } from "sonner";
import type { SafeUser } from "@/types/api";
import { api, errorMessage } from "@/hooks/api";
import { useAuth, FullScreenLoader } from "@/components/auth-provider";
import { BrandMark } from "@/components/brand";
import { SectionDotField } from "@/components/section-dot-field";
import { StudioGate } from "@/components/studio";
import { Button } from "@/components/ui/button";
import { Input, Field } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { motion } from "motion/react";
import { DURATION, EASE_INDUSTRIAL } from "@/lib/motion";

function RegisterForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, site, loading, refresh } = useAuth();

  const [username, setUsername] = React.useState("");
  const [displayName, setDisplayName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [inviteCode, setInviteCode] = React.useState(() => searchParams.get("code") ?? "");
  const [password, setPassword] = React.useState("");
  const [confirm, setConfirm] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);

  React.useEffect(() => {
    const code = searchParams.get("code");
    if (code) setInviteCode(code);
  }, [searchParams]);

  React.useEffect(() => {
    if (!loading && user) router.replace("/");
  }, [loading, user, router]);

  if (loading || !site) return <FullScreenLoader />;

  if (site.registrationMode === "ADMIN_ONLY") {
    return (
      <StudioGate
        icon={<Lock />}
        eyebrow="Registration Closed"
        title="暂未开放注册"
        description="仅管理员可创建账号。"
        actions={
          <>
            <Button asChild variant="primary">
              <Link href="/login">前往登录</Link>
            </Button>
            <Button asChild variant="ghost">
              <Link href="/">返回画廊</Link>
            </Button>
          </>
        }
      />
    );
  }

  const needsInvite = site.registrationMode === "INVITE_ONLY";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (username.trim().length < 3) {
      toast.error("用户名至少 3 个字符");
      return;
    }
    if (needsInvite && !inviteCode.trim()) {
      toast.error("请输入邀请码");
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
      await api<{ user: SafeUser }>("/api/auth/register", {
        method: "POST",
        json: {
          username: username.trim(),
          displayName: displayName.trim() || undefined,
          email: email.trim() || undefined,
          inviteCode: needsInvite ? inviteCode.trim() : undefined,
          password,
        },
      });
      await refresh();
      toast.success("注册成功，已自动登录");
      router.replace("/");
    } catch (err) {
      toast.error(errorMessage(err, "注册失败"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: DURATION.panel, ease: EASE_INDUSTRIAL }}
      className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-12"
    >
      <div className="mb-7">
        <div className="section-dot-surface relative mb-3 flex w-fit items-center gap-2.5">
          <SectionDotField />
          <BrandMark className="size-3.5" />
          <span className="swiss-mono">Section 05 / Register</span>
        </div>
        <h1 className="text-3xl font-bold tracking-[-0.03em] text-fg">
          注册 {site.siteName}
        </h1>
        <p className="mt-1.5 text-sm text-muted">
          {needsInvite ? "需有效邀请码" : "创建账号"}
        </p>
      </div>

      <Card>
        <CardContent className="p-6">
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            {needsInvite && (
              <Field label="邀请码" required htmlFor="reg-invite">
                <div className="relative">
                  <Ticket className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-accent" />
                  <Input
                    id="reg-invite"
                    value={inviteCode}
                    onChange={(e) => setInviteCode(e.target.value)}
                    placeholder="输入邀请码"
                    className="pl-9 font-mono uppercase tracking-wider"
                    required
                  />
                </div>
              </Field>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="用户名" required htmlFor="reg-username" hint="字母/数字/_/-">
                <Input
                  id="reg-username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  autoComplete="username"
                  required
                />
              </Field>
              <Field label="昵称" htmlFor="reg-display">
                <Input
                  id="reg-display"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="可选"
                />
              </Field>
            </div>

            <Field label="邮箱（可选）" htmlFor="reg-email">
              <Input
                id="reg-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
              />
            </Field>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="密码" required htmlFor="reg-pass" hint="至少 12 位">
                <Input
                  id="reg-pass"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="new-password"
                  required
                />
              </Field>
              <Field label="确认密码" required htmlFor="reg-confirm">
                <Input
                  id="reg-confirm"
                  type="password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  autoComplete="new-password"
                  required
                />
              </Field>
            </div>

            <Button type="submit" variant="primary" size="lg" loading={submitting} className="mt-1 w-full">
              创建账号
            </Button>
          </form>

          <p className="mt-5 border-t border-line pt-4 text-center text-xs text-muted">
            已有账号？{" "}
            <Link href="/login" className="font-medium text-accent hover:underline">
              返回登录
            </Link>
          </p>
        </CardContent>
      </Card>
    </motion.div>
  );
}

export default function RegisterPage() {
  return (
    <React.Suspense fallback={<FullScreenLoader />}>
      <RegisterForm />
    </React.Suspense>
  );
}
