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
  PermissionKey,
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
  DialogBody,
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
  requiredPerms?: PermissionKey[];
}> = [
  {
    value: "prompts:read",
    label: "prompts:read",
    description: "浏览、检索提示词卡片与标签目录",
    requiredPerms: ["browsePublic", "browseAuthOnly"],
  },
  {
    value: "prompts:write",
    label: "prompts:write",
    description: "新建、编辑或删除自己的参考卡片",
    requiredPerms: ["createPrivate"],
  },
  {
    value: "media:read",
    label: "media:read",
    description: "通过 Bearer Token 访问权限范围内的原图与缩略图",
    requiredPerms: ["browsePublic", "browseAuthOnly"],
  },
  {
    value: "media:write",
    label: "media:write",
    description: "上传参考图片至存储源并生成缩略图",
    requiredPerms: ["createPrivate", "batchImport"],
  },
  {
    value: "ai:generate",
    label: "ai:generate",
    description: "调用 AI 生图并查询生图历史任务",
    requiredPerms: ["aiGenerate"],
  },
  {
    value: "ai:assist",
    label: "ai:assist",
    description: "调用 AI 润色、翻译、反推与识图整理",
    requiredPerms: ["aiAssist"],
  },
  {
    value: "batch:write",
    label: "batch:write",
    description: "推送本地采集图片与识图结果至暂存审核队列",
    requiredPerms: ["batchImport"],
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
  const { user, isAdmin } = useAuth();
  const canManagePat = isAdmin || Boolean(user?.permissions?.patManage ?? true);
  const canSelectScope = React.useCallback(
    (opt: (typeof SCOPE_OPTIONS)[number]) => {
      if (isAdmin) return true;
      if (opt.adminOnly) return false;
      if (!canManagePat) return false;
      if (!opt.requiredPerms || opt.requiredPerms.length === 0) return true;
      return opt.requiredPerms.some((k) => Boolean(user?.permissions?.[k]));
    },
    [isAdmin, canManagePat, user]
  );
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
 <Bot className="size-4 text-accent" />
            访问令牌（PAT）
          </CardTitle>
          <CardDescription>
            外部脚本或 Agent 通过{" "}
            <code className="rounded-none bg-g2 px-1 py-0.5 text-[11px] text-fg">
              /api/v1/*
            </code>{" "}
            调用参考库与生图。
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
            disabled={!canManagePat}
            onClick={() => setCreateOpen(true)}
            title={canManagePat ? undefined : "当前账号无权创建 PAT 令牌"}
          >
            <Plus className="size-3.5" />
            新建 Token
          </Button>
        </div>
      </CardHeader>

 <CardContent className="flex flex-col gap-4">
        {revealedToken && (
 <div className="rounded-none border border-accent bg-g2 p-4">
 <div className="flex items-start justify-between gap-3">
 <div className="flex items-center gap-2 text-xs font-medium text-accent">
 <ShieldAlert className="size-4 shrink-0" />
                <span>请立即保存令牌，关闭后无法再次查看明文</span>
              </div>
              <button
 type="button"
                onClick={() => setRevealedToken(null)}
 className="text-xs text-muted hover:text-fg"
              >
                收起
              </button>
            </div>
 <div className="mt-3 flex flex-wrap items-center gap-2">
 <code className="min-w-0 flex-1 overflow-x-auto rounded-none border border-line bg-g0 px-3 py-2 font-mono text-xs text-fg">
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
 <div className="mt-3 rounded-none border border-line bg-g0 px-3 py-2 font-mono text-[11px] text-muted">
 curl -H &quot;Authorization: Bearer {revealedToken}&quot;{" "}
              {origin}/api/v1/me
            </div>
          </div>
        )}

        {!canManagePat ? (
          <div className="rounded-none border border-dashed border-line bg-white/[0.015] px-4 py-7 text-center text-xs text-muted">
            无 PAT 权限，请联系管理员开启。
          </div>
        ) : loading ? (
 <div className="flex flex-col gap-2.5">
 <Skeleton className="h-16 w-full rounded-none" />
 <Skeleton className="h-16 w-full rounded-none" />
          </div>
        ) : tokens.length === 0 ? (
 <div className="rounded-none border border-dashed border-line bg-white/[0.015] px-4 py-7 text-center text-xs text-muted">
            暂无访问令牌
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
 className="flex flex-col justify-between gap-3 rounded-none border border-line bg-g0 p-4 sm:flex-row sm:items-center"
                >
 <div className="min-w-0 flex-1">
 <div className="flex flex-wrap items-center gap-2">
 <KeyRound className="size-3.5 shrink-0 text-accent" />
 <span className="truncate text-sm font-medium text-fg">
                        {t.name}
                      </span>
 <code className="rounded-none bg-g2 px-1.5 py-0.5 font-mono text-[11px] text-muted">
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
          <form onSubmit={handleCreate} className="flex min-h-0 flex-1 flex-col">
            <DialogHeader>
              <DialogTitle>新建访问令牌</DialogTitle>
              <DialogDescription>
                按需勾选最小权限作用域。
              </DialogDescription>
            </DialogHeader>

            <DialogBody className="flex flex-col gap-4">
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
                  className="h-10 w-full rounded-none border border-line bg-g0 px-3 text-sm text-fg outline-none focus:border-accent"
                >
                  {EXPIRY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value} className="bg-g1">
                      {opt.label}
                    </option>
                  ))}
                </select>
              </Field>

              <div className="flex flex-col gap-2">
                <span className="text-xs font-medium text-fg">权限作用域</span>
                <div className="flex flex-col gap-2">
                  {SCOPE_OPTIONS.filter((opt) => !opt.adminOnly || isAdmin).map(
                    (opt) => {
                      const allowed = canSelectScope(opt);
                      const checked = allowed && selectedScopes.includes(opt.value);
                      return (
                        <label
                          key={opt.value}
                          className={`flex items-start gap-3 rounded-none border border-line bg-g0 p-3 transition ${
                            allowed
                              ? "cursor-pointer hover:border-line"
                              : "cursor-not-allowed opacity-50"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={!allowed}
                            onChange={() => toggleScope(opt.value)}
                            className="mt-0.5 size-4 accent-accent-400"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="font-mono text-xs font-medium text-fg">
                              {opt.label}
                              {!allowed && (
                                <span className="ml-2 text-[10px] text-danger">
                                  （账号无此权限）
                                </span>
                              )}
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
            </DialogBody>

            <DialogFooter>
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
