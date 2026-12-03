"use client";

import * as React from "react";
import {
  CheckCircle2,
  Cloud,
  FileCode2,
  FolderSearch,
  FolderSync,
  HardDrive,
  Pencil,
  PlugZap,
  Plus,
  RefreshCw,
  Star,
  Trash2,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import type {
  AdminStorageListResponse,
  BackgroundTaskDTO,
  LocalStorageConfigMasked,
  S3StorageConfigMasked,
  StorageSourceDTO,
  StorageTestResponse,
  WebDavStorageConfigMasked,
} from "@/types/api";
import { api, errorMessage } from "@/hooks/api";
import { formatBytes, formatRelative } from "@/components/labels";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { ConfirmDialog, PanelError, PanelHeader } from "./shared";
import { StorageSourceDialog } from "./storage-source-dialog";
import { SidecarBackfillDialog } from "./sidecar-backfill-dialog";
import { TaskProgressPanel } from "./task-progress-panel";
import { WebDavBrowserPanel } from "./webdav-browser-panel";
import { cn } from "@/lib/utils";

type SubView = "sources" | "browser";

function StorageTypeIcon({ type }: { type: StorageSourceDTO["type"] }) {
 if (type === "S3") return <Cloud className="size-4 text-accent" />;
 if (type === "WEBDAV") return <FolderSync className="size-4 text-sky-300" />;
 return <HardDrive className="size-4 text-emerald-300" />;
}

function storageTypeLabel(type: StorageSourceDTO["type"]) {
 if (type === "S3") return "S3 对象存储";
 if (type === "WEBDAV") return "WebDAV";
 return "本地存储";
}

function StorageConfigSummary({ source }: { source: StorageSourceDTO }) {
 if (source.type === "LOCAL") {
    const cfg = source.config as LocalStorageConfigMasked;
    return (
 <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11.5px] text-muted">
        <span>目录: data/{cfg.root}</span>
      </div>
    );
  }
 if (source.type === "S3") {
    const cfg = source.config as S3StorageConfigMasked;
    return (
 <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11.5px] text-muted">
 <span className="truncate">Endpoint: {cfg.endpoint}</span>
        <span>Bucket: {cfg.bucket}</span>
        <span>Region: {cfg.region}</span>
        {cfg.prefix && <span>Prefix: /{cfg.prefix}</span>}
      </div>
    );
  }
  const cfg = source.config as WebDavStorageConfigMasked;
  return (
 <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11.5px] text-muted">
 <span className="truncate">URL: {cfg.url}</span>
 <span>根目录: {cfg.basePath || "/"}</span>
      {cfg.username && <span>用户: {cfg.username}</span>}
    </div>
  );
}

