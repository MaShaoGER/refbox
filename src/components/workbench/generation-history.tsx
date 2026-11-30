"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft, ChevronLeft, ChevronRight, History, ImageOff, RotateCcw } from "lucide-react";
import { FullScreenLoader, useAuth } from "@/components/auth-provider";
import { formatDate } from "@/components/labels";
import { LoginRequiredGate, PageHeader } from "@/components/studio";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, Input, fieldBase } from "@/components/ui/input";
import { LoadingImage } from "@/components/ui/loading-image";
import { Skeleton } from "@/components/ui/skeleton";
import { api, errorMessage } from "@/hooks/api";
import { cn } from "@/lib/utils";
import type {
  GenerationHistoryDetail,
  GenerationHistoryGroup,
  GenerationHistoryResponse,
  GenerationHistoryTurn,
} from "@/types/api";

const STATUS = {
  SUCCEEDED: "生成成功",
  FAILED: "生成失败",
  RUNNING: "正在生图",
  PENDING: "等待生成",
} as const;

function useHistoryData<T>(url: string) {
  const [revision, setRevision] = React.useState(0);
  const key = `${revision}:${url}`;
  const [result, setResult] = React.useState<{ key: string; data?: T; error?: string }>();
  React.useEffect(() => {
    const controller = new AbortController();
    api<T>(url, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setResult({ key, data });
      })
      .catch((err) => {
        if (!controller.signal.aborted) setResult({ key, error: errorMessage(err, "加载生图历史失败") });
      });
    return () => controller.abort();
  }, [key, url]);
  return {
    data: result?.key === key ? result.data : undefined,
    error: result?.key === key ? result.error : undefined,
    retry: () => setRevision((value) => value + 1),
  };
}

function dateBoundary(value: string, daysToAdd: number) {
  const date = new Date(`${value}T00:00:00`);
  date.setDate(date.getDate() + daysToAdd);
  return String(date.getTime());
}

export function GenerationHistory() {
  const { user, loading } = useAuth();
  if (loading) return <FullScreenLoader label="加载生图历史…" />;
  if (!user) return <LoginRequiredGate title="请登录后查看生图历史" next="/workbench/history" />;
  return <HistoryView key={user.id} />;
}

function HistoryView() {
  const [page, setPage] = React.useState(1);
  const [from, setFrom] = React.useState("");
  const [to, setTo] = React.useState("");
  const [tag, setTag] = React.useState("");
  const [selected, setSelected] = React.useState<GenerationHistoryGroup | null>(null);
  const params = new URLSearchParams({ page: String(page) });
  if (from) params.set("from", dateBoundary(from, 0));
  if (to) params.set("until", dateBoundary(to, 1));
  if (tag) params.set("tag", tag);
  const { data, error, retry } = useHistoryData<GenerationHistoryResponse>(`/api/ai/history?${params}`);
  const [tagOptions, setTagOptions] = React.useState<GenerationHistoryResponse["tags"]>([]);
  React.useEffect(() => {
    if (data) setTagOptions(data.tags);
  }, [data]);
  const filtered = Boolean(from || to || tag);

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6 sm:px-6 lg:py-8">
      <PageHeader title="生图历史" description="按组查看个人生图记录和每一轮成图。"
        actions={<Button asChild size="sm"><Link href="/workbench"><ArrowLeft /> 生图工作台</Link></Button>} />
      <Card className="flex flex-wrap items-end gap-3 p-4">
        <Field label="开始日期" htmlFor="history-from">
          <Input id="history-from" type="date" value={from} max={to || undefined}
            onChange={(e) => { setFrom(e.target.value); setPage(1); }} />
        </Field>
        <Field label="结束日期" htmlFor="history-to">
          <Input id="history-to" type="date" value={to} min={from || undefined}
            onChange={(e) => { setTo(e.target.value); setPage(1); }} />
        </Field>
        <Field label="入库标签" htmlFor="history-tag">
          <select id="history-tag" value={tag} className={cn(fieldBase, "h-10 min-w-36 px-3")}
            onChange={(e) => { setTag(e.target.value); setPage(1); }}>
            <option value="">全部标签</option>
            {tagOptions.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </select>
        </Field>
        {filtered && (
          <Button variant="ghost" onClick={() => { setFrom(""); setTo(""); setTag(""); setPage(1); }}>
            清除筛选
          </Button>
        )}
        <Button variant="ghost" onClick={retry}><RotateCcw /> 刷新</Button>
      </Card>

      {error ? <HistoryError message={error} retry={retry} /> : !data ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" aria-label="加载历史">
          {Array.from({ length: 4 }, (_, index) => <Skeleton key={index} className="aspect-[4/5] rounded-xl" />)}
        </div>
      ) : data.total === 0 ? (
        <Card className="flex flex-col items-center gap-3 p-12 text-center text-muted">
          <History className="size-6" />
          <p className="text-sm">{filtered ? "没有符合筛选条件的生图记录" : "还没有生图记录"}</p>
          {!filtered && <Button asChild variant="primary"><Link href="/workbench">开始生图</Link></Button>}
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {data.items.map((group) => (
              <button key={group.id} type="button" onClick={() => setSelected(group)}
                className="group min-w-0 overflow-hidden rounded-xl border border-white/10 bg-surface text-left hover:border-amber/40 focus-visible:outline-amber">
                <div className="relative aspect-square bg-black/25">
                  {group.cover.outputMedia ? (
                    <LoadingImage src={group.cover.outputMedia.thumbUrl} alt="生图记录封面"
                      imageClassName="object-cover" loading="lazy" compact retry={false} />
                  ) : <MissingOutput turn={group.cover} />}
                  <Badge variant="muted" className="absolute bottom-2 right-2 bg-canvas/85 text-ivory">
                    {group.roundCount} 轮
                  </Badge>
                </div>
                <div className="space-y-1 p-3">
                  <p className="line-clamp-2 min-h-10 text-sm">{group.cover.prompt}</p>
                  <p className="text-xs text-muted">{formatDate(group.updatedAt, true)}</p>
                </div>
              </button>
            ))}
          </div>
          {data.items.length === 0 && <p className="text-center text-sm text-muted">此页已无记录</p>}
          <HistoryPagination page={page} totalPages={data.totalPages} onChange={setPage} />
        </>
      )}
      <Dialog open={Boolean(selected)} onOpenChange={(open) => { if (!open) setSelected(null); }}>
        {selected && <HistoryGroupDialog key={selected.id} group={selected} />}
      </Dialog>
    </div>
  );
}

