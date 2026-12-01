"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft, ChevronLeft, ChevronRight, History, ImageOff, RotateCcw } from "lucide-react";
import { FullScreenLoader, useAuth } from "@/components/auth-provider";
import { formatDate } from "@/components/labels";
import { LoginRequiredGate, SectionHero } from "@/components/studio";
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
import { ResizeHandle, usePersistedColumnWeights } from "@/components/ui/resizable-panel";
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
  const historyGridRef = React.useRef<HTMLDivElement>(null);
  const historyCols = usePersistedColumnWeights("refbox.historyCols", [1, 1, 1, 1], 0.45);

  const COL_BG = ["bg-g1", "bg-g2", "bg-g3", "bg-g4"] as const;

  return (
    <div className="flex w-full flex-1 flex-col bg-g0">
      <SectionHero
        number="04"
        eyebrow="History / 生图历史"
        title="回溯与复用每次生成。"
        actions={
          <Button asChild variant="secondary" size="sm">
            <Link href="/workbench"><ArrowLeft /> 生图工作台</Link>
          </Button>
        }
      />

      <div className="flex flex-wrap items-end gap-4 border-b border-line bg-g1 px-6 py-4">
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
        <Button variant="secondary" onClick={retry}><RotateCcw /> 刷新</Button>
      </div>

      {error ? <div className="p-6"><HistoryError message={error} retry={retry} /></div> : !data ? (
        <div className="grid grid-cols-2 gap-0 sm:grid-cols-3 lg:grid-cols-4" aria-label="加载历史">
          {Array.from({ length: 8 }, (_, index) => (
            <div key={index} className="border-r border-b border-line">
              <Skeleton className="aspect-square w-full" />
              <div className={cn("border-t border-line p-4", COL_BG[index % 4])}>
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="mt-2 h-3 w-1/2" />
              </div>
            </div>
          ))}
        </div>
      ) : data.total === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 border-b border-line bg-g1 p-16 text-center text-muted">
          <History className="size-6 text-accent" />
          <p className="text-sm text-fg">{filtered ? "没有符合筛选条件的生图记录" : "还没有生图记录"}</p>
          {!filtered && <Button asChild variant="primary"><Link href="/workbench">开始生图</Link></Button>}
        </div>
      ) : (
        <>
          <div
            ref={historyGridRef}
            className="relative grid grid-cols-2 gap-0 sm:grid-cols-3 lg:[grid-template-columns:var(--hist-cols)]"
            style={{ "--hist-cols": historyCols.templateColumns } as React.CSSProperties}
          >
            {historyCols.dividerPercents.map((pct, i) => (
              <ResizeHandle
                key={`col-${i}`}
                axis="x"
                edge="column"
                style={{ left: `${pct}%` }}
                onDelta={(d) =>
                  historyCols.adjustDivider(i, d, historyGridRef.current?.clientWidth ?? 0)
                }
                onReset={historyCols.reset}
                className="hidden lg:block"
              />
            ))}
            {data.items.map((group, idx) => (
              <button key={group.id} type="button" onClick={() => setSelected(group)}
                className="group flex min-w-0 flex-col border-r border-b border-line bg-g0 text-left outline-none hover:z-10 hover:outline hover:outline-2 hover:outline-accent hover:-outline-offset-2 focus-visible:z-10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent focus-visible:-outline-offset-2">
                <div className="relative aspect-square w-full overflow-hidden bg-g2">
                  {group.cover.outputMedia ? (
                    <LoadingImage src={group.cover.outputMedia.thumbUrl} alt="生图记录封面"
                      imageClassName="object-cover" loading="lazy" compact retry={false} />
                  ) : <MissingOutput turn={group.cover} />}
                  <div className="swiss-hatch pointer-events-none absolute inset-0" />
                  <span className="absolute top-0 left-0 border-r border-b border-line bg-g0 px-2 py-1 font-mono text-[11px] tabular-nums text-fg">
                    {String(idx + 1).padStart(4, "0")}
                  </span>
                  <Badge variant="solid" className="absolute bottom-2 right-2">
                    {group.roundCount} 轮
                  </Badge>
                </div>
                <div className={cn("flex-1 space-y-1.5 border-t border-line p-4", COL_BG[idx % 4])}>
                  <p className="line-clamp-2 min-h-10 text-sm font-medium text-fg">{group.cover.prompt}</p>
                  <p className="font-mono text-[11px] text-muted">{formatDate(group.updatedAt, true)}</p>
                </div>
              </button>
            ))}
          </div>
          {data.items.length === 0 && <p className="py-8 text-center text-sm text-muted">此页已无记录</p>}
          <div className="border-t border-line bg-g0 px-6 py-4">
            <HistoryPagination page={page} totalPages={data.totalPages} onChange={setPage} />
          </div>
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
          <Skeleton className="h-48 w-full" />
        ) : (
          <>
            {data.items.map((turn, index) => {
              const round = (page - 1) * data.pageSize + index + 1;
              return (
              <Card key={turn.id} className="grid min-w-0 gap-4 p-3 sm:grid-cols-[minmax(0,210px)_minmax(0,1fr)]">
                <div className="swiss-checker h-52 overflow-hidden border border-line">
                  {turn.outputMedia
                    ? <LoadingImage src={turn.outputMedia.url} alt={`第 ${round} 轮成图`} loading="lazy" />
                    : <MissingOutput turn={turn} />}
                </div>
                <div className="min-w-0 space-y-2 self-center">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono font-semibold text-fg">ROUND {String(round).padStart(2, "0")}</span>
                    <Badge variant={turn.status === "FAILED" ? "danger" : "muted"}>{STATUS[turn.status]}</Badge>
                    <span className="font-mono text-[11px] text-muted">{formatDate(turn.createdAt, true)}</span>
                  </div>
                  <p className="break-all font-mono text-[11px] text-muted">{turn.modelId}</p>
                  <p className="max-h-36 overflow-auto whitespace-pre-wrap break-words font-mono text-[13px] text-fg">{turn.prompt}</p>
                  {turn.negativePrompt && <p className="max-h-24 overflow-auto whitespace-pre-wrap break-words font-mono text-xs text-muted">
                    NEG · {turn.negativePrompt}
                  </p>}
                  {turn.errorMessage && <p className="break-words text-xs text-danger">{turn.errorMessage}</p>}
                  {turn.outputMedia && <a href={turn.outputMedia.url} target="_blank" rel="noreferrer"
                    className="inline-flex font-mono text-xs text-accent hover:underline">查看原图 ↗</a>}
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
    <div className="flex size-full flex-col items-center justify-center gap-2 p-2 text-center font-mono text-xs text-muted">
      <ImageOff className="size-5" />
      {turn.status === "SUCCEEDED" ? "成图已不可用" : STATUS[turn.status]}
    </div>
  );
}

function HistoryError({ message, retry }: { message: string; retry: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 border border-danger bg-g1 p-3 text-sm text-danger">
      {message}
      <Button size="sm" variant="ghost" onClick={retry}>重试</Button>
    </div>
  );
}

function HistoryPagination({ page, totalPages, onChange }: { page: number; totalPages: number; onChange: (page: number) => void }) {
  if (page === 1 && totalPages < 2) return null;
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="swiss-mono tabular-nums">Page {page} / {totalPages}</span>
      <div className="flex items-center gap-2">
        <Button size="sm" disabled={page <= 1} onClick={() => onChange(page - 1)}><ChevronLeft /> 上一页</Button>
        <Button size="sm" disabled={page >= totalPages} onClick={() => onChange(page + 1)}>下一页 <ChevronRight /></Button>
      </div>
    </div>
  );
}
