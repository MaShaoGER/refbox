"use client";

import * as React from "react";
import { ArrowDown, ArrowUp, GitMerge, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { CATEGORY_CATALOG_CHANGED } from "@/components/category-catalog";
import { getCategoryMeta } from "@/components/labels";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { api, errorMessage } from "@/hooks/api";
import type { CategoryChange } from "@/lib/categories";
import type { PromptCategoryDTO } from "@/types/api";
import { ConfirmDialog, PanelError, PanelHeader } from "./shared";

type Draft = { source?: string; key: string; label: string; color: string | null };
type Categories = { items: PromptCategoryDTO[] };

export function CategoriesPanel() {
  const [items, setItems] = React.useState<PromptCategoryDTO[] | null>(null);
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [draft, setDraft] = React.useState<Draft | null>(null);
  const [sources, setSources] = React.useState<string[]>([]);
  const [target, setTarget] = React.useState("");
  const [mergeOpen, setMergeOpen] = React.useState(false);

  const load = React.useCallback(() => {
    setError("");
    api<Categories>("/api/admin/categories").then(({ items }) => setItems(items))
      .catch((err) => setError(errorMessage(err, "加载分类失败")));
  }, []);
  React.useEffect(load, [load]);

  const save = async (change: CategoryChange) => {
    setBusy(true);
    try {
      const { items } = await api<Categories>("/api/admin/categories", {
        method: "PATCH", json: change,
      });
      setItems(items);
      setDraft(null);
      const active = new Set(items.map(({ key }) => key));
      setSources((current) => current.filter((key) => active.has(key)));
      setTarget((current) => active.has(current) ? current : "");
      if (change.action === "merge") {
        setSources([]);
        setTarget("");
      }
      window.dispatchEvent(new Event(CATEGORY_CATALOG_CHANGED));
      toast.success("已更新分类");
      return true;
    } catch (err) {
      toast.error(errorMessage(err));
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (error) return <PanelError message={error} onRetry={load} />;
  if (!items) return <Skeleton className="h-44 w-full rounded-2xl" />;

  return (
    <div className="space-y-4">
      <PanelHeader
        title="分类管理"
        description="修改分类标识或合并分类会同步更新库内素材。"
        actions={<Button onClick={() => setDraft({ key: "", label: "", color: null })} disabled={busy}><Plus /> 新建分类</Button>}
      />
      {draft && (
        <Card className="p-4">
          <form className="flex flex-wrap items-end gap-3" onSubmit={(event) => {
            event.preventDefault();
            const { source, ...appearance } = draft;
            void save(source ? { action: "edit", source, ...appearance } : { action: "create", ...appearance });
          }}>
            <label className="flex min-w-32 flex-1 flex-col gap-1 text-sm">
              分类标识
              <Input required maxLength={40} value={draft.key} onChange={(e) => setDraft({ ...draft, key: e.target.value })} />
            </label>
            <label className="flex min-w-32 flex-1 flex-col gap-1 text-sm">
              显示名称
              <Input required maxLength={40} value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              圆点颜色
              <input type="color" className="h-9 w-12 cursor-pointer rounded-md" value={draft.color ?? "#f7c469"}
                onChange={(e) => setDraft({ ...draft, color: e.target.value })} />
            </label>
            {draft.color && <Button type="button" variant="ghost" onClick={() => setDraft({ ...draft, color: null })}>恢复默认色</Button>}
            <Button type="submit" loading={busy}>保存</Button>
            <Button type="button" variant="ghost" onClick={() => setDraft(null)} disabled={busy}>取消</Button>
          </form>
        </Card>
      )}
      <Card className="divide-y divide-white/10 px-3 sm:px-4">
        {items.map((item, index) => (
          <div key={item.key} className="flex min-w-0 items-center gap-2 py-2 sm:gap-3">
            <input type="checkbox" aria-label={`选择 ${item.label} 作为合并来源`} checked={sources.includes(item.key)}
              disabled={busy} onChange={(e) => {
                setSources((current) => e.target.checked ? [...current, item.key] : current.filter((key) => key !== item.key));
                if (target === item.key) setTarget("");
              }} />
            <span className={`size-2 shrink-0 rounded-full ${getCategoryMeta(item.key).dot}`} style={{ backgroundColor: item.color ?? undefined }} />
            <span className="min-w-0 flex-1 truncate text-sm">{item.label} <span className="text-xs text-muted">{item.key}</span></span>
            <Button size="icon" variant="ghost" aria-label={`编辑 ${item.label}`} disabled={busy}
              onClick={() => setDraft({ source: item.key, key: item.key, label: item.label, color: item.color })}><Pencil /></Button>
            <Button size="icon" variant="ghost" aria-label={`上移 ${item.label}`} disabled={busy || index === 0}
              onClick={() => void save({ action: "move", key: item.key, direction: -1 })}><ArrowUp /></Button>
            <Button size="icon" variant="ghost" aria-label={`下移 ${item.label}`} disabled={busy || index === items.length - 1}
              onClick={() => void save({ action: "move", key: item.key, direction: 1 })}><ArrowDown /></Button>
          </div>
        ))}
      </Card>
      {sources.length > 0 && (
        <Card className="flex flex-wrap items-end gap-3 p-4">
          <label className="flex min-w-40 flex-1 flex-col gap-1 text-sm">
            将所选 {sources.length} 个分类合并到
            <select className="h-9 rounded-md border border-white/10 bg-surface px-2" value={target}
              onChange={(e) => setTarget(e.target.value)}>
              <option value="">请选择目标分类</option>
              {items.filter(({ key }) => !sources.includes(key)).map(({ key, label }) =>
                <option key={key} value={key}>{label}</option>
              )}
            </select>
          </label>
          <Button disabled={busy || !target} onClick={() => setMergeOpen(true)}><GitMerge /> 合并分类</Button>
        </Card>
      )}
      <ConfirmDialog open={mergeOpen} onOpenChange={setMergeOpen} title="确认合并分类"
        description={`所选 ${sources.length} 个分类的素材将统一移动到「${items.find(({ key }) => key === target)?.label ?? ""}」。`}
        confirmLabel="确认合并" onConfirm={async () => {
          if (!await save({ action: "merge", sources, target })) throw new Error("合并失败");
        }} />
    </div>
  );
}