function HistoryGroupDialog({ group }: { group: GenerationHistoryGroup }) {
  const [page, setPage] = React.useState(1);
  const { data, error, retry } = useHistoryData<GenerationHistoryDetail>(`/api/ai/history/${encodeURIComponent(group.id)}?page=${page}`);
  return (
    <DialogContent size="xl">
      <DialogHeader>
        <DialogTitle>生图记录详情</DialogTitle>
        <DialogDescription>共 {data?.total ?? group.roundCount} 轮 · 最近生成 {formatDate(group.updatedAt, true)}</DialogDescription>
      </DialogHeader>
      <DialogBody className="min-h-0 space-y-4">
        {error ? <HistoryError message={error} retry={retry} /> : !data ? (
          <Skeleton className="h-48 w-full rounded-xl" />
        ) : (
          <>
            {data.items.map((turn, index) => {
              const round = (page - 1) * data.pageSize + index + 1;
              return (
              <Card key={turn.id} className="grid min-w-0 gap-4 p-3 sm:grid-cols-[minmax(0,210px)_minmax(0,1fr)]">
                <div className="h-52 overflow-hidden rounded-lg bg-black/20">
                  {turn.outputMedia
                    ? <LoadingImage src={turn.outputMedia.url} alt={`第 ${round} 轮成图`} loading="lazy" />
                    : <MissingOutput turn={turn} />}
                </div>
                <div className="min-w-0 space-y-2 self-center">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-semibold">第 {round} 轮</span>
                    <Badge variant={turn.status === "FAILED" ? "danger" : "muted"}>{STATUS[turn.status]}</Badge>
                    <span className="text-muted">{formatDate(turn.createdAt, true)}</span>
                  </div>
                  <p className="break-all text-xs text-muted">{turn.modelId}</p>
                  <p className="max-h-36 overflow-auto whitespace-pre-wrap break-words text-sm">{turn.prompt}</p>
                  {turn.negativePrompt && <p className="max-h-24 overflow-auto whitespace-pre-wrap break-words text-xs text-muted">
                    负向提示词 · {turn.negativePrompt}
                  </p>}
                  {turn.errorMessage && <p className="break-words text-xs text-red-300">{turn.errorMessage}</p>}
                  {turn.outputMedia && <a href={turn.outputMedia.url} target="_blank" rel="noreferrer"
                    className="inline-flex text-xs text-amber hover:underline">查看原图</a>}
                </div>
              </Card>
              );
            })}
            <HistoryPagination page={page} totalPages={data.totalPages} onChange={setPage} />
          </>
        )}
      </DialogBody>
    </DialogContent>
  );
}

function MissingOutput({ turn }: { turn: GenerationHistoryTurn }) {
  return (
    <div className="flex size-full flex-col items-center justify-center gap-2 p-2 text-center text-xs text-muted">
      <ImageOff className="size-5" />
      {turn.status === "SUCCEEDED" ? "成图已不可用" : STATUS[turn.status]}
    </div>
  );
}

function HistoryError({ message, retry }: { message: string; retry: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-red-400/20 bg-red-400/5 p-3 text-sm text-red-200">
      {message}
      <Button size="sm" variant="ghost" onClick={retry}>重试</Button>
    </div>
  );
}

function HistoryPagination({ page, totalPages, onChange }: { page: number; totalPages: number; onChange: (page: number) => void }) {
  if (page === 1 && totalPages < 2) return null;
  return (
    <div className="flex items-center justify-center gap-3">
      <Button size="sm" disabled={page <= 1} onClick={() => onChange(page - 1)}><ChevronLeft /> 上一页</Button>
      <span className="text-xs text-muted">{page} / {totalPages}</span>
      <Button size="sm" disabled={page >= totalPages} onClick={() => onChange(page + 1)}>下一页 <ChevronRight /></Button>
    </div>
  );
}
