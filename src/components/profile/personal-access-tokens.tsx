"use client";

import * as React from "react";
import {
  Bot,
  Check,
  Copy,
  ExternalLink,
  KeyRound,
  Plus,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import type {
  CreatePatResponse,
  PatListResponse,
  PatScope,
  PersonalAccessTokenDTO,
} from "@/types/api";
import { api, errorMessage } from "@/hooks/api";
import { useAuth } from "@/components/auth-provider";
import { formatDate } from "@/components/labels";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";

const SCOPE_OPTIONS: Array<{
  value: PatScope;
  label: string;
  description: string;
  adminOnly?: boolean;
}> = [
  {
    value: "prompts:read",
    label: "prompts:read",
    description: "浏览、检索提示词卡片与标签目录",
  },
  {
    value: "prompts:write",
    label: "prompts:write",
    description: "新建、编辑或删除自己的参考卡片",
  },
  {
    value: "ai:generate",
    label: "ai:generate",
    description: "调用 AI 生图、润色/反推与查询历史任务",
  },
  {
    value: "storage:import",
    label: "storage:import",
    description: "触发 S3 / WebDAV 批量扫描导入（仅管理员）",
    adminOnly: true,
  },
];

const EXPIRY_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "30", label: "30 天" },
  { value: "90", label: "90 天" },
  { value: "365", label: "365 天" },
  { value: "never", label: "永不过期" },
];

