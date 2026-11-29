"use client";

import * as React from "react";
import {
  KeyRound,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";
import type {
  AdminCreateUserRequest,
  AdminUpdateUserRequest,
  AdminUserDTO,
  AdminUsersListResponse,
  UserRole,
} from "@/types/api";
import { api, errorMessage } from "@/hooks/api";
import { DEFAULT_DAILY_AI_QUOTA } from "@/types/api";
import { useAuth } from "@/components/auth-provider";
import { formatDate, formatRelative } from "@/components/labels";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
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
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ConfirmDialog, PanelError, PanelHeader } from "./shared";
import { cn } from "@/lib/utils";

/* ---------------- Create user ---------------- */

function CreateUserDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onCreated: (u: AdminUserDTO) => void;
}) {
  const empty = {
    username: "",
    displayName: "",
    email: "",
    password: "",
    role: "USER" as UserRole,
    dailyQuota: "0",
  };
  const [form, setForm] = React.useState(empty);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (open) setForm(empty);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^[a-zA-Z0-9_-]{3,32}$/.test(form.username.trim())) {
      toast.error("用户名需为 3–32 位字母、数字、下划线或连字符");
      return;
    }
    if (form.password.length < 12) {
      toast.error("密码至少 12 位");
      return;
    }
    setBusy(true);
    try {
      const body: AdminCreateUserRequest = {
        username: form.username.trim(),
        password: form.password,
        displayName: form.displayName.trim() || undefined,
        email: form.email.trim() || undefined,
        role: form.role,
        dailyQuota: Math.max(0, parseInt(form.dailyQuota, 10) || 0),
      };
      const res = await api<{ user: AdminUserDTO | null }>("/api/admin/users", {
        method: "POST",
        json: body,
      });
      if (res.user) onCreated(res.user);
      toast.success(`用户 ${body.username} 已创建`);
      onOpenChange(false);
    } catch (err) {
      toast.error(errorMessage(err, "创建用户失败"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent size="md">
        <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
          <DialogHeader>
            <DialogTitle>新建用户</DialogTitle>
            <DialogDescription>由管理员直接开通账号，适用于「仅管理员开号」模式。</DialogDescription>
          </DialogHeader>
          <DialogBody className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="用户名" htmlFor="cu-username" required hint="3–32 位字母 / 数字 / _ / -">
              <Input
                id="cu-username"
                autoComplete="off"
                value={form.username}
                onChange={(e) => setForm({ ...form, username: e.target.value })}
                placeholder="studio_lin"
              />
            </Field>
            <Field label="显示名称" htmlFor="cu-display">
              <Input
                id="cu-display"
                value={form.displayName}
                onChange={(e) => setForm({ ...form, displayName: e.target.value })}
                placeholder="林摄影"
              />
            </Field>
            <Field label="邮箱" htmlFor="cu-email" className="sm:col-span-2">
              <Input
                id="cu-email"
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="可选"
              />
            </Field>
            <Field label="初始密码" htmlFor="cu-password" required className="sm:col-span-2">
              <Input
                id="cu-password"
                type="password"
                autoComplete="new-password"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                placeholder="至少 12 位"
              />
            </Field>
            <Field label="角色">
              <Select value={form.role} onValueChange={(v) => setForm({ ...form, role: v as UserRole })}>
                <SelectTrigger aria-label="角色">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="USER">普通用户</SelectItem>
                  <SelectItem value="ADMIN">管理员</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field label="每日共享 AI 配额" htmlFor="cu-quota" hint={`0 使用站点默认值（${DEFAULT_DAILY_AI_QUOTA} 次/日）`}>
              <Input
                id="cu-quota"
                type="number"
                min={0}
                value={form.dailyQuota}
                onChange={(e) => setForm({ ...form, dailyQuota: e.target.value })}
              />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
              取消
            </Button>
            <Button type="submit" variant="primary" loading={busy}>
              创建用户
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ---------------- Reset password ---------------- */

function ResetPasswordDialog({
  user,
  onOpenChange,
}: {
  user: AdminUserDTO | null;
  onOpenChange: (o: boolean) => void;
}) {
  const [pw, setPw] = React.useState("");
  const [confirm, setConfirm] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (user) {
      setPw("");
      setConfirm("");
    }
  }, [user]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (pw.length < 12) return toast.error("新密码至少 12 位");
    if (pw !== confirm) return toast.error("两次输入的密码不一致");
    setBusy(true);
    try {
      await api(`/api/admin/users/${user.id}`, {
        method: "PATCH",
        json: { newPassword: pw } satisfies AdminUpdateUserRequest,
      });
      toast.success(`已重置 ${user.username} 的密码`);
      onOpenChange(false);
    } catch (err) {
      toast.error(errorMessage(err, "重置密码失败"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!user} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent size="sm">
        <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
          <DialogHeader>
            <DialogTitle>重置密码</DialogTitle>
            <DialogDescription>
              为 <span className="text-ivory">{user?.displayName}</span>
              <span className="text-subtle"> @{user?.username}</span> 设置新密码。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="flex flex-col gap-4">
            <Field label="新密码" htmlFor="rp-new" required>
              <Input
                id="rp-new"
                type="password"
                autoComplete="new-password"
                value={pw}
                onChange={(e) => setPw(e.target.value)}
                placeholder="至少 12 位"
              />
            </Field>
            <Field label="确认新密码" htmlFor="rp-confirm" required>
              <Input
                id="rp-confirm"
                type="password"
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
              />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
              取消
            </Button>
            <Button type="submit" variant="primary" loading={busy}>
              确认重置
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ---------------- Quota inline input ---------------- */

function QuotaInput({
  value,
  disabled,
  onCommit,
}: {
  value: number;
  disabled?: boolean;
  onCommit: (v: number) => void;
}) {
  const [draft, setDraft] = React.useState(String(value));
  React.useEffect(() => setDraft(String(value)), [value]);

  const commit = () => {
    const n = Math.max(0, Math.min(100000, parseInt(draft, 10) || 0));
    setDraft(String(n));
    if (n !== value) onCommit(n);
  };

  return (
    <div className="relative w-24">
      <Input
        type="number"
        min={0}
        aria-label="每日配额"
        className="h-8 pr-8 text-xs tabular-nums"
        value={draft}
        disabled={disabled}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            (e.target as HTMLInputElement).blur();
          }
        }}
      />
      <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-subtle">
        {draft === "0" ? "∞" : "/日"}
      </span>
    </div>
  );
}

/* ---------------- Panel ---------------- */

export function UsersPanel() {
  const { user: me, refresh } = useAuth();
  const [items, setItems] = React.useState<AdminUserDTO[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [query, setQuery] = React.useState("");
  const [createOpen, setCreateOpen] = React.useState(false);
  const [resetUser, setResetUser] = React.useState<AdminUserDTO | null>(null);
  const [deleteUser, setDeleteUser] = React.useState<AdminUserDTO | null>(null);
  const [pending, setPending] = React.useState<Record<string, boolean>>({});

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api<AdminUsersListResponse>("/api/admin/users");
      setItems(res.items);
    } catch (err) {
      setError(errorMessage(err, "加载用户失败"));
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  const patchUser = async (u: AdminUserDTO, body: AdminUpdateUserRequest, okMsg: string) => {
    setPending((p) => ({ ...p, [u.id]: true }));
    try {
      const res = await api<{ user: AdminUserDTO | null }>(`/api/admin/users/${u.id}`, {
        method: "PATCH",
        json: body,
      });
      if (res.user) {
        const updated = res.user;
        setItems((list) => list?.map((x) => (x.id === u.id ? updated : x)) ?? null);
      }
      if (u.id === me?.id) await refresh();
      toast.success(okMsg);
    } catch (err) {
      toast.error(errorMessage(err, "更新失败"));
    } finally {
      setPending((p) => ({ ...p, [u.id]: false }));
    }
  };

  const doDelete = async () => {
    if (!deleteUser) return;
    try {
      await api(`/api/admin/users/${deleteUser.id}`, { method: "DELETE" });
      setItems((list) => list?.filter((x) => x.id !== deleteUser.id) ?? null);
      toast.success(`已删除用户 ${deleteUser.username}`);
    } catch (err) {
      toast.error(errorMessage(err, "删除失败"));
      throw err;
    }
  };

  const filtered = React.useMemo(() => {
    if (!items) return [];
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((u) =>
      [u.username, u.displayName, u.email ?? ""].some((s) => s.toLowerCase().includes(q))
    );
  }, [items, query]);

  return (
    <div>
      <PanelHeader
        title="用户管理"
        description="账号开通、角色权限、启用状态与每日配额。"
        actions={
          <>
            <Button size="sm" variant="ghost" onClick={load} disabled={loading}>
              <RefreshCw className={cn(loading && "animate-spin")} />
              刷新
            </Button>
            <Button size="sm" variant="primary" onClick={() => setCreateOpen(true)}>
              <Plus />
              新建用户
            </Button>
          </>
        }
      />

      {error ? (
        <PanelError message={error} onRetry={load} />
      ) : (
        <Card className="overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-white/[0.06] p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative w-full sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-subtle" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索用户名 / 显示名 / 邮箱"
                className="h-9 pl-9"
                aria-label="搜索用户"
              />
            </div>
            <span className="text-xs text-muted">
              {items ? `${filtered.length} / ${items.length} 位用户` : "加载中…"}
            </span>
          </div>

          {!items ? (
            <div className="flex flex-col gap-2 p-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-14" />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <p className="px-5 py-14 text-center text-sm text-muted">
              {query ? "没有匹配的用户" : "暂无用户"}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-sm">
                <thead>
                  <tr className="border-b border-white/[0.06] text-[11px] font-medium tracking-wider text-subtle uppercase">
                    <th className="px-5 py-3 font-medium">用户</th>
                    <th className="px-3 py-3 font-medium">角色</th>
                    <th className="px-3 py-3 font-medium">启用</th>
                    <th className="px-3 py-3 font-medium">配额</th>
                    <th className="px-3 py-3 font-medium">参考</th>
                    <th className="px-3 py-3 font-medium">最近登录</th>
                    <th className="px-5 py-3 text-right font-medium">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {filtered.map((u) => {
                    const isSelf = u.id === me?.id;
                    const busy = !!pending[u.id];
                    return (
                      <tr
                        key={u.id}
                        className={cn(
                          "transition-colors hover:bg-white/[0.02]",
                          u.status === "DISABLED" && "opacity-60"
                        )}
                      >
                        <td className="px-5 py-3">
                          <div className="flex items-center gap-3">
                            <div className="flex size-8 shrink-0 items-center justify-center rounded-full border border-white/[0.08] bg-gradient-to-br from-white/[0.08] to-transparent text-xs font-semibold text-ivory uppercase">
                              {(u.displayName || u.username).slice(0, 1)}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="truncate font-medium text-ivory">{u.displayName}</span>
                                {isSelf && (
                                  <Badge variant="amber" size="sm">
                                    你
                                  </Badge>
                                )}
                              </div>
                              <div className="truncate text-xs text-muted">
                                @{u.username}
                                {u.email ? ` · ${u.email}` : ""}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <Select
                            value={u.role}
                            disabled={isSelf || busy}
                            onValueChange={(v) =>
                              patchUser(u, { role: v as UserRole }, `已将 ${u.username} 设为${v === "ADMIN" ? "管理员" : "普通用户"}`)
                            }
                          >
                            <SelectTrigger className="h-8 w-[112px] text-xs" aria-label="角色">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="USER">普通用户</SelectItem>
                              <SelectItem value="ADMIN">管理员</SelectItem>
                            </SelectContent>
                          </Select>
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex items-center gap-2">
                            <Switch
                              checked={u.status === "ACTIVE"}
                              disabled={isSelf || busy}
                              aria-label="启用账号"
                              onCheckedChange={(v) =>
                                patchUser(
                                  u,
                                  { status: v ? "ACTIVE" : "DISABLED" },
                                  v ? `已启用 ${u.username}` : `已禁用 ${u.username}`
                                )
                              }
                            />
                            <span className={cn("text-xs", u.status === "ACTIVE" ? "text-emerald-300/90" : "text-red-300/90")}>
                              {u.status === "ACTIVE" ? "正常" : "已禁用"}
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <QuotaInput
                            value={u.dailyQuota}
                            disabled={busy}
                            onCommit={(n) =>
                              patchUser(u, { dailyQuota: n }, `已更新 ${u.username} 的配额为 ${n || DEFAULT_DAILY_AI_QUOTA} 次/日`)
                            }
                          />
                        </td>
                        <td className="px-3 py-3 tabular-nums text-ivory/80">{u.promptCount}</td>
                        <td className="px-3 py-3 text-xs text-muted" title={formatDate(u.lastLoginAt, true)}>
                          {u.lastLoginAt ? formatRelative(u.lastLoginAt) : "从未登录"}
                          <div className="text-[10.5px] text-subtle">注册于 {formatDate(u.createdAt)}</div>
                        </td>
                        <td className="px-5 py-3 text-right">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button size="icon-sm" variant="ghost" aria-label="更多操作">
                                <MoreHorizontal />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent>
                              <DropdownMenuItem onSelect={() => setResetUser(u)}>
                                <KeyRound />
                                重置密码
                              </DropdownMenuItem>
                              {!isSelf && (
                                <DropdownMenuItem
                                  onSelect={() =>
                                    patchUser(
                                      u,
                                      { role: u.role === "ADMIN" ? "USER" : "ADMIN" },
                                      u.role === "ADMIN" ? `已取消 ${u.username} 的管理员` : `已将 ${u.username} 设为管理员`
                                    )
                                  }
                                >
                                  {u.role === "ADMIN" ? <UserRound /> : <ShieldCheck />}
                                  {u.role === "ADMIN" ? "降为普通用户" : "设为管理员"}
                                </DropdownMenuItem>
                              )}
                              {!isSelf && (
                                <>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem danger onSelect={() => setDeleteUser(u)}>
                                    <Trash2 />
                                    删除用户
                                  </DropdownMenuItem>
                                </>
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      <CreateUserDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={(u) => setItems((list) => (list ? [...list, u] : [u]))}
      />
      <ResetPasswordDialog user={resetUser} onOpenChange={(o) => !o && setResetUser(null)} />
      <ConfirmDialog
        open={!!deleteUser}
        onOpenChange={(o) => !o && setDeleteUser(null)}
        title={`删除用户 ${deleteUser?.username ?? ""}？`}
        description={
          deleteUser
            ? `该用户创建的 ${deleteUser.promptCount} 条参考也会一并删除，会话将立即失效。`
            : undefined
        }
        confirmLabel="删除用户"
        onConfirm={doDelete}
      />
    </div>
  );
}
