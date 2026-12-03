"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import type { SafeUser } from "@/types/api";
import { api, errorMessage } from "@/hooks/api";
import { useAuth, FullScreenLoader } from "@/components/auth-provider";
import { BrandMark } from "@/components/brand";
import { SectionDotField } from "@/components/section-dot-field";
import { Button } from "@/components/ui/button";
import { Input, Field } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { motion } from "motion/react";
import { DURATION, EASE_INDUSTRIAL } from "@/lib/motion";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, site, loading, refresh } = useAuth();

  const [identifier, setIdentifier] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);

  const nextUrl = React.useMemo(() => {
    const raw = searchParams.get("next") || "/";
    return raw.startsWith("/") && !raw.startsWith("//") ? raw : "/";
  }, [searchParams]);

  React.useEffect(() => {
    if (!loading && user) router.replace(nextUrl);
  }, [loading, user, nextUrl, router]);

  if (loading) return <FullScreenLoader />;

  const allowRegister = site ? site.registrationMode !== "ADMIN_ONLY" : false;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!identifier.trim() || !password) {
      toast.error("请输入账号与密码");
      return;
    }
    setSubmitting(true);
    try {
      await api<{ user: SafeUser }>("/api/auth/login", {
        method: "POST",
        json: { identifier: identifier.trim(), password },
      });
      await refresh();
      toast.success("欢迎回来");
      router.replace(nextUrl);
    } catch (err) {
      toast.error(errorMessage(err, "登录失败"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: DURATION.panel, ease: EASE_INDUSTRIAL }}
      className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-14"
    >
      <div className="mb-7">
        <div className="section-dot-surface relative mb-3 flex w-fit items-center gap-2.5">
          <SectionDotField />
          <BrandMark className="size-3.5" />
          <span className="swiss-mono">Section 05 / Sign In</span>
        </div>
        <h1 className="text-3xl font-bold tracking-[-0.03em] text-fg">
          登录 {site?.siteName ?? "RefBox"}
        </h1>
        <p className="mt-1.5 text-sm text-muted">
          {site?.siteSubtitle ?? "AI 参考库与视觉生成工作台"}
        </p>
      </div>

      <Card>
        <CardContent className="p-6">
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <Field label="用户名或邮箱" required htmlFor="login-id">
              <Input
                id="login-id"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="username 或 email"
                autoComplete="username"
                autoFocus
                required
              />
            </Field>
            <Field label="密码" required htmlFor="login-pass">
              <Input
                id="login-pass"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="请输入密码"
                autoComplete="current-password"
                required
              />
            </Field>
            <Button type="submit" variant="primary" size="lg" loading={submitting} className="mt-1 w-full">
              登录
            </Button>
          </form>

          {allowRegister && (
            <p className="mt-5 border-t border-line pt-4 text-center text-xs text-muted">
              还没有账号？{" "}
              <Link href="/register" className="font-medium text-accent hover:underline">
                {site?.registrationMode === "INVITE_ONLY" ? "使用邀请码注册" : "立即注册"}
              </Link>
            </p>
          )}
        </CardContent>
      </Card>
    </motion.div>
  );
}

export default function LoginPage() {
  return (
    <React.Suspense fallback={<FullScreenLoader />}>
      <LoginForm />
    </React.Suspense>
  );
}
