"use client";

import * as React from "react";
import {
  GitMerge,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Tags,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import {
  TAG_NAMESPACE_PRESETS,
  type AdminTagsListResponse,
  type CreateTagRequest,
  type MergeTagsRequest,
  type TagDTO,
  type UpdateTagRequest,
} from "@/types/api";
import { api, errorMessage } from "@/hooks/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmDialog, PanelError } from "./shared";
import { cn } from "@/lib/utils";

const NAMESPACE_MAP = new Map<string, { label: string; color: string }>(
  TAG_NAMESPACE_PRESETS.map((ns) => [ns.key, { label: ns.label, color: ns.color }])
);

function namespaceLabel(ns: string | null | undefined): string {
  if (!ns) return "未分组";
  return NAMESPACE_MAP.get(ns)?.label ?? ns;
}

export function TagTaxonomyPanel() {
  const [items, setItems] = React.useState<TagDTO[] | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const [nsFilter, setNsFilter] = React.useState<string>("ALL");
  const [search, setSearch] = React.useState("");

  // Create / Edit dialog state
  const [editorOpen, setEditorOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<TagDTO | null>(null);
  const [name, setName] = React.useState("");
  const [namespace, setNamespace] = React.useState("");
  const [parentId, setParentId] = React.useState("");
  const [color, setColor] = React.useState("#e8be6a");
  const [aliasesRaw, setAliasesRaw] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [weight, setWeight] = React.useState(0);
  const [controlled, setControlled] = React.useState(false);
  const [isNsfw, setIsNsfw] = React.useState(false);
  const [saving, setSaving] = React.useState(false);

  // Merge dialog state
  const [mergeSource, setMergeSource] = React.useState<TagDTO | null>(null);
  const [mergeTargetId, setMergeTargetId] = React.useState("");
  const [keepAsAlias, setKeepAsAlias] = React.useState(true);
  const [merging, setMerging] = React.useState(false);

  // Delete confirm state
  const [deleteTarget, setDeleteTarget] = React.useState<TagDTO | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api<AdminTagsListResponse>("/api/admin/tags");
      setItems(res.items);
    } catch (err) {
      setError(errorMessage(err, "加载标签体系失败"));
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  const openCreate = () => {
    setEditing(null);
    setName("");
    setNamespace(nsFilter !== "ALL" && nsFilter !== "__NONE__" ? nsFilter : "");
    setParentId("");
    setColor("#e8be6a");
    setAliasesRaw("");
    setDescription("");
    setWeight(0);
    setControlled(false);
    setIsNsfw(false);
    setEditorOpen(true);
  };

  const openEdit = (tag: TagDTO) => {
    setEditing(tag);
    setName(tag.name);
    setNamespace(tag.namespace ?? "");
    setParentId(tag.parentId ?? "");
    setColor(tag.color ?? "#e8be6a");
    setAliasesRaw((tag.aliases ?? []).join(", "));
    setDescription(tag.meta?.description ?? "");
    setWeight(typeof tag.meta?.weight === "number" ? tag.meta.weight : 0);
    setControlled(Boolean(tag.meta?.controlled));
    setIsNsfw(Boolean(tag.meta?.isNsfw));
    setEditorOpen(true);
  };

  const openMerge = (tag: TagDTO) => {
    setMergeSource(tag);
    const fallbackTarget = (items ?? []).find((t) => t.id !== tag.id)?.id ?? "";
    setMergeTargetId(fallbackTarget);
    setKeepAsAlias(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      toast.error("请输入标签名称");
      return;
    }

    const aliases = Array.from(
      new Set(
        aliasesRaw
          .split(/[,，\n]/)
          .map((s) => s.trim())
          .filter(Boolean)
      )
    );

    const meta = {
      ...(description.trim() ? { description: description.trim() } : {}),
      ...(weight !== 0 ? { weight } : {}),
      ...(controlled ? { controlled: true } : {}),
      ...(isNsfw ? { isNsfw: true } : {}),
    };

    setSaving(true);
    try {
      if (editing) {
        const body: UpdateTagRequest = {
          name: trimmedName,
          color: color.trim() || null,
          namespace: namespace.trim() || null,
          parentId: parentId.trim() || null,
          aliases,
          meta,
        };
        await api(`/api/admin/tags/${encodeURIComponent(editing.id)}`, {
          method: "PATCH",
          json: body,
        });
        toast.success(`已更新标签「${trimmedName}」`);
      } else {
        const body: CreateTagRequest = {
          name: trimmedName,
          color: color.trim() || null,
          namespace: namespace.trim() || null,
          parentId: parentId.trim() || null,
          aliases,
          meta,
        };
        await api("/api/admin/tags", {
          method: "POST",
          json: body,
        });
        toast.success(`已创建标签「${trimmedName}」`);
      }
      setEditorOpen(false);
      await load();
    } catch (err) {
      toast.error(errorMessage(err, "保存标签失败"));
    } finally {
      setSaving(false);
    }
  };

  const handleMerge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mergeSource || !mergeTargetId) return;
    setMerging(true);
    try {
      const body: MergeTagsRequest = {
        sourceTagId: mergeSource.id,
        targetTagId: mergeTargetId,
        keepAsAlias,
      };
      const res = await api<{ tag: TagDTO }>("/api/admin/tags/merge", {
        method: "POST",
        json: body,
      });
      toast.success(`已合并到「${res.tag.name}」`);
      setMergeSource(null);
      await load();
    } catch (err) {
      toast.error(errorMessage(err, "合并标签失败"));
    } finally {
      setMerging(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await api(`/api/admin/tags/${encodeURIComponent(deleteTarget.id)}`, {
        method: "DELETE",
      });
      toast.success(`已删除标签「${deleteTarget.name}」`);
      await load();
    } catch (err) {
      toast.error(errorMessage(err, "删除标签失败"));
      throw err;
    }
  };

  const filtered = React.useMemo(() => {
    const list = items ?? [];
    const q = search.trim().toLowerCase();
    return list.filter((tag) => {
      if (nsFilter === "__NONE__") {
        if (tag.namespace) return false;
      } else if (nsFilter !== "ALL") {
        if (tag.namespace !== nsFilter) return false;
      }
      if (q) {
        const hay = [
          tag.name,
          tag.slug,
          tag.namespace ?? "",
          tag.meta?.description ?? "",
          ...(tag.aliases ?? []),
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, nsFilter, search]);

  if (error) {
    return <PanelError message={error} onRetry={load} />;
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Toolbar */}
      <div className="flex flex-col gap-3 border border-[#1f2735] bg-[#0c0f14] p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setNsFilter("ALL")}
              className={cn(
                "border px-2.5 py-1 text-xs transition-colors",
                nsFilter === "ALL"
                  ? "border-[#e8be6a] bg-[#e8be6a]/[0.14] text-[#e8be6a]"
                  : "border-[#2d384b] bg-[#121721] text-[#8c98ab] hover:text-[#eef2f7]"
              )}
            >
              全部 ({items?.length ?? 0})
            </button>
            {TAG_NAMESPACE_PRESETS.map((ns) => (
              <button
                key={ns.key}
                type="button"
                onClick={() => setNsFilter(ns.key)}
                className={cn(
                  "inline-flex items-center gap-1.5 border px-2.5 py-1 text-xs transition-colors",
                  nsFilter === ns.key
                    ? "border-[#e8be6a] bg-[#e8be6a]/[0.14] text-[#e8be6a]"
                    : "border-[#2d384b] bg-[#121721] text-[#8c98ab] hover:text-[#eef2f7]"
                )}
              >
                <span
                  className="size-1.5 shrink-0"
                  style={{ backgroundColor: ns.color }}
                />
                {ns.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setNsFilter("__NONE__")}
              className={cn(
                "border px-2.5 py-1 text-xs transition-colors",
                nsFilter === "__NONE__"
                  ? "border-[#e8be6a] bg-[#e8be6a]/[0.14] text-[#e8be6a]"
                  : "border-[#2d384b] bg-[#121721] text-[#8c98ab] hover:text-[#eef2f7]"
              )}
            >
              未分组
            </button>
          </div>

          <div className="flex items-center gap-2">
            <Button size="sm" variant="ghost" onClick={load} disabled={loading}>
              <RefreshCw className={cn(loading && "animate-spin")} />
              刷新
            </Button>
            <Button size="sm" variant="primary" onClick={openCreate}>
              <Plus />
              新建标签
            </Button>
          </div>
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-[#566173]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜索主标签、同义词别名、命名空间或说明…"
            className="h-9 w-full border border-[#2d384b] bg-[#07080b] pr-3 pl-8 font-mono text-xs text-[#eef2f7] placeholder:text-[#566173] outline-none focus:border-[#e8be6a]"
          />
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto border border-[#1f2735] bg-[#0c0f14]">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-[#1f2735] bg-[#07080b] text-[11px] text-[#8c98ab]">
            <tr>
              <th className="px-3.5 py-2.5 font-medium">主标签</th>
              <th className="px-3 py-2.5 font-medium">分组 / 父级</th>
              <th className="px-3 py-2.5 font-medium">同义词别名</th>
              <th className="px-3 py-2.5 font-medium">属性</th>
              <th className="px-3 py-2.5 font-medium">素材数</th>
              <th className="px-3.5 py-2.5 text-right font-medium">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#1f2735]">
            {loading && !items ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-[#566173]">
                  加载中…
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-[#566173]">
                  暂无匹配标签
                </td>
              </tr>
            ) : (
              filtered.map((tag) => (
                <tr key={tag.id} className="hover:bg-[#121721]/60">
                  <td className="px-3.5 py-2.5">
                    <div className="flex items-center gap-2">
                      <span
                        className="size-2.5 shrink-0"
                        style={{ backgroundColor: tag.color ?? "#8b5cf6" }}
                      />
                      <span className="font-medium text-[#eef2f7]">{tag.name}</span>
                    </div>
                    {tag.meta?.description && (
                      <div className="mt-0.5 max-w-xs truncate text-[11px] text-[#566173]">
                        {tag.meta.description}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant={tag.namespace ? "default" : "muted"} size="sm">
                        {namespaceLabel(tag.namespace)}
                      </Badge>
                      {tag.parentName && (
                        <span className="font-mono text-[11px] text-[#8c98ab]">
                          ↳ {tag.parentName}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-2.5">
                    {tag.aliases && tag.aliases.length > 0 ? (
                      <div className="flex max-w-xs flex-wrap gap-1">
                        {tag.aliases.map((alias) => (
                          <span
                            key={alias}
                            className="border border-[#2d384b] bg-[#07080b] px-1.5 py-0.5 font-mono text-[10.5px] text-[#8c98ab]"
                          >
                            {alias}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span className="text-[#566173]">—</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex flex-wrap items-center gap-1">
                      {tag.meta?.controlled && (
                        <Badge variant="amber" size="sm">
                          <ShieldCheck className="size-3" />
                          受控
                        </Badge>
                      )}
                      {tag.meta?.isNsfw && (
                        <Badge variant="danger" size="sm">
                          NSFW
                        </Badge>
                      )}
                      {typeof tag.meta?.weight === "number" && tag.meta.weight !== 0 && (
                        <Badge variant="info" size="sm">
                          w:{tag.meta.weight}
                        </Badge>
                      )}
                      {!tag.meta?.controlled &&
                        !tag.meta?.isNsfw &&
                        !(typeof tag.meta?.weight === "number" && tag.meta.weight !== 0) && (
                          <span className="text-[#566173]">—</span>
                        )}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 font-mono tabular-nums text-[#eef2f7]">
                    {tag.promptCount ?? 0}
                  </td>
                  <td className="px-3.5 py-2.5 text-right">
                    <div className="inline-flex items-center gap-1">
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        title="编辑"
                        onClick={() => openEdit(tag)}
                      >
                        <Pencil />
                      </Button>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        title="合并到其他主标签"
                        disabled={(items?.length ?? 0) < 2}
                        onClick={() => openMerge(tag)}
                      >
                        <GitMerge />
                      </Button>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        title="删除标签"
                        className="text-muted hover:bg-red-500/10 hover:text-red-300"
                        onClick={() => setDeleteTarget(tag)}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Create / Edit Modal */}
      <Dialog open={editorOpen} onOpenChange={(o) => !saving && setEditorOpen(o)}>
        <DialogContent size="md">
          <form onSubmit={handleSave} className="flex min-h-0 flex-1 flex-col">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Tags className="size-4 text-accent" />
                {editing ? `编辑标签「${editing.name}」` : "新建标签"}
              </DialogTitle>
              <DialogDescription>
                配置命名空间、层级父标签、中英同义词别名与扩展属性。
              </DialogDescription>
            </DialogHeader>

            <DialogBody className="flex flex-col gap-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Field label="主标签名称" htmlFor="tag-name" required className="sm:col-span-2">
                  <Input
                    id="tag-name"
                    value={name}
                    maxLength={40}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="例如：逆光"
                  />
                </Field>
                <Field label="颜色" htmlFor="tag-color">
                  <Input
                    id="tag-color"
                    type="color"
                    value={color}
                    onChange={(e) => setColor(e.target.value)}
                    className="h-9 cursor-pointer p-1"
                  />
                </Field>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="命名空间" htmlFor="tag-ns">
                  <Select
                    value={namespace || "__NONE__"}
                    onValueChange={(v) => setNamespace(v === "__NONE__" ? "" : v)}
                  >
                    <SelectTrigger id="tag-ns">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__NONE__">未分组</SelectItem>
                      {TAG_NAMESPACE_PRESETS.map((ns) => (
                        <SelectItem key={ns.key} value={ns.key}>
                          {ns.label} ({ns.key})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>

                <Field label="父级标签（可选）" htmlFor="tag-parent">
                  <Select
                    value={parentId || "__NONE__"}
                    onValueChange={(v) => setParentId(v === "__NONE__" ? "" : v)}
                  >
                    <SelectTrigger id="tag-parent">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__NONE__">无父级（顶层）</SelectItem>
                      {(items ?? [])
                        .filter((t) => t.id !== editing?.id)
                        .map((t) => (
                          <SelectItem key={t.id} value={t.id}>
                            {t.name}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </Field>
              </div>

              <Field
                label="同义词 / 别名"
                htmlFor="tag-aliases"
                hint="逗号或换行分隔；打标、AI 提取及搜索时将自动归一到主标签"
              >
                <Textarea
                  id="tag-aliases"
                  rows={2}
                  value={aliasesRaw}
                  onChange={(e) => setAliasesRaw(e.target.value)}
                  placeholder="backlighting, rim light, 轮廓光"
                />
              </Field>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Field label="说明备注" htmlFor="tag-desc" className="sm:col-span-2">
                  <Input
                    id="tag-desc"
                    value={description}
                    maxLength={300}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="可选说明"
                  />
                </Field>
                <Field label="排序权重" htmlFor="tag-weight">
                  <Input
                    id="tag-weight"
                    type="number"
                    min={-999}
                    max={999}
                    value={weight}
                    onChange={(e) => setWeight(Number(e.target.value) || 0)}
                  />
                </Field>
              </div>

              <div className="grid grid-cols-1 gap-2.5 rounded-none border border-line bg-g0 p-3 sm:grid-cols-2">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-medium text-fg">受控词表</div>
                    <div className="text-[11px] text-muted">
                      优先注入 AI 自动打标参考词表
                    </div>
                  </div>
                  <Switch checked={controlled} onCheckedChange={setControlled} />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-medium text-fg">NSFW 标记</div>
                    <div className="text-[11px] text-muted">
                      开启安全模式时自动隐藏此类标签与卡片
                    </div>
                  </div>
                  <Switch checked={isNsfw} onCheckedChange={setIsNsfw} />
                </div>
              </div>
            </DialogBody>

            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                disabled={saving}
                onClick={() => setEditorOpen(false)}
              >
                取消
              </Button>
              <Button type="submit" variant="primary" loading={saving}>
                保存
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Merge Modal */}
      <Dialog
        open={Boolean(mergeSource)}
        onOpenChange={(o) => !merging && !o && setMergeSource(null)}
      >
        <DialogContent size="sm">
          <form onSubmit={handleMerge} className="flex min-h-0 flex-1 flex-col">
            <DialogHeader>
              <DialogTitle>合并标签「{mergeSource?.name ?? ""}」</DialogTitle>
              <DialogDescription>
                将关联卡片和现有别名迁移至目标主标签，并移除当前标签。
              </DialogDescription>
            </DialogHeader>
            <DialogBody className="flex flex-col gap-4">
              <Field label="目标主标签" htmlFor="merge-target" required>
                <Select value={mergeTargetId} onValueChange={setMergeTargetId}>
                  <SelectTrigger id="merge-target">
                    <SelectValue placeholder="选择目标标签" />
                  </SelectTrigger>
                  <SelectContent>
                    {(items ?? [])
                      .filter((t) => t.id !== mergeSource?.id)
                      .map((t) => (
                        <SelectItem key={t.id} value={t.id}>
                          {t.name} ({t.promptCount ?? 0})
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </Field>
              <div className="flex items-center justify-between border border-line bg-g0 p-3">
                <div>
                  <div className="text-xs font-medium text-fg">
                    保留原标签名为目标别名
                  </div>
                  <div className="text-[11px] text-muted">
                    后续输入「{mergeSource?.name}」将自动归一到目标标签
                  </div>
                </div>
                <Switch checked={keepAsAlias} onCheckedChange={setKeepAsAlias} />
              </div>
            </DialogBody>
            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                disabled={merging}
                onClick={() => setMergeSource(null)}
              >
                取消
              </Button>
              <Button
                type="submit"
                variant="primary"
                loading={merging}
                disabled={!mergeTargetId}
              >
                确认合并
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title={`删除标签「${deleteTarget?.name ?? ""}」？`}
        description="将解除该标签与所有卡片及别名的关联，操作不可撤销。"
        confirmLabel="删除标签"
        onConfirm={handleDelete}
      />
    </div>
  );
}
