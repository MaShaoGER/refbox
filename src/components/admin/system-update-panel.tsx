"use client";

import * as React from "react";
import { Download, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { UpdateSelection, UpdateStatus } from "@/lib/system-update";

const endpoint = "/api/admin/system-update";
const statusLabels = {
  queued: "等待执行", running: "更新中", succeeded: "更新成功", failed: "更新失败",
  rolled_back: "已回滚", attention: "需要检查宿主机",
} satisfies Record<UpdateStatus["history"][number]["status"], string>;
const phases: Record<string, string> = {
  preflight: "预检", pull: "下载镜像", backup: "备份", switch: "切换", health: "健康检查",
};

function commitLabel(value: string | null) {
  return value?.slice(0, 12) ?? "待核对";
}

function dateLabel(value: string) {
  return new Date(value).toLocaleString("zh-CN", { hour12: false });
}

async function updateRequest(options: RequestInit) {
  const response = await fetch(endpoint, { cache: "no-store", ...options });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload) throw new Error(payload?.error || "暂时无法连接更新服务。");
  return payload;
}

export function SystemUpdatePanel() {
  const [state, setState] = React.useState<UpdateStatus | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [confirm, setConfirm] = React.useState<UpdateSelection | null>(null);
  const [submittedId, setSubmittedId] = React.useState<string | null>(null);
  const readController = React.useRef<AbortController | null>(null);
  const history = state?.history ?? [];
  const activeRecord = history.find((record) => record.status === "queued" || record.status === "running");
  const pendingRead = submittedId !== null && !history.some((record) => record.id === submittedId);
  const active = Boolean(activeRecord || pendingRead);
  const candidate = state?.candidate;

  const refresh = React.useCallback(async () => {
    readController.current?.abort();
    const controller = new AbortController();
    readController.current = controller;
    setLoading(true);
    try {
      const payload: UpdateStatus = await updateRequest({ signal: controller.signal });
      if (!controller.signal.aborted) {
        setState(payload);
        setError(null);
      }
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "无法查询更新状态。");
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void refresh();
    return () => readController.current?.abort();
  }, [refresh]);

  React.useEffect(() => {
    if (!active || loading) return;
    const timer = window.setTimeout(() => void refresh(), 5000);
    return () => window.clearTimeout(timer);
  }, [active, loading, refresh]);

  async function accept(selection: UpdateSelection) {
    try {
      const { id } = await updateRequest({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ from: selection.from, commit: selection.commit, image: selection.image }),
      });
      setSubmittedId(id);
      toast.success("已接受更新");
      void refresh();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "无法接受更新。");
      void refresh();
      throw cause;
    }
  }

  return (
    <div className="max-w-4xl space-y-7">
      <section aria-labelledby="system-update-title" className="border border-line bg-g1">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
          <h2 id="system-update-title" className="text-base font-semibold">系统更新</h2>
          <Button variant="ghost" size="sm" onClick={() => void refresh()} disabled={loading}>
            <RefreshCw className="size-3.5" /> 刷新
          </Button>
        </div>
        <div className="space-y-4 p-5" aria-live="polite">
          {state?.enabled && (
            <p className="text-sm text-muted">当前版本 <span className="ml-1 font-mono text-fg">{commitLabel(state.current)}</span></p>
          )}
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          {!state && loading && !error && <p className="text-sm text-muted">正在查询版本…</p>}
          {state?.enabled === false && <p className="text-sm text-muted">此实例尚未接入 VPS 更新器。</p>}
          {state?.notice && <p className="text-sm text-muted">{state.notice}</p>}
          {active && <p className="text-sm text-accent">
            {activeRecord ? `正在更新 · ${phases[activeRecord.phase] ?? statusLabels[activeRecord.status]}` : "等待 VPS 接收更新任务…"}
          </p>}
          {state?.enabled && !state.notice && !candidate && !active && !error && (
            <p className="text-sm text-muted">当前没有可用更新。</p>
          )}
          {candidate && !active && (
            <div className="space-y-4 border-t border-line pt-4">
              <div>
                <p className="font-medium text-fg">有可用更新 <span className="ml-1 font-mono text-sm text-accent">{commitLabel(candidate.commit)}</span></p>
                <p className="mt-1 text-xs text-muted">{dateLabel(candidate.publishedAt)}</p>
              </div>
              {candidate.notes && <p className="max-h-48 overflow-auto whitespace-pre-wrap break-words text-sm text-muted">{candidate.notes}</p>}
              {candidate.blocked && <p className="text-sm text-danger">{candidate.blocked}</p>}
              <Button variant="accent" onClick={() => setConfirm(candidate)} disabled={Boolean(candidate.blocked || error || loading)}>
                <Download className="size-4" /> 接受更新
              </Button>
            </div>
          )}
        </div>
      </section>
      <section aria-labelledby="system-update-history">
        <h2 id="system-update-history" className="mb-3 text-base font-semibold">更新记录</h2>
        {!history.length && <p className="border border-line px-5 py-4 text-sm text-muted">暂无更新记录。</p>}
        <ul className="divide-y divide-line border-line empty:hidden [&:not(:empty)]:border">
          {history.map((record) => (
            <li key={record.id} className="space-y-2 px-5 py-4 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <span className="font-medium text-fg">{statusLabels[record.status]}</span>
                <time dateTime={record.startedAt} className="text-xs text-muted">{dateLabel(record.startedAt)}</time>
              </div>
              <p className="break-words text-muted"><span className="font-mono">{commitLabel(record.from)} → {commitLabel(record.target)}</span><span className="ml-3">{record.actor.split(" (")[0]}</span></p>
              {record.finishedAt && <p className="text-xs text-muted">{dateLabel(record.finishedAt)} 完成 · 运行版本 {commitLabel(record.current)}{record.backup && " · 已备份 SQLite"}</p>}
              {record.detail && <p className="text-sm text-danger">{phases[record.phase] ?? record.phase} · {record.detail}</p>}
            </li>
          ))}
        </ul>
      </section>
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(open) => !open && setConfirm(null)}
        title="接受更新"
        description={confirm ? `将版本 ${commitLabel(confirm.from)} 更新到 ${commitLabel(confirm.commit)}。切换容器时服务会短暂中断。` : undefined}
        confirmLabel="确认更新"
        cancelLabel="稍后处理"
        onConfirm={() => { if (confirm) return accept(confirm); }}
      />
    </div>
  );
}