export function StoragePanel() {
 const [subView, setSubView] = React.useState<SubView>("sources");
  const [browseSourceId, setBrowseSourceId] = React.useState<string | null>(null);

  const [items, setItems] = React.useState<StorageSourceDTO[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);

  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<StorageSourceDTO | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<StorageSourceDTO | null>(
    null
  );
  const [pending, setPending] = React.useState<Record<string, boolean>>({});
  const [testingId, setTestingId] = React.useState<string | null>(null);
  const [syncingId, setSyncingId] = React.useState<string | null>(null);
  const [backfillSource, setBackfillSource] = React.useState<StorageSourceDTO | null>(null);
  const [orphanStats, setOrphanStats] = React.useState<{
    orphanMediaCount: number;
    orphanThumbCount: number;
    reclaimableMediaBytes: number;
    reclaimableThumbBytes: number;
  } | null>(null);
  const [scanningOrphans, setScanningOrphans] = React.useState(false);
  const [cleaningOrphans, setCleaningOrphans] = React.useState(false);
  const [trackedTasks, setTrackedTasks] = React.useState<BackgroundTaskDTO[]>([]);

  const enqueueTrackedTask = React.useCallback((task: BackgroundTaskDTO) => {
    setTrackedTasks((prev) => {
      const next = prev.filter((t) => t.id !== task.id);
      return [task, ...next];
    });
  }, []);

  const scanOrphans = React.useCallback(async () => {
    setScanningOrphans(true);
    try {
      const res = await api<{
        orphanMediaCount: number;
        orphanThumbCount: number;
        reclaimableMediaBytes: number;
        reclaimableThumbBytes: number;
      }>("/api/admin/storage/orphans");
      setOrphanStats(res);
    } catch (err) {
      toast.error(errorMessage(err, "扫描孤立媒体失败"));
    } finally {
      setScanningOrphans(false);
    }
  }, []);

  const cleanOrphans = async () => {
    setCleaningOrphans(true);
    try {
      const res = await api<{ task: BackgroundTaskDTO }>(
        "/api/admin/storage/orphans",
        { method: "POST", json: { async: true } }
      );
      enqueueTrackedTask(res.task);
      toast.info("已启动后台孤立媒体清理任务");
    } catch (err) {
      toast.error(errorMessage(err, "清理失败"));
    } finally {
      setCleaningOrphans(false);
    }
  };

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
 const res = await api<AdminStorageListResponse>("/api/admin/storage");
      setItems(res.items);
    } catch (err) {
 setError(errorMessage(err, "加载存储源失败"));
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  const handleTest = async (src: StorageSourceDTO) => {
    setTestingId(src.id);
    try {
      const res = await api<StorageTestResponse>(
        `/api/admin/storage/${encodeURIComponent(src.id)}/test`,
 { method: "POST" }
      );
      if (res.source) {
        const updated = res.source;
        setItems((list) =>
          list?.map((x) => (x.id === src.id ? updated : x)) ?? null
        );
      }
      if (res.ok) {
        toast.success(`「${src.name}」连通性正常 (${res.latencyMs}ms)`);
      } else {
        toast.error(`「${src.name}」测试失败：${res.message}`);
      }
    } catch (err) {
 toast.error(errorMessage(err, "连通性测试失败"));
    } finally {
      setTestingId(null);
    }
  };

  const handleSetDefault = async (src: StorageSourceDTO) => {
    setPending((p) => ({ ...p, [src.id]: true }));
    try {
      await api<{ source: StorageSourceDTO }>(
        `/api/admin/storage/${encodeURIComponent(src.id)}`,
 { method: "PATCH", json: { isDefault: true } }
      );
      toast.success(`已将「${src.name}」设为默认上传源`);
      await load();
    } catch (err) {
 toast.error(errorMessage(err, "切换默认源失败"));
    } finally {
      setPending((p) => ({ ...p, [src.id]: false }));
    }
  };

  const handleToggleEnabled = async (src: StorageSourceDTO, next: boolean) => {
    setPending((p) => ({ ...p, [src.id]: true }));
    try {
      const res = await api<{ source: StorageSourceDTO }>(
        `/api/admin/storage/${encodeURIComponent(src.id)}`,
 { method: "PATCH", json: { isEnabled: next } }
      );
      setItems((list) =>
        list?.map((x) => (x.id === src.id ? res.source : x)) ?? null
      );
      toast.success(next ? `已启用「${src.name}」` : `已停用「${src.name}」`);
    } catch (err) {
 toast.error(errorMessage(err, "更新状态失败"));
    } finally {
      setPending((p) => ({ ...p, [src.id]: false }));
    }
  };

  const handleSyncNow = async (src: StorageSourceDTO) => {
    setSyncingId(src.id);
    try {
      const res = await api<{ task: BackgroundTaskDTO }>(
        `/api/admin/storage/${encodeURIComponent(src.id)}/sync`,
        { method: "POST", json: { async: true } }
      );
      enqueueTrackedTask(res.task);
      toast.info(`已启动「${src.name}」后台同步任务`);
    } catch (err) {
      toast.error(errorMessage(err, "同步失败"));
      void load();
    } finally {
      setSyncingId(null);
    }
  };

  const handleTaskFinished = React.useCallback(
    (task: BackgroundTaskDTO) => {
      if (task.status === "SUCCEEDED") {
        const s = (task.summary ?? {}) as Record<string, number | undefined>;
        if (task.kind === "STORAGE_SYNC") {
          toast.success(
            `存储源同步完成：新增 ${s.importedCount ?? 0}、更新 ${s.updatedCount ?? 0}、跳过 ${s.skippedCount ?? 0}`
          );
        } else if (task.kind === "STORAGE_ORPHANS") {
          toast.success(
            `已清理 ${s.deletedMediaCount ?? 0} 个孤立媒体、${s.deletedThumbFilesCount ?? 0} 个缩略图（释放 ${formatBytes(Number(s.reclaimedBytes ?? 0))}）`
          );
          void scanOrphans();
        }
      } else if (task.status === "FAILED") {
        toast.error(task.errorMessage || "后台存储任务执行失败");
      }
      void load();
    },
    [load, scanOrphans]
  );

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await api(`/api/admin/storage/${encodeURIComponent(deleteTarget.id)}`, {
 method: "DELETE",
      });
      toast.success(`已删除存储源「${deleteTarget.name}」`);
      await load();
    } catch (err) {
 toast.error(errorMessage(err, "删除存储源失败"));
      throw err;
    }
  };

  const openBrowse = (src: StorageSourceDTO) => {
    setBrowseSourceId(src.id);
 setSubView("browser");
  };

  return (
    <div>
      <PanelHeader
 title="多存储源与批量导入"
 description="管理本地、S3 与 WebDAV 存储源及目录批量导入。"
        actions={
          <>
 <div className="inline-flex rounded-none border border-line bg-g0 p-0.5">
              <button
 type="button"
 onClick={() => setSubView("sources")}
                className={cn(
 "rounded-none px-3 py-1.5 text-xs font-medium transition-colors",
 subView === "sources"
 ? "bg-g2 text-fg"
 : "text-muted hover:text-fg"
                )}
              >
                存储源管理
              </button>
              <button
 type="button"
 onClick={() => setSubView("browser")}
                className={cn(
 "rounded-none px-3 py-1.5 text-xs font-medium transition-colors",
 subView === "browser"
 ? "bg-g2 text-fg"
 : "text-muted hover:text-fg"
                )}
              >
                目录浏览与导入
              </button>
            </div>
 {subView === "sources" && (
              <>
 <Button size="sm" variant="ghost" onClick={load} disabled={loading}>
 <RefreshCw className={cn(loading && "animate-spin")} />
                  刷新
                </Button>
                <Button
 size="sm"
 variant="primary"
                  onClick={() => {
                    setEditing(null);
                    setDialogOpen(true);
                  }}
                >
                  <Plus />
                  新增存储源
                </Button>
              </>
            )}
          </>
        }
      />

      <TaskProgressPanel
        kinds={["STORAGE_SYNC", "STORAGE_BACKFILL", "STORAGE_IMPORT", "STORAGE_ORPHANS"]}
        trackedTasks={trackedTasks}
        onTasksChange={setTrackedTasks}
        onTaskFinished={handleTaskFinished}
      />

      {error ? (
        <PanelError message={error} onRetry={load} />
      ) : subView === "browser" ? (
        <WebDavBrowserPanel
          sources={items ?? []}
          initialSourceId={browseSourceId}
          onTaskStarted={enqueueTrackedTask}
          onImported={() => void load()}
        />
      ) : !items ? (
 <div className="flex flex-col gap-3">
          {Array.from({ length: 3 }).map((_, i) => (
 <Skeleton key={i} className="h-36 rounded-none" />
          ))}
        </div>
      ) : (
 <div className="flex flex-col gap-3.5">
          {items.map((src) => {
            const busy = Boolean(pending[src.id]);
            const testing = testingId === src.id;
            const syncing = syncingId === src.id;
            const isLocal = src.id === "local";
            return (
              <Card
                key={src.id}
                className={cn(
 "p-5 transition-colors",
 src.isDefault && "border-accent bg-g1",
 !src.isEnabled && "opacity-70"
                )}
              >
 <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
 <div className="flex min-w-0 items-start gap-3.5">
 <span className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-none border border-line bg-g0">
                      <StorageTypeIcon type={src.type} />
                    </span>
 <div className="min-w-0 flex-1">
 <div className="flex flex-wrap items-center gap-2">
 <h3 className="text-[15px] font-semibold text-fg">
                          {src.name}
                        </h3>
 <Badge variant="default" size="sm">
                          {storageTypeLabel(src.type)}
                        </Badge>
                        {src.isDefault && (
 <Badge variant="amber" size="sm">
 <Star className="size-3" />
                            默认上传源
                          </Badge>
                        )}
                        {!src.isEnabled && (
 <Badge variant="muted" size="sm">
                            已停用
                          </Badge>
                        )}
                        {!isLocal && src.syncConfig?.onlyTaggedSidecars && (
                          <Badge variant="info" size="sm">
                            仅同步已打标
                          </Badge>
                        )}
                        {!isLocal && src.syncConfig?.autoSyncEnabled && (
                          <Badge variant="success" size="sm">
                            自动同步 · {src.syncConfig.intervalMinutes}m
                          </Badge>
                        )}
                      </div>

 <div className="mt-1.5">
                        <StorageConfigSummary source={src} />
                      </div>

 <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted">
                        <span>
                          已托管素材：
 <strong className="font-medium tabular-nums text-fg">
                            {src.assetCount}
 </strong>{" "}
                          个（{formatBytes(src.totalBytes)}）
                        </span>

                        {src.lastTestedAt && (
 <span className="inline-flex items-center gap-1">
 {src.lastTestStatus === "OK" ? (
 <CheckCircle2 className="size-3.5 text-emerald-300" />
                            ) : (
 <XCircle className="size-3.5 text-red-300" />
                            )}
                            <span
                              className={
 src.lastTestStatus === "OK"
 ? "text-emerald-300/90"
 : "text-red-300/90"
                              }
                            >
 {src.lastTestStatus === "OK" ? "连通正常" : "连通失败"}
                            </span>
 <span className="text-subtle">
                              · {formatRelative(src.lastTestedAt)}
                            </span>
                          </span>
                        )}
                      </div>

 {src.lastTestStatus === "ERROR" && src.lastTestMessage && (
 <p className="mt-2 rounded-none border border-red-400/15 bg-red-400/[0.05] px-2.5 py-1.5 text-[11px] text-red-200/85">
                          {src.lastTestMessage}
                        </p>
                      )}
                      {!isLocal && src.lastSyncedAt && (
                        <p className="mt-2 font-mono text-[11px] text-muted">
                          上次同步（{formatRelative(src.lastSyncedAt)}）：
                          <span
                            className={
                              src.lastSyncStatus === "ERROR"
                                ? "text-red-300"
                                : "text-fg"
                            }
                          >
                            {src.lastSyncSummary ?? "已完成"}
                          </span>
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Actions */}
 <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
                    <Button
 size="sm"
 variant="secondary"
                      loading={testing}
                      disabled={busy}
                      onClick={() => void handleTest(src)}
                    >
                      <PlugZap />
                      测试
                    </Button>

                    {src.isEnabled && (
                      <Button
 size="sm"
 variant="secondary"
                        disabled={busy}
                        onClick={() => openBrowse(src)}
                      >
                        <FolderSearch />
                        浏览导入
                      </Button>
                    )}

                    {!isLocal && src.isEnabled && (
                      <>
                        <Button
                          size="sm"
                          variant="secondary"
                          loading={syncing}
                          disabled={busy}
                          onClick={() => void handleSyncNow(src)}
                        >
                          <RefreshCw />
                          一键同步
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={busy || syncing}
                          onClick={() => setBackfillSource(src)}
                        >
                          <FileCode2 />
                          补写打标
                        </Button>
                      </>
                    )}

                    {!src.isDefault && src.isEnabled && (
                      <Button
 size="sm"
 variant="ghost"
                        disabled={busy}
                        onClick={() => void handleSetDefault(src)}
                      >
                        <Star />
                        设为默认
                      </Button>
                    )}

                    {!isLocal && (
                      <>
 <div className="mx-1 flex items-center gap-1.5">
                          <Switch
                            checked={src.isEnabled}
                            disabled={busy || src.isDefault}
                            aria-label={`启用存储源 ${src.name}`}
                            onCheckedChange={(v) => void handleToggleEnabled(src, v)}
                          />
                        </div>
                        <Button
 size="icon-sm"
 variant="ghost"
 title="编辑配置"
                          aria-label={`编辑 ${src.name}`}
                          onClick={() => {
                            setEditing(src);
                            setDialogOpen(true);
                          }}
                        >
                          <Pencil />
                        </Button>
                        <Button
 size="icon-sm"
 variant="ghost"
 title="删除存储源"
                          aria-label={`删除 ${src.name}`}
 className="text-muted hover:bg-red-500/10 hover:text-red-300"
                          onClick={() => setDeleteTarget(src)}
                        >
                          <Trash2 />
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}

          <Card className="p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="text-sm font-semibold text-fg">孤立媒体与缩略图清理</div>
                <p className="mt-1 text-xs text-muted">
                  {orphanStats
                    ? `未引用媒体 ${orphanStats.orphanMediaCount} 个（${formatBytes(orphanStats.reclaimableMediaBytes)}） · 孤立缩略图 ${orphanStats.orphanThumbCount} 个（${formatBytes(orphanStats.reclaimableThumbBytes)}）`
                    : "扫描未关联任何卡片、生图记录或暂存队列的媒体与缩略图"}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  loading={scanningOrphans}
                  onClick={() => void scanOrphans()}
                >
                  <RefreshCw className="size-3.5" />
                  扫描
                </Button>
                {orphanStats &&
                  (orphanStats.orphanMediaCount > 0 ||
                    orphanStats.orphanThumbCount > 0) && (
                    <Button
                      size="sm"
                      variant="danger"
                      loading={cleaningOrphans}
                      onClick={() => void cleanOrphans()}
                    >
                      <Trash2 className="size-3.5" />
                      一键清理
                    </Button>
                  )}
              </div>
            </div>
          </Card>
        </div>
      )}

      <StorageSourceDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        editing={editing}
        onSaved={() => void load()}
      />

      <SidecarBackfillDialog
        open={Boolean(backfillSource)}
        onOpenChange={(o) => !o && setBackfillSource(null)}
        source={backfillSource}
        onTaskStarted={enqueueTrackedTask}
        onCompleted={() => void load()}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
 title={`删除存储源「${deleteTarget?.name ?? ""}」？`}
 description="仅删除存储源配置，不影响远端文件；有关联媒体时无法删除。"
 confirmLabel="删除存储源"
        onConfirm={handleDelete}
      />
    </div>
  );
}
