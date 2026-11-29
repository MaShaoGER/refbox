"use client";

import * as React from "react";
import {
  CheckCircle2,
  Cloud,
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
import { WebDavBrowserPanel } from "./webdav-browser-panel";
import { cn } from "@/lib/utils";

type SubView = "sources" | "browser";

function StorageTypeIcon({ type }: { type: StorageSourceDTO["type"] }) {
  if (type === "S3") return <Cloud className="size-4 text-amber" />;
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
        description="并行挂载本地磁盘、S3 兼容对象存储（R2 / MinIO / OSS）与 WebDAV（NAS / Alist），支持目录浏览与批量扫描入库。"
        actions={
          <>
            <div className="inline-flex rounded-xl border border-white/[0.08] bg-white/[0.02] p-0.5">
              <button
                type="button"
                onClick={() => setSubView("sources")}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-xs font-medium transition-colors",
                  subView === "sources"
                    ? "bg-white/[0.09] text-ivory"
                    : "text-muted hover:text-ivory"
                )}
              >
                存储源管理
              </button>
              <button
                type="button"
                onClick={() => setSubView("browser")}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-xs font-medium transition-colors",
                  subView === "browser"
                    ? "bg-white/[0.09] text-ivory"
                    : "text-muted hover:text-ivory"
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

      {error ? (
        <PanelError message={error} onRetry={load} />
      ) : subView === "browser" ? (
        <WebDavBrowserPanel
          sources={items ?? []}
          initialSourceId={browseSourceId}
          onImported={() => void load()}
        />
      ) : !items ? (
        <div className="flex flex-col gap-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-36 rounded-2xl" />
          ))}
        </div>
      ) : (
        <div className="flex flex-col gap-3.5">
          {items.map((src) => {
            const busy = Boolean(pending[src.id]);
            const testing = testingId === src.id;
            const isLocal = src.id === "local";
            return (
              <Card
                key={src.id}
                className={cn(
                  "p-5 transition-colors",
                  src.isDefault && "border-amber/25 bg-surface/90",
                  !src.isEnabled && "opacity-70"
                )}
              >
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div className="flex min-w-0 items-start gap-3.5">
                    <span className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.04]">
                      <StorageTypeIcon type={src.type} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-[15px] font-semibold text-ivory">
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
                      </div>

                      <div className="mt-1.5">
                        <StorageConfigSummary source={src} />
                      </div>

                      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted">
                        <span>
                          已托管素材：
                          <strong className="font-medium tabular-nums text-ivory/90">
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
                        <p className="mt-2 rounded-lg border border-red-400/15 bg-red-400/[0.05] px-2.5 py-1.5 text-[11px] text-red-200/85">
                          {src.lastTestMessage}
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
        </div>
      )}

      <StorageSourceDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        editing={editing}
        onSaved={() => void load()}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title={`删除存储源「${deleteTarget?.name ?? ""}」？`}
        description="仅删除站点中的存储源配置（不会删除远端文件）；若该源下仍有关联媒体资源则无法删除。"
        confirmLabel="删除存储源"
        onConfirm={handleDelete}
      />
    </div>
  );
}
