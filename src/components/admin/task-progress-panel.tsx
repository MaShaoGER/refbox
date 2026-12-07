"use client";

import * as React from "react";
import {
  Activity,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  X,
  XCircle,
} from "lucide-react";
import { api } from "@/hooks/api";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatRelative } from "@/components/labels";
import type { BackgroundTaskDTO, BackgroundTaskKind, BackgroundTaskListResponse } from "@/types/api";

const KIND_LABELS: Record<BackgroundTaskKind, string> = {
  STORAGE_SYNC: "存储源同步",
  STORAGE_BACKFILL: "补写 .refbox.json",
  STORAGE_IMPORT: "存储目录批量导入",
  STORAGE_ORPHANS: "孤立媒体清理",
  AI_GENERATE: "AI 生图",
  AI_EDIT: "AI 改图",
  AI_BATCH_GENERATE: "批量分镜生图",
};

const STAGE_LABELS: Record<string, string> = {
  QUEUED: "排队中",
  INIT: "初始化",
  RUNNING: "执行中",
  SCANNING: "扫描远端目录",
  MATCHING: "匹配数据库记录",
  PROCESSING: "逐文件处理中",
  WRITING: "写入伴生元数据",
  CLEANING: "清理孤立资产",
  CLEANING_THUMBS: "清理缩略图缓存",
  FINALIZING: "汇总结果",
  DONE: "已完成",
  FAILED: "已失败",
  VALIDATING: "校验参数",
  CALLING_UPSTREAM: "调用上游模型",
  SAVING_RESULT: "保存生成结果",
};

function isTerminal(status: BackgroundTaskDTO["status"]) {
  return status === "SUCCEEDED" || status === "FAILED" || status === "CANCELLED";
}

