"use client";

import * as React from "react";
import { CheckCircle2, FileCode2, Play, Search, AlertCircle } from "lucide-react";
import { toast } from "sonner";
import type {
  BackgroundTaskDTO,
  SidecarBackfillItemResult,
  SidecarBackfillRequest,
  SidecarBackfillResponse,
  StorageSourceDTO,
} from "@/types/api";
import { api, errorMessage } from "@/hooks/api";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Field, Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

function statusBadge(item: SidecarBackfillItemResult) {
  switch (item.status) {
    case "WRITTEN":
      return <Badge variant="success" size="sm">已写入</Badge>;
    case "NEED_BACKFILL":
      return <Badge variant="amber" size="sm">待补写</Badge>;
    case "OUTDATED_SIDECAR":
      return <Badge variant="amber" size="sm">待更新</Badge>;
    case "UP_TO_DATE":
      return <Badge variant="info" size="sm">已最新</Badge>;
    case "UNMATCHED":
      return <Badge variant="muted" size="sm">未匹配</Badge>;
    case "FAILED":
      return <Badge variant="danger" size="sm">失败</Badge>;
  }
}

export function SidecarBackfillDialog({
  open,
  onOpenChange,
  source,
  onTaskStarted,
  onCompleted,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  source: StorageSourceDTO | null;
  onTaskStarted?: (task: BackgroundTaskDTO) => void;
  onCompleted?: () => void;
}) {
  const [pathsRaw, setPathsRaw] = React.useState("/");
  const [recursive, setRecursive] = React.useState(true);
  const [matchBySha256, setMatchBySha256] = React.useState(true);
  const [crossSource, setCrossSource] = React.useState(false);
  const [overwriteExisting, setOverwriteExisting] = React.useState(false);
  const [busyMode, setBusyMode] = React.useState<"preview" | "execute" | null>(null);
  const [activeTask, setActiveTask] = React.useState<BackgroundTaskDTO | null>(null);
  const [result, setResult] = React.useState<SidecarBackfillResponse | null>(null);

  React.useEffect(() => {
    if (!open) return;
    setResult(null);
    setBusyMode(null);
    setActiveTask(null);
  }, [open, source?.id]);

  React.useEffect(() => {
    if (!activeTask) return;
    if (activeTask.status === "SUCCEEDED" || activeTask.status === "FAILED" || activeTask.status === "CANCELLED") {
      return;
    }
    const timer = setInterval(async () => {
      try {
        const res = await api<{ task: BackgroundTaskDTO }>(
          `/api/admin/tasks/${encodeURIComponent(activeTask.id)}`
        );
        setActiveTask(res.task);
        if (res.task.status === "SUCCEEDED") {
          const payload = (res.task.summary as { result?: SidecarBackfillResponse } | null)?.result;
          if (payload) {
            setResult(payload);
            if (payload.mode === "preview") {
              toast.info(
                `扫描 ${payload.scannedCount} 张：待补写 ${payload.matchedNeedWriteCount}、已最新 ${payload.upToDateCount}、未匹配 ${payload.unmatchedCount}`
              );
            } else {
              toast.success(
                `补写完成：成功写入 ${payload.writtenCount} 个 .refbox.json${payload.failedCount > 0 ? `，失败 ${payload.failedCount} 个` : ""}`
              );
              onCompleted?.();
            }
          }
          setBusyMode(null);
        } else if (res.task.status === "FAILED") {
          toast.error(res.task.errorMessage || "补写任务失败");
          setBusyMode(null);
        }
      } catch {
        // ignore transient errors
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [activeTask, onCompleted]);

  const parsePaths = (): string[] => {
    const list = pathsRaw
      .split(/[,，\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
    return list.length > 0 ? list : ["/"];
  };

  const runBackfill = async (mode: "preview" | "execute") => {
    if (!source) return;
    setBusyMode(mode);
    try {
      const body: SidecarBackfillRequest = {
        paths: parsePaths(),
        recursive,
        matchBySha256,
        crossSource,
        overwriteExisting,
        mode,
        async: true,
      };
      const res = await api<{ task: BackgroundTaskDTO }>(
        `/api/admin/storage/${encodeURIComponent(source.id)}/backfill-sidecars`,
        { method: "POST", json: body }
      );
      setActiveTask(res.task);
      onTaskStarted?.(res.task);
    } catch (err) {
      toast.error(errorMessage(err, mode === "preview" ? "扫描预览失败" : "执行补写失败"));
      setBusyMode(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileCode2 className="size-4 text-accent" />
            补写 .refbox.json 伴生元数据 — {source?.name ?? ""}
          </DialogTitle>
          <DialogDescription>
            扫描存储源图片并匹配数据库已有卡片，在原图旁批量写入 .refbox.json。
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="flex flex-col gap-4">
          <Field
            label="扫描目录路径"
            htmlFor="bf-paths"
            hint="逗号分隔多个目录，默认 / 扫描全源"
          >
            <Input
              id="bf-paths"
              value={pathsRaw}
              onChange={(e) => setPathsRaw(e.target.value)}
              placeholder="/"
              className="font-mono text-xs"
            />
          </Field>

          <div className="grid grid-cols-1 gap-2.5 rounded-none border border-line bg-g0 p-3 sm:grid-cols-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-fg">递归子目录</span>
              <Switch checked={recursive} onCheckedChange={setRecursive} />
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-fg">按 SHA-256 内容匹配</span>
              <Switch checked={matchBySha256} onCheckedChange={setMatchBySha256} />
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-fg">允许跨存储源图库匹配</span>
              <Switch checked={crossSource} onCheckedChange={setCrossSource} />
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-fg">强制覆盖已有 .refbox.json</span>
              <Switch
                checked={overwriteExisting}
                onCheckedChange={setOverwriteExisting}
              />
            </div>
          </div>

          {activeTask && activeTask.status === "RUNNING" && (
            <div className="border border-accent/30 bg-g0 p-3 text-xs">
              <div className="flex items-center justify-between gap-2 text-muted">
                <span>阶段：{activeTask.stage}</span>
                <span className="font-mono tabular-nums">
                  {activeTask.processedItems}/{activeTask.totalItems || "?"}
                </span>
              </div>
              {activeTask.currentItem && (
                <div className="mt-1 truncate font-mono text-[11px] text-subtle">
                  {activeTask.currentItem}
                </div>
              )}
            </div>
          )}

          {result && (
            <div className="flex flex-col gap-3">
              <div className="grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
                <div className="rounded-none border border-line bg-g0 py-2">
                  <div className="text-base font-semibold tabular-nums text-fg">
                    {result.scannedCount}
                  </div>
                  <div className="text-[11px] text-muted">扫描图片</div>
                </div>
                <div className="rounded-none border border-accent/25 bg-accent/10 py-2">
                  <div className="text-base font-semibold tabular-nums text-accent">
                    {result.mode === "execute"
                      ? result.writtenCount
                      : result.matchedNeedWriteCount}
                  </div>
                  <div className="text-[11px] text-muted">
                    {result.mode === "execute" ? "已写入" : "待补写"}
                  </div>
                </div>
                <div className="rounded-none border border-sky-400/20 bg-sky-400/[0.06] py-2">
                  <div className="text-base font-semibold tabular-nums text-sky-300">
                    {result.upToDateCount}
                  </div>
                  <div className="text-[11px] text-muted">已最新</div>
                </div>
                <div className="rounded-none border border-line bg-g0 py-2">
                  <div className="text-base font-semibold tabular-nums text-muted">
                    {result.unmatchedCount}
                  </div>
                  <div className="text-[11px] text-muted">未匹配散图</div>
                </div>
              </div>

              {result.failedCount > 0 && (
                <div className="flex items-center gap-2 border border-red-400/20 bg-red-400/[0.06] px-3 py-2 text-xs text-red-200">
                  <AlertCircle className="size-4 shrink-0 text-red-300" />
                  <span>有 {result.failedCount} 项处理失败，请在下方列表查看原因。</span>
                </div>
              )}

              <div className="max-h-64 overflow-y-auto border border-line bg-g0">
                {result.items.length === 0 ? (
                  <div className="py-8 text-center text-xs text-muted">
                    目标目录下未扫描到图片
                  </div>
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 border-b border-line bg-g1 text-[11px] text-muted">
                      <tr>
                        <th className="px-3 py-2 font-medium">文件路径</th>
                        <th className="px-3 py-2 font-medium">匹配卡片</th>
                        <th className="px-3 py-2 font-medium">状态</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {result.items.map((item, idx) => (
                        <tr key={`${item.remotePath}-${idx}`}>
                          <td className="max-w-[220px] truncate px-3 py-2 font-mono text-[11px] text-fg">
                            {item.remotePath}
                          </td>
                          <td className="max-w-[180px] truncate px-3 py-2 text-muted">
                            {item.promptTitle ? (
                              <span>
                                {item.promptTitle}{" "}
                                {item.matchedBy && (
                                  <span className="font-mono text-[10px] text-subtle">
                                    ({item.matchedBy})
                                  </span>
                                )}
                              </span>
                            ) : (
                              <span className="text-subtle">{item.reason ?? "—"}</span>
                            )}
                          </td>
                          <td className="px-3 py-2">{statusBadge(item)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}
        </DialogBody>

        <DialogFooter className="flex-wrap justify-between gap-2">
          <Button
            type="button"
            variant="secondary"
            loading={busyMode === "preview"}
            disabled={busyMode === "execute"}
            onClick={() => void runBackfill("preview")}
          >
            <Search />
            扫描预览匹配
          </Button>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => onOpenChange(false)}
            >
              关闭
            </Button>
            <Button
              type="button"
              variant="primary"
              loading={busyMode === "execute"}
              disabled={busyMode === "preview"}
              onClick={() => void runBackfill("execute")}
            >
              {result?.mode === "execute" ? <CheckCircle2 /> : <Play />}
              执行批量补写
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
