"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronRight,
  Download,
  FileImage,
  FileQuestion,
  Folder,
  FolderOpen,
  HardDrive,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import type {
  BackgroundTaskDTO,
  PromptCategory,
  RemoteBrowseEntry,
  StorageBrowseResponse,
  StorageSourceDTO,
  Visibility,
  WebDavImportRequest,
  WebDavImportResponse,
} from "@/types/api";
import { PROMPT_CATEGORIES, VISIBILITIES } from "@/types/api";
import { api, errorMessage } from "@/hooks/api";
import {
  CATEGORY_META,
  VISIBILITY_META,
  formatBytes,
  formatDate,
} from "@/components/labels";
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
import { PanelError } from "./shared";
import { cn } from "@/lib/utils";

function buildBreadcrumbs(currentPath: string): Array<{ label: string; path: string }> {
  const crumbs: Array<{ label: string; path: string }> = [
 { label: "根目录", path: "/" },
  ];
 const segments = currentPath.split("/").filter(Boolean);
 let acc = "";
  for (const seg of segments) {
    acc += `/${seg}`;
    crumbs.push({ label: seg, path: acc });
  }
  return crumbs;
}

export function WebDavBrowserPanel({
  sources,
  initialSourceId,
  onTaskStarted,
  onImported,
}: {
  sources: StorageSourceDTO[];
  initialSourceId?: string | null;
  onTaskStarted?: (task: BackgroundTaskDTO) => void;
  onImported?: () => void;
}) {
  const enabledSources = React.useMemo(
    () => sources.filter((s) => s.isEnabled),
    [sources]
  );

  const defaultSourceId = React.useMemo(() => {
    if (initialSourceId && enabledSources.some((s) => s.id === initialSourceId)) {
      return initialSourceId;
    }
 const dav = enabledSources.find((s) => s.type === "WEBDAV");
    if (dav) return dav.id;
 const s3 = enabledSources.find((s) => s.type === "S3");
    if (s3) return s3.id;
 return enabledSources[0]?.id ?? "";
  }, [enabledSources, initialSourceId]);

  const [sourceId, setSourceId] = React.useState(defaultSourceId);
 const [currentPath, setCurrentPath] = React.useState("/");
  const [browseData, setBrowseData] = React.useState<StorageBrowseResponse | null>(
    null
  );
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [selectedPaths, setSelectedPaths] = React.useState<Set<string>>(new Set());

  // Import options
 const [category, setCategory] = React.useState<PromptCategory>("FULL");
 const [visibility, setVisibility] = React.useState<Visibility>("PRIVATE");
 const [tagsRaw, setTagsRaw] = React.useState("");
  const [recursive, setRecursive] = React.useState(true);
  const [skipExisting, setSkipExisting] = React.useState(true);
  const [generateThumbs, setGenerateThumbs] = React.useState(true);
  const [autoTagWithAi, setAutoTagWithAi] = React.useState(false);
  const [restoreSidecar, setRestoreSidecar] = React.useState(true);
  const [onlyWithSidecar, setOnlyWithSidecar] = React.useState(false);
  const [importing, setImporting] = React.useState(false);
  const [activeTaskId, setActiveTaskId] = React.useState<string | null>(null);
  const [lastResult, setLastResult] = React.useState<WebDavImportResponse | null>(
    null
  );

  React.useEffect(() => {
    if (!activeTaskId) return;
    const timer = setInterval(async () => {
      try {
        const res = await api<{ task: BackgroundTaskDTO }>(
          `/api/admin/tasks/${encodeURIComponent(activeTaskId)}`
        );
        if (res.task.status === "SUCCEEDED") {
          setActiveTaskId(null);
          setImporting(false);
          const payload = (res.task.summary as { result?: WebDavImportResponse } | null)?.result;
          if (payload) {
            setLastResult(payload);
            const updatedCount = payload.updatedCount ?? 0;
            if (payload.importedCount > 0 || updatedCount > 0) {
              toast.success(
                `导入 ${payload.importedCount} 张${updatedCount > 0 ? `，增量更新 ${updatedCount} 张` : ""}${payload.skippedCount > 0 ? `，跳过 ${payload.skippedCount} 张` : ""}`
              );
            } else if (payload.skippedCount > 0) {
              toast.info(`扫描 ${payload.scannedCount} 张，均已导入过（跳过 ${payload.skippedCount} 张）`);
            } else {
              toast.warning("未发现可导入的新图片文件");
            }
          }
          if (sourceId) void loadDirectory(sourceId, currentPath);
          onImported?.();
        } else if (res.task.status === "FAILED") {
          setActiveTaskId(null);
          setImporting(false);
          toast.error(res.task.errorMessage || "批量导入失败");
        }
      } catch {
        // ignore transient errors
      }
    }, 1000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTaskId]);

  React.useEffect(() => {
    if (initialSourceId && enabledSources.some((s) => s.id === initialSourceId)) {
      setSourceId(initialSourceId);
 setCurrentPath("/");
      setSelectedPaths(new Set());
      setLastResult(null);
    }
  }, [initialSourceId, enabledSources]);

  React.useEffect(() => {
    if (!sourceId && defaultSourceId) {
      setSourceId(defaultSourceId);
    }
  }, [sourceId, defaultSourceId]);

  const loadDirectory = React.useCallback(
    async (targetSourceId: string, dirPath: string) => {
      if (!targetSourceId) return;
      setLoading(true);
      setError(null);
      try {
        const res = await api<StorageBrowseResponse>(
          `/api/admin/storage/${encodeURIComponent(targetSourceId)}/browse?path=${encodeURIComponent(dirPath)}`
        );
        setBrowseData(res);
        setCurrentPath(res.currentPath);
      } catch (err) {
 setError(errorMessage(err, "读取远端目录失败"));
      } finally {
        setLoading(false);
      }
    },
    []
  );

  React.useEffect(() => {
    if (sourceId) {
      void loadDirectory(sourceId, currentPath);
    }
  }, [sourceId, currentPath, loadDirectory]);

  const handleSourceChange = (nextId: string) => {
    setSourceId(nextId);
 setCurrentPath("/");
    setSelectedPaths(new Set());
    setLastResult(null);
  };

  const toggleSelect = (entry: RemoteBrowseEntry) => {
 if (entry.kind === "file" && !entry.isImage) return;
    setSelectedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(entry.path)) {
        next.delete(entry.path);
      } else {
        next.add(entry.path);
      }
      return next;
    });
  };

  const selectAllUnimportedImages = () => {
    if (!browseData) return;
    setSelectedPaths((prev) => {
      const next = new Set(prev);
      for (const e of browseData.entries) {
 if (e.kind === "file" && e.isImage && !e.alreadyImported) {
          next.add(e.path);
        }
      }
      return next;
    });
  };

  const selectCurrentDirectory = () => {
    setSelectedPaths((prev) => {
      const next = new Set(prev);
      next.add(currentPath);
      return next;
    });
  };

  const handleImport = async () => {
    if (!sourceId || selectedPaths.size === 0) {
 toast.error("请先勾选至少一个图片或文件夹");
      return;
    }

    const parsedTags = Array.from(
      new Set(
        tagsRaw
          .split(/[,，\n]/)
          .map((t) => t.trim())
          .filter(Boolean)
      )
    );

    setImporting(true);
    setLastResult(null);
    try {
      const body: WebDavImportRequest = {
        paths: Array.from(selectedPaths),
        recursive,
        category,
        visibility,
        tags: parsedTags,
        skipExisting,
        generateThumbs,
        autoTagWithAi,
        restoreSidecar,
        onlyWithSidecar,
        async: true,
      };
      const res = await api<{ task: BackgroundTaskDTO }>(
        `/api/admin/storage/${encodeURIComponent(sourceId)}/import`,
        {
          method: "POST",
          json: body,
        }
      );
      setActiveTaskId(res.task.id);
      setSelectedPaths(new Set());
      onTaskStarted?.(res.task);
      toast.info("已发起后台批量导入任务，可在上方进度面板查看实时进度");
    } catch (err) {
      toast.error(errorMessage(err, "批量导入失败"));
      setImporting(false);
    }
  };

  if (enabledSources.length === 0) {
    return (
 <Card className="flex flex-col items-center gap-3 px-6 py-16 text-center">
 <HardDrive className="size-6 text-muted" />
 <p className="text-sm text-muted">暂无可用的启用存储源，请先添加或启用一个存储源。</p>
      </Card>
    );
  }

  const breadcrumbs = buildBreadcrumbs(currentPath);
  const unimportedImageCount =
 browseData?.entries.filter((e) => e.kind === "file" && e.isImage && !e.alreadyImported)
      .length ?? 0;

  return (
 <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
      {/* Left: Remote directory browser */}
 <div className="flex flex-col gap-4 xl:col-span-8">
 <Card className="overflow-hidden">
          {/* Toolbar */}
 <div className="flex flex-col gap-3 border-b border-line bg-g0 p-4 sm:flex-row sm:items-center sm:justify-between">
 <div className="flex flex-1 items-center gap-2.5">
 <div className="w-full max-w-xs">
                <Select value={sourceId} onValueChange={handleSourceChange}>
                  <SelectTrigger>
 <SelectValue placeholder="选择存储源" />
                  </SelectTrigger>
                  <SelectContent>
                    {enabledSources.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name} ({s.type})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button
 size="icon"
 variant="ghost"
 title="刷新当前目录"
                onClick={() => void loadDirectory(sourceId, currentPath)}
                disabled={loading}
              >
 <RefreshCw className={cn(loading && "animate-spin")} />
              </Button>
            </div>

 <div className="flex flex-wrap items-center gap-2">
              {unimportedImageCount > 0 && (
                <Button
 size="sm"
 variant="secondary"
                  onClick={selectAllUnimportedImages}
                >
                  全选本页未导入 ({unimportedImageCount})
                </Button>
              )}
 <Button size="sm" variant="ghost" onClick={selectCurrentDirectory}>
                勾选当前目录
              </Button>
              {selectedPaths.size > 0 && (
                <Button
 size="sm"
 variant="ghost"
                  onClick={() => setSelectedPaths(new Set())}
                >
                  清空 ({selectedPaths.size})
                </Button>
              )}
            </div>
          </div>

          {/* Breadcrumb bar */}
 <div className="flex items-center gap-1.5 overflow-x-auto border-b border-line px-4 py-2.5 text-xs">
            {browseData?.parentPath && (
              <button
 type="button"
                onClick={() => setCurrentPath(browseData.parentPath!)}
 className="mr-1 inline-flex items-center gap-1 rounded-none border border-line bg-g0 px-2 py-1 text-muted transition-colors hover:text-fg"
              >
 <ArrowLeft className="size-3" />
                上级
              </button>
            )}
            {breadcrumbs.map((crumb, idx) => (
              <React.Fragment key={crumb.path}>
 {idx > 0 && <ChevronRight className="size-3.5 shrink-0 text-subtle" />}
                <button
 type="button"
                  onClick={() => setCurrentPath(crumb.path)}
                  className={cn(
 "shrink-0 rounded-none px-1.5 py-0.5 transition-colors",
                    idx === breadcrumbs.length - 1
 ? "font-medium text-fg"
 : "text-muted hover:text-fg"
                  )}
                >
                  {crumb.label}
                </button>
              </React.Fragment>
            ))}
          </div>

          {/* Directory listing */}
          {error ? (
 <div className="p-4">
              <PanelError
                message={error}
                onRetry={() => void loadDirectory(sourceId, currentPath)}
              />
            </div>
          ) : loading && !browseData ? (
 <div className="flex flex-col gap-2 p-4">
              {Array.from({ length: 6 }).map((_, i) => (
 <Skeleton key={i} className="h-11" />
              ))}
            </div>
          ) : !browseData || browseData.entries.length === 0 ? (
 <div className="flex flex-col items-center gap-2.5 px-6 py-16 text-center">
 <FolderOpen className="size-6 text-muted" />
 <p className="text-sm text-muted">当前目录为空</p>
            </div>
          ) : (
 <div className="max-h-[540px] overflow-y-auto">
 <table className="w-full text-left text-sm">
 <thead className="sticky top-0 z-10 bg-g1 ">
 <tr className="border-b border-line text-[11px] font-medium tracking-wider text-subtle uppercase">
 <th className="w-10 px-4 py-2.5">选</th>
 <th className="px-2 py-2.5 font-medium">名称</th>
 <th className="px-3 py-2.5 font-medium">状态</th>
 <th className="px-3 py-2.5 font-medium">大小</th>
 <th className="hidden px-4 py-2.5 text-right font-medium sm:table-cell">
                      修改时间
                    </th>
                  </tr>
                </thead>
 <tbody className="divide-y divide-white/[0.05]">
                  {browseData.entries.map((entry) => {
                    const checked = selectedPaths.has(entry.path);
 const selectable = entry.kind === "directory" || entry.isImage;
                    return (
                      <tr
                        key={`${entry.kind}:${entry.path}`}
                        className={cn(
 "transition-colors hover:bg-g2",
 checked && "bg-g2"
                        )}
                      >
 <td className="px-4 py-2.5">
                          <button
 type="button"
                            disabled={!selectable}
                            onClick={() => toggleSelect(entry)}
                            aria-label={`选择 ${entry.name}`}
                            className={cn(
 "flex size-4 items-center justify-center rounded-none border transition-colors",
 !selectable && "cursor-not-allowed opacity-25",
                              checked
 ? "border-accent bg-accent text-black"
 : "border-line bg-g0 hover:border-accent"
                            )}
                          >
 {checked && <Check className="size-3 stroke-[3]" />}
                          </button>
                        </td>
 <td className="max-w-[280px] px-2 py-2.5">
 {entry.kind === "directory" ? (
                            <button
 type="button"
                              onClick={() => setCurrentPath(entry.path)}
 className="group flex items-center gap-2.5 text-left text-fg hover:text-accent"
                            >
 <Folder className="size-4 shrink-0 text-accent" />
 <span className="truncate font-medium">{entry.name}</span>
                            </button>
                          ) : (
                            <div
                              onClick={() => selectable && toggleSelect(entry)}
                              className={cn(
 "flex items-center gap-2.5",
 selectable ? "cursor-pointer" : "opacity-55"
                              )}
                            >
                              {entry.isImage ? (
 <FileImage className="size-4 shrink-0 text-sky-300" />
                              ) : (
 <FileQuestion className="size-4 shrink-0 text-subtle" />
                              )}
 <span className="truncate text-fg">
                                {entry.name}
                              </span>
                            </div>
                          )}
                        </td>
 <td className="px-3 py-2.5">
 {entry.kind === "directory" ? (
 <Badge variant="muted" size="sm">
                              文件夹
                            </Badge>
                          ) : entry.alreadyImported ? (
 <Badge variant="success" size="sm">
                              已导入
                            </Badge>
                          ) : entry.isImage ? (
 <Badge variant="info" size="sm">
                              可导入
                            </Badge>
                          ) : (
 <Badge variant="muted" size="sm">
                              非图片
                            </Badge>
                          )}
                        </td>
 <td className="px-3 py-2.5 text-xs tabular-nums text-muted">
 {entry.kind === "file" ? formatBytes(entry.sizeBytes) : "—"}
                        </td>
 <td className="hidden px-4 py-2.5 text-right text-xs text-muted sm:table-cell">
 {entry.lastModified ? formatDate(entry.lastModified, true) : "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      {/* Right: Batch import configuration & result */}
 <div className="flex flex-col gap-4 xl:col-span-4">
 <Card className="p-5">
 <div className="flex items-center justify-between">
 <h3 className="text-sm font-semibold text-fg">批量扫描导入</h3>
 <Badge variant={selectedPaths.size > 0 ? "amber" : "muted"} size="sm">
              已选 {selectedPaths.size} 项
            </Badge>
          </div>
 <p className="mt-1 text-xs leading-relaxed text-muted">
            勾选图片或整个文件夹，直接挂载至提示词参考库（无需复制原图，缩略图本地 WebP 缓存）。
          </p>

          {selectedPaths.size > 0 && (
 <div className="mt-3 max-h-28 overflow-y-auto rounded-none border border-line bg-g0 p-2.5">
 <div className="flex flex-wrap gap-1.5">
                {Array.from(selectedPaths).map((p) => (
                  <button
                    key={p}
 type="button"
                    onClick={() =>
                      setSelectedPaths((prev) => {
                        const next = new Set(prev);
                        next.delete(p);
                        return next;
                      })
                    }
 title="点击取消选择"
 className="max-w-full truncate rounded-none border border-accent bg-accent px-2 py-0.5 font-mono text-[11px] text-accent hover:bg-accent"
                  >
                    {p} ×
                  </button>
                ))}
              </div>
            </div>
          )}

 <div className="mt-4 flex flex-col gap-3.5">
 <Field label="导入默认分类" htmlFor="imp-cat">
              <Select
                value={category}
                onValueChange={(v) => setCategory(v as PromptCategory)}
              >
 <SelectTrigger id="imp-cat">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PROMPT_CATEGORIES.map((c) => (
                    <SelectItem key={c} value={c}>
                      {CATEGORY_META[c].zh} ({CATEGORY_META[c].en})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

 <Field label="导入默认可见性" htmlFor="imp-vis">
              <Select
                value={visibility}
                onValueChange={(v) => setVisibility(v as Visibility)}
              >
 <SelectTrigger id="imp-vis">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {VISIBILITIES.map((v) => (
                    <SelectItem key={v} value={v}>
                      {VISIBILITY_META[v].label} — {VISIBILITY_META[v].desc}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            <Field
 label="批量附加标签"
 htmlFor="imp-tags"
 hint="逗号分隔，例如：街拍, 穿搭, NAS"
            >
              <Input
 id="imp-tags"
                value={tagsRaw}
                onChange={(e) => setTagsRaw(e.target.value)}
 placeholder="人像, 参考库"
              />
            </Field>

 <div className="flex flex-col gap-2.5 rounded-none border border-line bg-g0 p-3">
 <div className="flex items-center justify-between gap-2">
                <div>
 <div className="text-xs font-medium text-fg">递归扫描子文件夹</div>
 <div className="text-[11px] text-muted">勾选文件夹时扫描其子目录</div>
                </div>
                <Switch checked={recursive} onCheckedChange={setRecursive} />
              </div>

 <div className="flex items-center justify-between gap-2 border-t border-line pt-2.5">
                <div>
 <div className="text-xs font-medium text-fg">跳过已导入文件</div>
 <div className="text-[11px] text-muted">同存储源同路径自动去重</div>
                </div>
                <Switch checked={skipExisting} onCheckedChange={setSkipExisting} />
              </div>

 <div className="flex items-center justify-between gap-2 border-t border-line pt-2.5">
                <div>
 <div className="text-xs font-medium text-fg">预生成 WebP 缩略图</div>
 <div className="text-[11px] text-muted">导入时即刻缓存列表缩略图</div>
                </div>
                <Switch
                  checked={generateThumbs}
                  onCheckedChange={setGenerateThumbs}
                />
              </div>

 <div className="flex items-center justify-between gap-2 border-t border-line pt-2.5">
                <div>
 <div className="flex items-center gap-1.5 text-xs font-medium text-fg">
 <Sparkles className="size-3.5 text-accent" />
                    AI 自动反推提示词与打标
                  </div>
 <div className="text-[11px] text-muted">
                    已配置 AI 渠道时导入即刻反推双语提示词与标签
                  </div>
                </div>
                <Switch checked={autoTagWithAi} onCheckedChange={setAutoTagWithAi} />
              </div>

              <div className="flex items-center justify-between gap-2 border-t border-line pt-2.5">
                <div>
                  <div className="text-xs font-medium text-fg">
                    识别 .refbox.json 伴生元数据
                  </div>
                  <div className="text-[11px] text-muted">
                    自动无损还原标题/提示词/标签，并按更新时间增量合并
                  </div>
                </div>
                <Switch
                  checked={onlyWithSidecar ? true : restoreSidecar}
                  disabled={onlyWithSidecar}
                  onCheckedChange={setRestoreSidecar}
                />
              </div>

              <div className="flex items-center justify-between gap-2 border-t border-line pt-2.5">
                <div>
                  <div className="text-xs font-medium text-fg">
                    仅导入带 .refbox.json 的图片
                  </div>
                  <div className="text-[11px] text-muted">
                    自动跳过未打标的杂图，只同步已标记资产
                  </div>
                </div>
                <Switch
                  checked={onlyWithSidecar}
                  onCheckedChange={(v) => {
                    setOnlyWithSidecar(v);
                    if (v) setRestoreSidecar(true);
                  }}
                />
              </div>
            </div>

            <Button
 variant="accent"
 className="mt-1 w-full"
              loading={importing}
              disabled={selectedPaths.size === 0}
              onClick={handleImport}
            >
              <Download />
              {importing
 ? "正在扫描并导入…"
                : `开始批量导入 (${selectedPaths.size} 项)`}
            </Button>
          </div>
        </Card>

        {/* Import report */}
        {lastResult && (
 <Card className="p-5">
 <div className="flex items-center justify-between">
 <div className="flex items-center gap-2 text-sm font-semibold text-fg">
 <CheckCircle2 className="size-4 text-emerald-300" />
                本次导入报告
              </div>
 <Button size="sm" variant="ghost" asChild>
 <Link href="/">去画廊查看</Link>
              </Button>
            </div>
 <div className="mt-3 grid grid-cols-3 gap-2 text-center">
 <div className="rounded-none border border-emerald-400/15 bg-emerald-400/[0.06] py-2.5">
 <div className="text-lg font-semibold tabular-nums text-emerald-300">
                  {lastResult.importedCount}
                </div>
 <div className="text-[11px] text-muted">已导入</div>
              </div>
 <div className="rounded-none border border-line bg-g0 py-2.5">
 <div className="text-lg font-semibold tabular-nums text-fg">
                  {lastResult.skippedCount}
                </div>
 <div className="text-[11px] text-muted">已跳过</div>
              </div>
 <div className="rounded-none border border-red-400/15 bg-red-400/[0.05] py-2.5">
 <div className="text-lg font-semibold tabular-nums text-red-300">
                  {lastResult.failedCount}
                </div>
 <div className="text-[11px] text-muted">失败</div>
              </div>
            </div>

            {lastResult.failed.length > 0 && (
 <div className="mt-3 max-h-32 overflow-y-auto rounded-none border border-red-400/15 bg-red-400/[0.04] p-2.5 text-[11px] text-red-200/90">
                {lastResult.failed.map((f, idx) => (
 <div key={`${f.remotePath}-${idx}`} className="truncate py-0.5">
                    • {f.fileName}: {f.reason}
                  </div>
                ))}
              </div>
            )}
          </Card>
        )}
      </div>
    </div>
  );
}
