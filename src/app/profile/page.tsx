"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowUpRight, FolderHeart, KeyRound, Shield, UserRound } from "lucide-react";
import { toast } from "sonner";
import type { SafeUser } from "@/types/api";
import { api, errorMessage } from "@/hooks/api";
import { useAuth, FullScreenLoader } from "@/components/auth-provider";
import { formatDate } from "@/components/labels";
import { LoginRequiredGate, SectionHero } from "@/components/studio";
import { useSectionDotFeedback } from "@/components/section-dot-field";
import { UserAvatar } from "@/components/navbar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Field } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PersonalAiProvidersSection } from "@/components/profile/personal-ai-providers";
import { PersonalAccessTokensSection } from "@/components/profile/personal-access-tokens";
import { motion } from "motion/react";
import { DURATION, EASE_INDUSTRIAL } from "@/lib/motion";

export default function ProfilePage() {
  const { user, site, loading, isAdmin, setUser, refresh } = useAuth();

  const [displayName, setDisplayName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [savingProfile, setSavingProfile] = React.useState(false);
  const [dotFeedback, signalDots] = useSectionDotFeedback();

  const [currentPassword, setCurrentPassword] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [savingPassword, setSavingPassword] = React.useState(false);

  React.useEffect(() => {
    if (user) {
      setDisplayName(user.displayName);
      setEmail(user.email ?? "");
    }
  }, [user]);

  if (loading) return <FullScreenLoader />;
  if (!user) {
    return (
      <LoginRequiredGate
        title="个人中心"
        description="登录后管理资料与密钥。"
        next="/profile"
      />
    );
  }

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim()) {
      toast.error("显示名称不能为空");
      return;
    }
    setSavingProfile(true);
    try {
      const res = await api<{ user: SafeUser }>("/api/auth/profile", {
        method: "PATCH",
        json: {
          displayName: displayName.trim(),
          email: email.trim() || null,
        },
      });
      setUser(res.user);
      await refresh();
      toast.success("个人资料已更新");
      signalDots("success");
    } catch (err) {
      toast.error(errorMessage(err, "更新失败"));
      signalDots("error");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword) {
      toast.error("请输入当前密码");
      return;
    }
    if (newPassword.length < 12) {
      toast.error("新密码至少 12 位");
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error("两次输入的新密码不一致");
      return;
    }
    setSavingPassword(true);
    try {
      await api<{ user: SafeUser }>("/api/auth/profile", {
        method: "PATCH",
        json: { currentPassword, newPassword },
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      toast.success("密码修改成功");
      signalDots("success");
    } catch (err) {
      toast.error(errorMessage(err, "修改密码失败"));
      signalDots("error");
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <div className="flex w-full flex-1 flex-col bg-g0">
      <SectionHero
        number="05"
        dotFeedback={dotFeedback}
        eyebrow="Account"
        eyebrowZh="个人中心"
        title="个人资料与访问凭证。"
        actions={
          <Button asChild variant="secondary">
            <Link href="/?mine=1">
              <FolderHeart />
              查看我的参考
              <ArrowUpRight />
            </Link>
          </Button>
        }
      />

      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: DURATION.panel, ease: EASE_INDUSTRIAL }}
        className="mx-auto flex w-full max-w-5xl flex-col gap-6 p-6 sm:p-8"
      >
        {/* Identity summary */}
        <Card>
          <CardContent className="flex flex-wrap items-center gap-4 p-5 sm:p-6">
            <UserAvatar name={user.displayName || user.username} className="size-12 text-lg" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate text-lg font-bold text-fg">{user.displayName}</h2>
                {isAdmin ? (
                  <Badge variant="accent">
                    <Shield />
                    管理员
                  </Badge>
                ) : (
                  <Badge variant="default">成员</Badge>
                )}
              </div>
              <p className="mt-0.5 font-mono text-xs text-muted">
                @{user.username}
                {user.email ? ` · ${user.email}` : ""}
              </p>
            </div>
            <div className="flex flex-wrap gap-6 text-xs text-muted">
              <div>
                <div className="swiss-mono">每日配额</div>
                <div className="mt-1 font-mono font-semibold text-fg">
                  {user.dailyQuota < 0
                    ? "不限制"
                    : user.dailyQuota > 0
                      ? `${user.dailyQuota} 次/日`
                      : site && site.defaultUserDailyAiQuota < 0
                        ? "跟随站点默认（不限）"
                        : `跟随站点默认（${site?.defaultUserDailyAiQuota ?? 20} 次/日）`}
                </div>
              </div>
              <div>
                <div className="swiss-mono">加入时间</div>
                <div className="mt-1 font-mono font-semibold text-fg">{formatDate(user.createdAt)}</div>
              </div>
              <div>
                <div className="swiss-mono">最近登录</div>
                <div className="mt-1 font-mono font-semibold text-fg">{formatDate(user.lastLoginAt, true)}</div>
              </div>
            </div>
          </CardContent>
        </Card>

        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          {/* Basic Info */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <UserRound className="size-4 text-accent" />
                基本信息
              </CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSaveProfile} className="flex flex-col gap-4">
                <Field label="用户名">
                  <Input value={user.username} disabled />
                </Field>
                <Field label="显示名称" required htmlFor="prof-display">
                  <Input
                    id="prof-display"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    maxLength={64}
                    required
                  />
                </Field>
                <Field label="邮箱" htmlFor="prof-email" hint="留空可清除绑定邮箱">
                  <Input
                    id="prof-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                  />
                </Field>
                <Button type="submit" variant="primary" loading={savingProfile} className="mt-1">
                  保存资料
                </Button>
              </form>
            </CardContent>
          </Card>

          {/* Password */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <KeyRound className="size-4 text-accent" />
                修改密码
              </CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleChangePassword} className="flex flex-col gap-4">
                <Field label="当前密码" required htmlFor="prof-cur-pass">
                  <Input
                    id="prof-cur-pass"
                    type="password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    autoComplete="current-password"
                    required
                  />
                </Field>
                <Field label="新密码" required htmlFor="prof-new-pass" hint="至少 12 位">
                  <Input
                    id="prof-new-pass"
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    autoComplete="new-password"
                    required
                  />
                </Field>
                <Field label="确认新密码" required htmlFor="prof-confirm-pass">
                  <Input
                    id="prof-confirm-pass"
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    autoComplete="new-password"
                    required
                  />
                </Field>
                <Button type="submit" variant="secondary" loading={savingPassword} className="mt-1">
                  更新密码
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>

        {/* Personal AI Providers & Quota */}
        <PersonalAiProvidersSection />

        {/* External AI Agent PATs */}
        <PersonalAccessTokensSection />
      </motion.div>
    </div>
  );
}
