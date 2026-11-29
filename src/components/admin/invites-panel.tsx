"use client";

import * as React from "react";
import {
  Check,
  Copy,
  Link2,
  Plus,
  RefreshCw,
  Ticket,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import type {
  AdminCreateInviteRequest,
  AdminInvitesListResponse,
  AdminUpdateInviteRequest,
  InviteCodeDTO,
} from "@/types/api";
import { api, errorMessage } from "@/hooks/api";
import { copyText, formatDate } from "@/components/labels";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Field, Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ConfirmDialog, PanelError, PanelHeader } from "./shared";
import { cn } from "@/lib/utils";

/* ---------------- Create invite ---------------- */

function CreateInviteDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onCreated: (inv: InviteCodeDTO) => void;
}) {
  const empty = { code: "", maxUses: "1", expiresInDays: "7", note: "" };
  const [form, setForm] = React.useState(empty);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (open) setForm(empty);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const rawCode = form.code.trim();
    if (rawCode && !/^[a-zA-Z0-9_-]{4,32}$/.test(rawCode)) {
      toast.error("邀请码需为 4–32 位字母、数字、下划线或连字符");
      return;
    }
    const maxUses = parseInt(form.maxUses, 10);
    if (!Number.isFinite(maxUses) || maxUses < 1 || maxUses > 10000) {
      toast.error("可用次数需在 1–10000 之间");
      return;
    }
    const rawDays = form.expiresInDays.trim();
    let expiresInDays: number | null = null;
    if (rawDays !== "") {
      const n = parseInt(rawDays, 10);
      if (!Number.isFinite(n) || n < 1 || n > 3650) {
        toast.error("有效天数需在 1–3650 之间，留空表示永不过期");
        return;
      }
      expiresInDays = n;
    }

    setBusy(true);
    try {
      const body: AdminCreateInviteRequest = {
        code: rawCode || undefined,
        maxUses,
        expiresInDays,
        note: form.note.trim() || undefined,
      };
      const res = await api<{ invite: InviteCodeDTO }>("/api/admin/invites", {
        method: "POST",
        json: body,
      });
      onCreated(res.invite);
      toast.success(`邀请码 ${res.invite.code} 已生成`);
      onOpenChange(false);
    } catch (err) {
      toast.error(errorMessage(err, "创建邀请码失败"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent size="md">
        <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
          <DialogHeader>
            <DialogTitle>生成邀请码</DialogTitle>
            <DialogDescription>
              可用于「邀请码注册」模式；邀请链接会自动预填邀请码。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field
              label="自定义邀请码"
              htmlFor="ci-code"
              hint="留空自动生成随机码；4–32 位字母/数字/_/-"
              className="sm:col-span-2"
            >
              <Input
                id="ci-code"
                autoComplete="off"
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
                placeholder="例如：POSEWEAR-VIP（可选）"
                className="font-mono"
              />
            </Field>
            <Field label="可用次数" htmlFor="ci-max" required>
              <Input
                id="ci-max"
                type="number"
                min={1}
                max={10000}
                value={form.maxUses}
                onChange={(e) => setForm({ ...form, maxUses: e.target.value })}
              />
            </Field>
            <Field label="有效天数" htmlFor="ci-days" hint="留空表示永不过期">
              <Input
                id="ci-days"
                type="number"
                min={1}
                max={3650}
                value={form.expiresInDays}
                onChange={(e) => setForm({ ...form, expiresInDays: e.target.value })}
                placeholder="7"
              />
            </Field>
            <Field label="备注" htmlFor="ci-note" className="sm:col-span-2">
              <Input
                id="ci-note"
                maxLength={200}
                value={form.note}
                onChange={(e) => setForm({ ...form, note: e.target.value })}
                placeholder="例如：发给合作摄影师（可选）"
              />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
              取消
            </Button>
            <Button type="submit" variant="primary" loading={busy}>
              生成邀请码
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ---------------- Status helpers ---------------- */

function inviteStatus(inv: InviteCodeDTO, now: number) {
  if (!inv.isActive) return { label: "已停用", variant: "muted" as const };
  if (inv.expiresAt && inv.expiresAt < now) return { label: "已过期", variant: "danger" as const };
  if (inv.usedCount >= inv.maxUses) return { label: "已用尽", variant: "amber" as const };
  return { label: "有效", variant: "success" as const };
}

/* ---------------- Panel ---------------- */

export function InvitesPanel() {
  const [items, setItems] = React.useState<InviteCodeDTO[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [createOpen, setCreateOpen] = React.useState(false);
  const [deleteTarget, setDeleteTarget] = React.useState<InviteCodeDTO | null>(null);
  const [pending, setPending] = React.useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = React.useState<string | null>(null);
  const [now, setNow] = React.useState(() => Date.now());

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api<AdminInvitesListResponse>("/api/admin/invites");
      setItems(res.items);
      setNow(Date.now());
    } catch (err) {
      setError(errorMessage(err, "加载邀请码失败"));
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  const toggleActive = async (inv: InviteCodeDTO, next: boolean) => {
    setPending((p) => ({ ...p, [inv.id]: true }));
    try {
      const res = await api<{ invite: InviteCodeDTO | null }>(`/api/admin/invites/${inv.id}`, {
        method: "PATCH",
        json: { isActive: next } satisfies AdminUpdateInviteRequest,
      });
      if (res.invite) {
        const updated = res.invite;
        setItems((list) => list?.map((x) => (x.id === inv.id ? updated : x)) ?? null);
      }
      toast.success(next ? `已启用 ${inv.code}` : `已停用 ${inv.code}`);
    } catch (err) {
      toast.error(errorMessage(err, "更新失败"));
    } finally {
      setPending((p) => ({ ...p, [inv.id]: false }));
    }
  };

  const doDelete = async () => {
    if (!deleteTarget) return;
    try {
      await api(`/api/admin/invites/${deleteTarget.id}`, { method: "DELETE" });
      setItems((list) => list?.filter((x) => x.id !== deleteTarget.id) ?? null);
      toast.success(`已删除邀请码 ${deleteTarget.code}`);
    } catch (err) {
      toast.error(errorMessage(err, "删除失败"));
      throw err;
    }
  };

  const handleCopy = async (inv: InviteCodeDTO, kind: "code" | "link") => {
    const text =
      kind === "code"
        ? inv.code
        : `${window.location.origin}/register?code=${encodeURIComponent(inv.code)}`;
    const ok = await copyText(text);
    if (!ok) {
      toast.error("复制失败，请手动复制");
      return;
    }
    const key = `${inv.id}:${kind}`;
    setCopiedId(key);
    setTimeout(() => setCopiedId((k) => (k === key ? null : k)), 1500);
    toast.success(kind === "code" ? "已复制邀请码" : "已复制注册邀请链接");
  };

  return (
    <div>
      <PanelHeader
        title="邀请码"
        description="生成、启用或作废邀请码，支持一键复制注册链接。"
        actions={
          <>
            <Button size="sm" variant="ghost" onClick={load} disabled={loading}>
              <RefreshCw className={cn(loading && "animate-spin")} />
              刷新
            </Button>
            <Button size="sm" variant="primary" onClick={() => setCreateOpen(true)}>
              <Plus />
              生成邀请码
            </Button>
          </>
        }
      />

      {error ? (
        <PanelError message={error} onRetry={load} />
      ) : (
        <Card className="overflow-hidden">
          {!items ? (
            <div className="flex flex-col gap-2 p-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-14" />
              ))}
            </div>
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
              <div className="flex size-11 items-center justify-center rounded-2xl border border-white/[0.08] bg-white/[0.04] text-muted">
                <Ticket className="size-5" />
              </div>
              <p className="text-sm text-muted">还没有邀请码，点击右上角即可生成。</p>
              <Button size="sm" variant="secondary" onClick={() => setCreateOpen(true)}>
                <Plus />
                生成第一个邀请码
              </Button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] text-left text-sm">
                <thead>
                  <tr className="border-b border-white/[0.06] text-[11px] font-medium tracking-wider text-subtle uppercase">
                    <th className="px-5 py-3 font-medium">邀请码</th>
                    <th className="px-3 py-3 font-medium">状态</th>
                    <th className="px-3 py-3 font-medium">使用次数</th>
                    <th className="px-3 py-3 font-medium">有效期</th>
                    <th className="px-3 py-3 font-medium">备注</th>
                    <th className="px-3 py-3 font-medium">启用</th>
                    <th className="px-5 py-3 text-right font-medium">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {items.map((inv) => {
                    const st = inviteStatus(inv, now);
                    const busy = !!pending[inv.id];
                    const codeCopied = copiedId === `${inv.id}:code`;
                    const linkCopied = copiedId === `${inv.id}:link`;
                    return (
                      <tr key={inv.id} className="transition-colors hover:bg-white/[0.02]">
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-2">
                            <code className="rounded-md border border-white/[0.08] bg-white/[0.04] px-2 py-1 font-mono text-xs text-ivory">
                              {inv.code}
                            </code>
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              title="复制邀请码"
                              aria-label={`复制邀请码 ${inv.code}`}
                              onClick={() => handleCopy(inv, "code")}
                            >
                              {codeCopied ? <Check className="text-emerald-300" /> : <Copy />}
                            </Button>
                          </div>
                        </td>
                        <td className="px-3 py-3.5">
                          <Badge variant={st.variant} size="sm">
                            {st.label}
                          </Badge>
                        </td>
                        <td className="px-3 py-3.5 tabular-nums text-ivory/85">
                          {inv.usedCount} / {inv.maxUses}
                        </td>
                        <td className="px-3 py-3.5 text-xs text-muted">
                          {inv.expiresAt ? formatDate(inv.expiresAt, true) : "永不过期"}
                        </td>
                        <td className="max-w-[200px] truncate px-3 py-3.5 text-xs text-muted">
                          {inv.note || <span className="text-subtle">—</span>}
                          {inv.createdByUsername && (
                            <div className="text-[10.5px] text-subtle">
                              由 @{inv.createdByUsername} 创建
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-3.5">
                          <Switch
                            checked={inv.isActive}
                            disabled={busy}
                            aria-label={`启用邀请码 ${inv.code}`}
                            onCheckedChange={(v) => toggleActive(inv, v)}
                          />
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <div className="inline-flex items-center gap-1">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => handleCopy(inv, "link")}
                            >
                              {linkCopied ? <Check className="text-emerald-300" /> : <Link2 />}
                              复制链接
                            </Button>
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              aria-label={`删除邀请码 ${inv.code}`}
                              className="text-muted hover:bg-red-500/10 hover:text-red-300"
                              onClick={() => setDeleteTarget(inv)}
                            >
                              <Trash2 />
                            </Button>
                          </div>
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

      <CreateInviteDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={(inv) => setItems((list) => (list ? [inv, ...list] : [inv]))}
      />
      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title={`删除邀请码 ${deleteTarget?.code ?? ""}？`}
        description="删除后该邀请码与对应邀请链接将立即失效。"
        confirmLabel="删除邀请码"
        onConfirm={doDelete}
      />
    </div>
  );
}
