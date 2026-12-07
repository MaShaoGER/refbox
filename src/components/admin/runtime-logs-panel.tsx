"use client";

import * as React from "react";
import {
  Activity,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileSearch,
  RefreshCw,
  Search,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import { api, errorMessage } from "@/hooks/api";
import { formatDate, formatRelative } from "@/components/labels";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PanelError, PanelHeader } from "./shared";
import type {
  ApiCallLogDTO,
  AuditLogDTO,
  BackgroundTaskDTO,
  BackgroundTaskKind,
  RuntimeLogsListResponse,
} from "@/types/api";

type LogTab = "api" | "tasks" | "audit";
type TimeWindow = "ALL" | "1H" | "24H" | "7D";

const TIME_WINDOW_MS: Record<Exclude<TimeWindow, "ALL">, number> = {
  "1H": 60 * 60 * 1000,
  "24H": 24 * 60 * 60 * 1000,
  "7D": 7 * 24 * 60 * 60 * 1000,
};

const TASK_KIND_LABEL: Record<BackgroundTaskKind, string> = {
  STORAGE_SYNC: "存储同步",
  STORAGE_BACKFILL: "补写打标",
  STORAGE_IMPORT: "目录导入",
  STORAGE_ORPHANS: "孤立清理",
  AI_GENERATE: "AI 生图",
  AI_EDIT: "AI 改图",
  AI_BATCH_GENERATE: "批量分镜生图",
};

function taskStatusBadge(status: BackgroundTaskDTO["status"]) {
  switch (status) {
    case "SUCCEEDED":
      return <Badge size="sm" variant="success">成功</Badge>;
    case "FAILED":
      return <Badge size="sm" variant="danger">失败</Badge>;
    case "RUNNING":
      return <Badge size="sm" variant="amber">执行中</Badge>;
    case "PENDING":
      return <Badge size="sm" variant="info">排队中</Badge>;
    default:
      return <Badge size="sm" variant="muted">已取消</Badge>;
  }
}

function httpStatusBadge(code: number) {
  if (code >= 500) return <Badge size="sm" variant="danger">{code}</Badge>;
  if (code >= 400) return <Badge size="sm" variant="amber">{code}</Badge>;
  return <Badge size="sm" variant="success">{code}</Badge>;
}