function TaskProgressRow({
  task,
  onUpdate,
  onFinished,
  onDismiss,
}: {
  task: BackgroundTaskDTO;
  onUpdate: (next: BackgroundTaskDTO) => void;
  onFinished?: (done: BackgroundTaskDTO) => void;
  onDismiss?: (id: string) => void;
}) {
  const [logsOpen, setLogsOpen] = React.useState(false);
  const finishedNotifiedRef = React.useRef(isTerminal(task.status));

  React.useEffect(() => {
    if (isTerminal(task.status)) {
      if (!finishedNotifiedRef.current) {
        finishedNotifiedRef.current = true;
        onFinished?.(task);
      }
      return;
    }

    let closed = false;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let es: EventSource | null = null;

    const handleTaskUpdate = (next: BackgroundTaskDTO) => {
      if (closed) return;
      onUpdate(next);
      if (isTerminal(next.status) && !finishedNotifiedRef.current) {
        finishedNotifiedRef.current = true;
        onFinished?.(next);
      }
    };

    const startPolling = () => {
      if (pollTimer || closed) return;
      pollTimer = setInterval(async () => {
        try {
          const res = await api<{ task: BackgroundTaskDTO }>(
            `/api/admin/tasks/${encodeURIComponent(task.id)}`
          );
          handleTaskUpdate(res.task);
          if (isTerminal(res.task.status) && pollTimer) {
            clearInterval(pollTimer);
            pollTimer = null;
          }
        } catch {
          // ignore transient poll error
        }
      }, 1500);
    };

    if (typeof EventSource !== "undefined") {
      es = new EventSource(`/api/admin/tasks/${encodeURIComponent(task.id)}/stream`);
      es.addEventListener("task", (event) => {
        try {
          const data = JSON.parse((event as MessageEvent<string>).data) as BackgroundTaskDTO;
          handleTaskUpdate(data);
          if (isTerminal(data.status)) {
            es?.close();
          }
        } catch {
          // ignore malformed payload
        }
      });
      es.onerror = () => {
        es?.close();
        es = null;
        startPolling();
      };
    } else {
      startPolling();
    }

    return () => {
      closed = true;
      es?.close();
      if (pollTimer) clearInterval(pollTimer);
    };
  }, [task.id, task.status, onUpdate, onFinished]);

  const terminal = isTerminal(task.status);
  const ratio =
    task.totalItems > 0
      ? Math.min(1, Math.max(0, task.processedItems / task.totalItems))
      : task.status === "SUCCEEDED"
        ? 1
        : 0;
  const percent = Math.round(ratio * 100);

  return (
    <div className="border border-line bg-g0 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {task.status === "SUCCEEDED" ? (
            <CheckCircle2 className="size-4 shrink-0 text-emerald-300" />
          ) : task.status === "FAILED" ? (
            <XCircle className="size-4 shrink-0 text-red-300" />
          ) : (
            <Loader2 className="size-4 shrink-0 animate-spin text-accent" />
          )}
          <span className="text-xs font-semibold text-fg">
            {KIND_LABELS[task.kind] ?? task.kind}
          </span>
          <Badge
            size="sm"
            variant={
              task.status === "SUCCEEDED"
                ? "success"
                : task.status === "FAILED"
                  ? "danger"
                  : "amber"
            }
          >
            {STAGE_LABELS[task.stage] ?? task.stage}
          </Badge>
          {task.totalItems > 0 && (
            <span className="font-mono text-[11px] tabular-nums text-muted">
              {task.processedItems}/{task.totalItems} ({percent}%)
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 text-[11px] text-subtle">
          <span className="font-mono">{formatRelative(task.updatedAt)}</span>
          {task.logs.length > 0 && (
            <button
              type="button"
              onClick={() => setLogsOpen((v) => !v)}
              className="inline-flex items-center gap-1 border border-line bg-g1 px-2 py-0.5 text-[11px] text-muted hover:text-fg"
            >
              日志 ({task.logs.length})
              {logsOpen ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />}
            </button>
          )}
          {terminal && onDismiss && (
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label="关闭任务记录"
              onClick={() => onDismiss(task.id)}
              className="size-6"
            >
              <X className="size-3.5" />
            </Button>
          )}
        </div>
      </div>

      {/* Progress bar (GPU transform scaleX) */}
      <div className="mt-2.5 h-1.5 w-full overflow-hidden bg-g2">
        <div
          className={cn(
            "h-full w-full origin-left transition-transform duration-300 ease-[var(--ease-out-expo)]",
            task.status === "FAILED"
              ? "bg-red-400"
              : task.status === "SUCCEEDED"
                ? "bg-emerald-400"
                : "bg-accent"
          )}
          style={{
            transform: `scaleX(${
              task.totalItems > 0 ? Math.max(0.03, ratio) : terminal ? 1 : 0.25
            })`,
          }}
        />
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
        <span className="min-w-0 truncate font-mono">
          {task.currentItem
            ? `正在处理：${task.currentItem}`
            : task.errorMessage
              ? task.errorMessage
              : task.logs.at(-1)?.message ?? "等待更新…"}
        </span>
        <span className="shrink-0 font-mono tabular-nums">
          成功 {task.succeededItems} · 失败 {task.failedItems}
        </span>
      </div>

      {logsOpen && task.logs.length > 0 && (
        <div className="mt-2.5 max-h-36 overflow-y-auto border-t border-line pt-2 font-mono text-[11px] leading-relaxed text-muted">
          {task.logs.map((entry, idx) => (
            <div
              key={`${entry.at}-${idx}`}
              className={cn(
                "flex gap-2 py-0.5",
                entry.level === "error" && "text-red-300"
              )}
            >
              <span className="shrink-0 text-subtle">
                [{STAGE_LABELS[entry.stage] ?? entry.stage}]
              </span>
              <span className="break-all">{entry.message}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function TaskProgressPanel({
  kinds,
  trackedTasks,
  onTasksChange,
  onTaskFinished,
  className,
}: {
  kinds?: BackgroundTaskKind[];
  trackedTasks: BackgroundTaskDTO[];
  onTasksChange: React.Dispatch<React.SetStateAction<BackgroundTaskDTO[]>>;
  onTaskFinished?: (task: BackgroundTaskDTO) => void;
  className?: string;
}) {
  const kindsKey = kinds?.join(",") ?? "";

  React.useEffect(() => {
    let active = true;
    void api<BackgroundTaskListResponse>("/api/admin/tasks?activeOnly=1&pageSize=10")
      .then((res) => {
        if (!active) return;
        const filtered = kinds?.length
          ? res.items.filter((t) => kinds.includes(t.kind))
          : res.items;
        if (filtered.length === 0) return;
        onTasksChange((prev) => {
          const map = new Map(prev.map((t) => [t.id, t]));
          for (const item of filtered) {
            map.set(item.id, item);
          }
          return Array.from(map.values()).sort((a, b) => b.createdAt - a.createdAt);
        });
      })
      .catch(() => {
        // ignore initial background fetch errors
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kindsKey]);

  const handleUpdate = React.useCallback(
    (next: BackgroundTaskDTO) => {
      onTasksChange((prev) => {
        const exists = prev.some((t) => t.id === next.id);
        if (!exists) return [next, ...prev];
        return prev.map((t) => (t.id === next.id ? next : t));
      });
    },
    [onTasksChange]
  );

  const handleDismiss = React.useCallback(
    (id: string) => {
      onTasksChange((prev) => prev.filter((t) => t.id !== id));
    },
    [onTasksChange]
  );

  if (trackedTasks.length === 0) return null;

  return (
    <Card className={cn("mb-4 border-accent/35 bg-g1 p-4", className)}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-fg">
          <Activity className="size-4 text-accent" />
          <span>后台任务实时进度</span>
          <Badge size="sm" variant="amber">
            {trackedTasks.filter((t) => !isTerminal(t.status)).length} 运行中
          </Badge>
        </div>
        <span className="font-mono text-[11px] text-subtle">
          刷新页面或关闭弹窗后仍会保留进行中任务
        </span>
      </div>
      <div className="flex flex-col gap-2.5">
        {trackedTasks.map((task) => (
          <TaskProgressRow
            key={task.id}
            task={task}
            onUpdate={handleUpdate}
            onFinished={onTaskFinished}
            onDismiss={handleDismiss}
          />
        ))}
      </div>
    </Card>
  );
}