export function PersonalAccessTokensSection() {
  const { isAdmin } = useAuth();
  const [tokens, setTokens] = React.useState<PersonalAccessTokenDTO[]>([]);
  const [loading, setLoading] = React.useState(true);

  const [createOpen, setCreateOpen] = React.useState(false);
  const [name, setName] = React.useState("");
  const [selectedScopes, setSelectedScopes] = React.useState<PatScope[]>([
    "prompts:read",
  ]);
  const [expiry, setExpiry] = React.useState("90");
  const [submitting, setSubmitting] = React.useState(false);

  const [revealedToken, setRevealedToken] = React.useState<string | null>(null);
  const [copiedToken, setCopiedToken] = React.useState(false);
  const [revokeTarget, setRevokeTarget] =
    React.useState<PersonalAccessTokenDTO | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await api<PatListResponse>("/api/auth/tokens");
      setTokens(res.tokens);
    } catch {
      // non-blocking
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  const toggleScope = (scope: PatScope) => {
    setSelectedScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]
    );
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error("请填写 Token 名称");
      return;
    }
    if (selectedScopes.length === 0) {
      toast.error("请至少选择一个权限作用域");
      return;
    }

    setSubmitting(true);
    try {
      const expiresInDays =
        expiry === "never" ? null : Math.max(1, parseInt(expiry, 10) || 90);
      const res = await api<CreatePatResponse>("/api/auth/tokens", {
        method: "POST",
        json: {
          name: name.trim(),
          scopes: selectedScopes,
          expiresInDays,
        },
      });
      setRevealedToken(res.token);
      setCopiedToken(false);
      setTokens((prev) => [res.pat, ...prev]);
      setCreateOpen(false);
      setName("");
      setSelectedScopes(["prompts:read"]);
      toast.success("已生成 Personal Access Token");
    } catch (err) {
      toast.error(errorMessage(err, "创建 Token 失败"));
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevoke = async () => {
    if (!revokeTarget) return;
    await api(`/api/auth/tokens/${encodeURIComponent(revokeTarget.id)}`, {
      method: "DELETE",
    });
    toast.success(`已吊销 Token「${revokeTarget.name}」`);
    await load();
  };

  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedToken(true);
      toast.success("已复制到剪贴板");
      setTimeout(() => setCopiedToken(false), 2000);
    } catch {
      toast.error("复制失败，请手动选中复制");
    }
  };

  const origin =
    typeof window !== "undefined" ? window.location.origin : "https://your-refbox";

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="flex items-center gap-2">
            <Bot className="size-4 text-amber" />
            外部 AI Agent 访问令牌（PAT）
          </CardTitle>
          <CardDescription>
            签发 Personal Access Token 以供外部脚本或 AI Agent 通过{" "}
            <code className="rounded bg-white/[0.06] px-1 py-0.5 text-[11px] text-ivory">
              /api/v1/*
            </code>{" "}
            安全访问参考库与生图能力。
          </CardDescription>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="secondary" size="sm">
            <a href="/api/openapi.json" target="_blank" rel="noreferrer">
              OpenAPI 3.1
              <ExternalLink className="size-3.5" />
            </a>
          </Button>
          <Button
            variant="accent"
            size="sm"
            onClick={() => setCreateOpen(true)}
          >
            <Plus className="size-3.5" />
            新建 Token
          </Button>
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        {revealedToken && (
          <div className="rounded-xl border border-amber/30 bg-amber/[0.08] p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-medium text-amber">
                <ShieldAlert className="size-4 shrink-0" />
                <span>请立即保存此令牌，关闭或刷新页面后将无法再次查看完整明文</span>
              </div>
              <button
                type="button"
                onClick={() => setRevealedToken(null)}
                className="text-xs text-muted hover:text-ivory"
              >
                收起
              </button>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <code className="min-w-0 flex-1 overflow-x-auto rounded-lg border border-white/[0.1] bg-black/40 px-3 py-2 font-mono text-xs text-ivory">
                {revealedToken}
              </code>
              <Button
                size="sm"
                variant="primary"
                onClick={() => void handleCopy(revealedToken)}
              >
                {copiedToken ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                {copiedToken ? "已复制" : "复制 Token"}
              </Button>
            </div>
            <div className="mt-3 rounded-lg border border-white/[0.06] bg-black/25 px-3 py-2 font-mono text-[11px] text-muted">
              curl -H &quot;Authorization: Bearer {revealedToken}&quot;{" "}
              {origin}/api/v1/me
            </div>
          </div>
        )}

        {loading ? (
          <div className="flex flex-col gap-2.5">
            <Skeleton className="h-16 w-full rounded-xl" />
            <Skeleton className="h-16 w-full rounded-xl" />
          </div>
        ) : tokens.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/[0.1] bg-white/[0.015] px-4 py-7 text-center text-xs text-muted">
            尚未创建任何外部访问令牌。点击右上角「新建 Token」为你的 AI Agent 授权。
          </div>
        ) : (
          <div className="flex flex-col gap-2.5">
            {tokens.map((t) => {
              const isRevoked = t.revokedAt !== null;
              const isExpired =
                !isRevoked && t.expiresAt !== null && t.expiresAt <= Date.now();
              return (
                <div
                  key={t.id}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-white/[0.08] bg-white/[0.02] p-4 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <KeyRound className="size-3.5 shrink-0 text-amber" />
                      <span className="truncate text-sm font-medium text-ivory">
                        {t.name}
                      </span>
                      <code className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[11px] text-muted">
                        {t.tokenPrefix}…
                      </code>
                      {isRevoked ? (
                        <Badge variant="danger" size="sm">
                          已吊销
                        </Badge>
                      ) : isExpired ? (
                        <Badge variant="amber" size="sm">
                          已过期
                        </Badge>
                      ) : (
                        <Badge variant="success" size="sm">
                          有效
                        </Badge>
                      )}
                    </div>

                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {t.scopes.map((scope) => (
                        <Badge key={scope} variant="default" size="sm">
                          {scope}
                        </Badge>
                      ))}
                    </div>

                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-subtle">
                      <span>创建：{formatDate(t.createdAt)}</span>
                      <span>
                        最近使用：
                        {t.lastUsedAt ? formatDate(t.lastUsedAt, true) : "尚未使用"}
                      </span>
                      <span>
                        过期：
                        {t.expiresAt ? formatDate(t.expiresAt) : "永不过期"}
                      </span>
                    </div>
                  </div>

                  {!isRevoked && (
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => setRevokeTarget(t)}
                    >
                      <Trash2 className="size-3.5" />
                      吊销
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </CardContent>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>新建 Personal Access Token</DialogTitle>
            <DialogDescription>
              为外部 AI Agent 或自动化脚本分配最小必要权限作用域。
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreate} className="flex flex-col gap-4 px-6 py-4">
            <Field label="Token 名称" required htmlFor="pat-name">
              <Input
                id="pat-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="例如：Claude Desktop / 批量整理脚本"
                maxLength={64}
                required
              />
            </Field>

            <Field label="有效期" htmlFor="pat-expiry">
              <select
                id="pat-expiry"
                value={expiry}
                onChange={(e) => setExpiry(e.target.value)}
                className="h-10 w-full rounded-xl border border-white/[0.1] bg-white/[0.03] px-3 text-sm text-ivory outline-none focus:border-amber/50"
              >
                {EXPIRY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value} className="bg-surface">
                    {opt.label}
                  </option>
                ))}
              </select>
            </Field>

            <div className="flex flex-col gap-2">
              <span className="text-xs font-medium text-ivory">权限作用域</span>
              <div className="flex flex-col gap-2">
                {SCOPE_OPTIONS.filter((opt) => !opt.adminOnly || isAdmin).map(
                  (opt) => {
                    const checked = selectedScopes.includes(opt.value);
                    return (
                      <label
                        key={opt.value}
                        className="flex cursor-pointer items-start gap-3 rounded-xl border border-white/[0.08] bg-white/[0.02] p-3 transition hover:border-white/[0.16]"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleScope(opt.value)}
                          className="mt-0.5 size-4 accent-amber-400"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="font-mono text-xs font-medium text-ivory">
                            {opt.label}
                          </div>
                          <div className="mt-0.5 text-[11px] text-muted">
                            {opt.description}
                          </div>
                        </div>
                      </label>
                    );
                  }
                )}
              </div>
            </div>

            <DialogFooter className="px-0 pb-0 pt-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setCreateOpen(false)}
                disabled={submitting}
              >
                取消
              </Button>
              <Button type="submit" variant="accent" loading={submitting}>
                生成令牌
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        onOpenChange={(o) => !o && setRevokeTarget(null)}
        title="吊销访问令牌"
        description={`确定吊销「${revokeTarget?.name ?? ""}」吗？使用该 Token 的外部 Agent 将立即失去访问权限。`}
        confirmLabel="确认吊销"
        onConfirm={handleRevoke}
      />
    </Card>
  );
}