export function RuntimeLogsPanel() {
  const [activeTab, setActiveTab] = React.useState<LogTab>("api");
  const [timeWindow, setTimeWindow] = React.useState<TimeWindow>("24H");
  const [queryInput, setQueryInput] = React.useState("");
  const [appliedQuery, setAppliedQuery] = React.useState("");

  // Per-tab filters & pagination
  const [apiStatusGroup, setApiStatusGroup] = React.useState("ALL");
  const [apiPathPrefix, setApiPathPrefix] = React.useState("ALL");
  const [taskKind, setTaskKind] = React.useState("ALL");
  const [taskStatus, setTaskStatus] = React.useState("ALL");
  const [auditAction, setAuditAction] = React.useState("ALL");
  const [page, setPage] = React.useState(1);

  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [apiLogs, setApiLogs] = React.useState<RuntimeLogsListResponse<ApiCallLogDTO> | null>(null);
  const [taskLogs, setTaskLogs] = React.useState<RuntimeLogsListResponse<BackgroundTaskDTO> | null>(null);
  const [auditLogs, setAuditLogs] = React.useState<RuntimeLogsListResponse<AuditLogDTO> | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("pageSize", "20");
      if (timeWindow !== "ALL") {
        params.set("from", String(Date.now() - TIME_WINDOW_MS[timeWindow]));
      }
      if (appliedQuery.trim()) {
        params.set("q", appliedQuery.trim());
      }

      if (activeTab === "api") {
        if (apiStatusGroup !== "ALL") params.set("statusGroup", apiStatusGroup);
        if (apiPathPrefix !== "ALL") params.set("pathPrefix", apiPathPrefix);
        const res = await api<RuntimeLogsListResponse<ApiCallLogDTO>>(
          `/api/admin/logs/api-calls?${params.toString()}`
        );
        setApiLogs(res);
      } else if (activeTab === "tasks") {
        if (taskKind !== "ALL") params.set("kind", taskKind);
        if (taskStatus !== "ALL") params.set("status", taskStatus);
        const res = await api<RuntimeLogsListResponse<BackgroundTaskDTO>>(
          `/api/admin/logs/tasks?${params.toString()}`
        );
        setTaskLogs(res);
      } else {
        if (auditAction !== "ALL") params.set("action", auditAction);
        const res = await api<RuntimeLogsListResponse<AuditLogDTO>>(
          `/api/admin/logs/audit?${params.toString()}`
        );
        setAuditLogs(res);
      }
    } catch (err) {
      setError(errorMessage(err, "加载运行日志失败"));
    } finally {
      setLoading(false);
    }
  }, [
    activeTab,
    page,
    timeWindow,
    appliedQuery,
    apiStatusGroup,
    apiPathPrefix,
    taskKind,
    taskStatus,
    auditAction,
  ]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const jumpToTask = (idOrReqId: string) => {
    setQueryInput(idOrReqId);
    setAppliedQuery(idOrReqId);
    setTimeWindow("ALL");
    setTaskKind("ALL");
    setTaskStatus("ALL");
    setPage(1);
    setActiveTab("tasks");
  };

  const currentData =
    activeTab === "api" ? apiLogs : activeTab === "tasks" ? taskLogs : auditLogs;

  return (
    <div>
      <PanelHeader
        title="运行日志与任务审计"
        description="统一查询外部 /api/v1/* 接口调用、后台异步任务执行阶段与管理审计记录（敏感凭证已脱敏）。"
        actions={
          <Button size="sm" variant="ghost" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={loading ? "animate-spin" : undefined} />
            刷新
          </Button>
        }
      />

      <Tabs
        value={activeTab}
        onValueChange={(v) => {
          setActiveTab(v as LogTab);
          setPage(1);
        }}
      >
        <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <TabsList>
            <TabsTrigger value="api">
              <Terminal className="mr-1.5 size-3.5" />
              API 调用
            </TabsTrigger>
            <TabsTrigger value="tasks">
              <Activity className="mr-1.5 size-3.5" />
              后台任务
            </TabsTrigger>
            <TabsTrigger value="audit">
              <ShieldCheck className="mr-1.5 size-3.5" />
              审计日志
            </TabsTrigger>
          </TabsList>

          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              setPage(1);
              setAppliedQuery(queryInput);
            }}
          >
            <Select
              value={timeWindow}
              onValueChange={(v) => {
                setTimeWindow(v as TimeWindow);
                setPage(1);
              }}
            >
              <SelectTrigger className="w-[116px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="1H">最近 1 小时</SelectItem>
                <SelectItem value="24H">最近 24 小时</SelectItem>
                <SelectItem value="7D">最近 7 天</SelectItem>
                <SelectItem value="ALL">全部时间</SelectItem>
              </SelectContent>
            </Select>

            {activeTab === "api" && (
              <>
                <Select
                  value={apiPathPrefix}
                  onValueChange={(v) => {
                    setApiPathPrefix(v);
                    setPage(1);
                  }}
                >
                  <SelectTrigger className="w-[136px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">全部接口</SelectItem>
                    <SelectItem value="/api/v1/ai">AI 生图/辅助</SelectItem>
                    <SelectItem value="/api/v1/prompts">参考卡片</SelectItem>
                    <SelectItem value="/api/v1/media">媒体上传</SelectItem>
                    <SelectItem value="/api/v1/batch">批量队列</SelectItem>
                    <SelectItem value="/api/v1/storage">存储导入</SelectItem>
                  </SelectContent>
                </Select>
                <Select
                  value={apiStatusGroup}
                  onValueChange={(v) => {
                    setApiStatusGroup(v);
                    setPage(1);
                  }}
                >
                  <SelectTrigger className="w-[110px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">全部状态</SelectItem>
                    <SelectItem value="2xx">2xx 成功</SelectItem>
                    <SelectItem value="4xx">4xx 拒绝</SelectItem>
                    <SelectItem value="5xx">5xx 错误</SelectItem>
                    <SelectItem value="ERROR">全部异常</SelectItem>
                  </SelectContent>
                </Select>
              </>
            )}

            {activeTab === "tasks" && (
              <>
                <Select
                  value={taskKind}
                  onValueChange={(v) => {
                    setTaskKind(v);
                    setPage(1);
                  }}
                >
                  <SelectTrigger className="w-[132px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">全部任务</SelectItem>
                    <SelectItem value="AI_GENERATE">AI 生图</SelectItem>
                    <SelectItem value="AI_EDIT">AI 改图</SelectItem>
                    <SelectItem value="AI_BATCH_GENERATE">批量分镜生图</SelectItem>
                    <SelectItem value="STORAGE_SYNC">存储同步</SelectItem>
                    <SelectItem value="STORAGE_BACKFILL">补写打标</SelectItem>
                    <SelectItem value="STORAGE_IMPORT">目录导入</SelectItem>
                    <SelectItem value="STORAGE_ORPHANS">孤立清理</SelectItem>
                  </SelectContent>
                </Select>
                <Select
                  value={taskStatus}
                  onValueChange={(v) => {
                    setTaskStatus(v);
                    setPage(1);
                  }}
                >
                  <SelectTrigger className="w-[112px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">全部结果</SelectItem>
                    <SelectItem value="RUNNING">执行中</SelectItem>
                    <SelectItem value="SUCCEEDED">成功</SelectItem>
                    <SelectItem value="FAILED">失败</SelectItem>
                  </SelectContent>
                </Select>
              </>
            )}

            {activeTab === "audit" && (
              <Select
                value={auditAction}
                onValueChange={(v) => {
                  setAuditAction(v);
                  setPage(1);
                }}
              >
                <SelectTrigger className="w-[136px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">全部动作</SelectItem>
                  <SelectItem value="ai.">AI 调用</SelectItem>
                  <SelectItem value="admin.storage">存储运维</SelectItem>
                  <SelectItem value="v1.">API 写入</SelectItem>
                  <SelectItem value="auth.">登录认证</SelectItem>
                </SelectContent>
              </Select>
            )}

            <div className="relative flex items-center gap-1.5">
              <Input
                value={queryInput}
                onChange={(e) => setQueryInput(e.target.value)}
                placeholder="精确查 requestId / taskId / jobId"
                className="w-56 font-mono text-xs"
              />
              <Button type="submit" size="sm" variant="secondary">
                <Search className="size-3.5" />
                查询
              </Button>
            </div>
          </form>
        </div>

        {error ? (
          <PanelError message={error} onRetry={load} />
        ) : (
          <>
            <TabsContent value="api">
              <Card className="overflow-x-auto p-0">
                {loading && !apiLogs ? (
                  <div className="space-y-2 p-4">
                    <Skeleton className="h-9 rounded-none" />
                    <Skeleton className="h-9 rounded-none" />
                    <Skeleton className="h-9 rounded-none" />
                  </div>
                ) : !apiLogs || apiLogs.items.length === 0 ? (
                  <div className="flex flex-col items-center gap-2 py-14 text-xs text-muted">
                    <FileSearch className="size-5 text-subtle" />
                    暂无符合条件的 API 调用记录
                  </div>
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-line bg-g1 text-[11px] text-muted">
                      <tr>
                        <th className="px-3 py-2.5 font-medium">时间</th>
                        <th className="px-3 py-2.5 font-medium">调用方 / 令牌</th>
                        <th className="px-3 py-2.5 font-medium">接口</th>
                        <th className="px-3 py-2.5 font-medium">受理状态</th>
                        <th className="px-3 py-2.5 font-medium">耗时</th>
                        <th className="px-3 py-2.5 font-medium">Request / 关联任务</th>
                        <th className="px-3 py-2.5 font-medium">摘要</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {apiLogs.items.map((item) => {
                        const targetTaskQuery = item.relatedTaskId || item.relatedJobId;
                        return (
                          <tr key={item.id} className="hover:bg-g1/60">
                            <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] text-muted" title={formatDate(item.createdAt)}>
                              {formatRelative(item.createdAt)}
                            </td>
                            <td className="max-w-[140px] truncate px-3 py-2.5 text-fg">
                              {item.callerName || item.actorName || "匿名"}
                            </td>
                            <td className="px-3 py-2.5 font-mono text-[11px] text-fg">
                              <span className="mr-1.5 text-accent">{item.method}</span>
                              {item.path}
                            </td>
                            <td className="px-3 py-2.5">{httpStatusBadge(item.statusCode)}</td>
                            <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] tabular-nums text-muted">
                              {item.durationMs}ms
                            </td>
                            <td className="px-3 py-2.5 font-mono text-[11px]">
                              <div className="max-w-[160px] truncate text-subtle" title={item.requestId}>
                                req: {item.requestId}
                              </div>
                              {targetTaskQuery && (
                                <button
                                  type="button"
                                  onClick={() => jumpToTask(targetTaskQuery)}
                                  className="mt-0.5 inline-flex items-center gap-1 text-accent hover:underline"
                                >
                                  查看任务
                                  <ExternalLink className="size-3" />
                                </button>
                              )}
                            </td>
                            <td className="max-w-[240px] truncate px-3 py-2.5 text-muted" title={item.errorSummary ?? ""}>
                              {item.errorSummary ? (
                                <span className="text-red-300">
                                  {item.errorCode ? `[${item.errorCode}] ` : ""}
                                  {item.errorSummary}
                                </span>
                              ) : (
                                "—"
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </Card>
            </TabsContent>

            <TabsContent value="tasks">
              <Card className="overflow-x-auto p-0">
                {loading && !taskLogs ? (
                  <div className="space-y-2 p-4">
                    <Skeleton className="h-9 rounded-none" />
                    <Skeleton className="h-9 rounded-none" />
                  </div>
                ) : !taskLogs || taskLogs.items.length === 0 ? (
                  <div className="flex flex-col items-center gap-2 py-14 text-xs text-muted">
                    <FileSearch className="size-5 text-subtle" />
                    暂无符合条件的后台任务记录
                  </div>
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-line bg-g1 text-[11px] text-muted">
                      <tr>
                        <th className="px-3 py-2.5 font-medium">时间</th>
                        <th className="px-3 py-2.5 font-medium">类型 / 触发人</th>
                        <th className="px-3 py-2.5 font-medium">结果 / 阶段</th>
                        <th className="px-3 py-2.5 font-medium">进度</th>
                        <th className="px-3 py-2.5 font-medium">Task / Request / Job ID</th>
                        <th className="px-3 py-2.5 font-medium">失败阶段与原因</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {taskLogs.items.map((task) => (
                        <tr key={task.id} className="hover:bg-g1/60">
                          <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] text-muted" title={formatDate(task.createdAt)}>
                            {formatRelative(task.createdAt)}
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="font-medium text-fg">
                              {TASK_KIND_LABEL[task.kind] ?? task.kind}
                            </div>
                            <div className="text-[11px] text-subtle">{task.actorName ?? "系统"}</div>
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="flex items-center gap-1.5">
                              {taskStatusBadge(task.status)}
                              <span className="font-mono text-[11px] text-muted">{task.stage}</span>
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] tabular-nums text-muted">
                            {task.processedItems}/{task.totalItems}
                            <span className="ml-1.5 text-subtle">
                              (✓{task.succeededItems} ✗{task.failedItems})
                            </span>
                          </td>
                          <td className="px-3 py-2.5 font-mono text-[11px] text-subtle">
                            <div className="max-w-[180px] truncate" title={task.id}>task: {task.id}</div>
                            {task.requestId && (
                              <div className="max-w-[180px] truncate" title={task.requestId}>req: {task.requestId}</div>
                            )}
                            {task.relatedJobId && (
                              <div className="max-w-[180px] truncate" title={task.relatedJobId}>job: {task.relatedJobId}</div>
                            )}
                          </td>
                          <td className="max-w-[260px] px-3 py-2.5 text-muted">
                            {task.errorMessage ? (
                              <div className="text-red-300">
                                {task.errorStage && (
                                  <span className="mr-1 font-mono text-[10px] uppercase">
                                    [{task.errorStage}]
                                  </span>
                                )}
                                <span className="break-words">{task.errorMessage}</span>
                              </div>
                            ) : (
                              <span className="truncate font-mono text-[11px]">
                                {task.logs.at(-1)?.message ?? "—"}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </Card>
            </TabsContent>

            <TabsContent value="audit">
              <Card className="overflow-x-auto p-0">
                {loading && !auditLogs ? (
                  <div className="space-y-2 p-4">
                    <Skeleton className="h-9 rounded-none" />
                    <Skeleton className="h-9 rounded-none" />
                  </div>
                ) : !auditLogs || auditLogs.items.length === 0 ? (
                  <div className="flex flex-col items-center gap-2 py-14 text-xs text-muted">
                    <FileSearch className="size-5 text-subtle" />
                    暂无符合条件的审计日志
                  </div>
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-line bg-g1 text-[11px] text-muted">
                      <tr>
                        <th className="px-3 py-2.5 font-medium">时间</th>
                        <th className="px-3 py-2.5 font-medium">操作者</th>
                        <th className="px-3 py-2.5 font-medium">动作</th>
                        <th className="px-3 py-2.5 font-medium">目标</th>
                        <th className="px-3 py-2.5 font-medium">IP</th>
                        <th className="px-3 py-2.5 font-medium">摘要</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {auditLogs.items.map((log) => (
                        <tr key={log.id} className="hover:bg-g1/60">
                          <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] text-muted" title={formatDate(log.createdAt)}>
                            {formatRelative(log.createdAt)}
                          </td>
                          <td className="px-3 py-2.5 text-fg">
                            {log.actorDisplayName || log.actorUsername || "系统"}
                          </td>
                          <td className="px-3 py-2.5 font-mono text-[11px] text-accent">{log.action}</td>
                          <td className="px-3 py-2.5 font-mono text-[11px] text-muted">
                            {log.targetType ? `${log.targetType}: ` : ""}
                            {log.targetId ?? "—"}
                          </td>
                          <td className="px-3 py-2.5 font-mono text-[11px] text-subtle">
                            {log.ipAddress ?? "—"}
                          </td>
                          <td className="max-w-[260px] truncate px-3 py-2.5 font-mono text-[11px] text-muted">
                            {log.detail ? JSON.stringify(log.detail) : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </Card>
            </TabsContent>

            {currentData && currentData.totalPages > 1 && (
              <div className="mt-4 flex items-center justify-between text-xs text-muted">
                <span className="font-mono tabular-nums">
                  第 {currentData.page} / {currentData.totalPages} 页 · 共 {currentData.total} 条
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    <ChevronLeft className="size-3.5" />
                    上一页
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={page >= currentData.totalPages}
                    onClick={() => setPage((p) => Math.min(currentData.totalPages, p + 1))}
                  >
                    下一页
                    <ChevronRight className="size-3.5" />
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </Tabs>
    </div>
  );
}
