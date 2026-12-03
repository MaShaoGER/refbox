"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Bookmark,
  FolderPlus,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import type {
  CollectionDetailDTO,
  CollectionDTO,
  PromptItemDTO,
  Visibility,
} from "@/types/api";
import { VISIBILITIES } from "@/types/api";
import { api, errorMessage } from "@/hooks/api";
import { FullScreenLoader, useAuth } from "@/components/auth-provider";
import { formatDate, VISIBILITY_META } from "@/components/labels";
import { LoginRequiredGate, SectionHero } from "@/components/studio";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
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
import { LoadingImage } from "@/components/ui/loading-image";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { ReferenceCard } from "./reference-card";
import { ReferenceDetailModal } from "./reference-detail-modal";
import { useCopyPrompt } from "./use-copy-prompt";

export function CollectionsView() {
  const { user, loading } = useAuth();
  if (loading) return <FullScreenLoader label="加载个人收藏夹…" />;
  if (!user) {
    return (
      <LoginRequiredGate
        title="请登录后管理个人收藏夹"
        description="按项目或灵感主题归类参考素材。"
        next="/collections"
      />
    );
  }
  return <CollectionsWorkspace key={user.id} />;
}

function CollectionsWorkspace() {
  const router = useRouter();
  const [collections, setCollections] = React.useState<CollectionDTO[] | null>(null);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [detail, setDetail] = React.useState<CollectionDetailDTO | null>(null);
  const [detailLoading, setDetailLoading] = React.useState(false);

  const [createOpen, setCreateOpen] = React.useState(false);
  const [editTarget, setEditTarget] = React.useState<CollectionDTO | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<CollectionDTO | null>(null);

  const [formName, setFormName] = React.useState("");
  const [formDesc, setFormDesc] = React.useState("");
  const [formVis, setFormVis] = React.useState<Visibility>("PRIVATE");
  const [saving, setSaving] = React.useState(false);
  const [removingItem, setRemovingItem] = React.useState(false);

  const [modalItem, setModalItem] = React.useState<PromptItemDTO | null>(null);

  const loadCollections = React.useCallback(async () => {
    try {
      const res = await api<{ items: CollectionDTO[] }>("/api/collections");
      setCollections(res.items);
    } catch (err) {
      toast.error(errorMessage(err, "加载收藏夹失败"));
      setCollections([]);
    }
  }, []);

  const loadDetail = React.useCallback(async (id: string) => {
    setDetailLoading(true);
    try {
      const res = await api<CollectionDetailDTO>(`/api/collections/${encodeURIComponent(id)}`);
      setDetail(res);
    } catch (err) {
      toast.error(errorMessage(err, "加载收藏夹详情失败"));
      setSelectedId(null);
      setDetail(null);
    } finally {
      setDetailLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadCollections();
  }, [loadCollections]);

  React.useEffect(() => {
    if (selectedId) {
      void loadDetail(selectedId);
    } else {
      setDetail(null);
    }
  }, [selectedId, loadDetail]);

  const copyPrompt = useCopyPrompt((id, copyCount) => {
    setDetail((prev) =>
      prev
        ? {
            ...prev,
            items: prev.items.map((p) => (p.id === id ? { ...p, copyCount } : p)),
          }
        : prev
    );
  });

  const openCreateModal = () => {
    setFormName("");
    setFormDesc("");
    setFormVis("PRIVATE");
    setCreateOpen(true);
  };

  const openEditModal = (col: CollectionDTO) => {
    setFormName(col.name);
    setFormDesc(col.description);
    setFormVis(col.visibility);
    setEditTarget(col);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim()) {
      toast.error("请输入收藏夹名称");
      return;
    }
    setSaving(true);
    try {
      const { collection } = await api<{ collection: CollectionDTO }>("/api/collections", {
        method: "POST",
        json: {
          name: formName.trim(),
          description: formDesc.trim(),
          visibility: formVis,
        },
      });
      setCollections((prev) => (prev ? [collection, ...prev] : [collection]));
      setCreateOpen(false);
      toast.success(`已创建「${collection.name}」`);
    } catch (err) {
      toast.error(errorMessage(err, "创建收藏夹失败"));
    } finally {
      setSaving(false);
    }
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget || !formName.trim()) return;
    setSaving(true);
    try {
      const { collection } = await api<{ collection: CollectionDTO }>(
        `/api/collections/${encodeURIComponent(editTarget.id)}`,
        {
          method: "PATCH",
          json: {
            name: formName.trim(),
            description: formDesc.trim(),
            visibility: formVis,
          },
        }
      );
      setCollections((prev) =>
        prev ? prev.map((c) => (c.id === collection.id ? collection : c)) : prev
      );
      setDetail((prev) =>
        prev && prev.collection.id === collection.id ? { ...prev, collection } : prev
      );
      setEditTarget(null);
      toast.success("收藏夹已更新");
    } catch (err) {
      toast.error(errorMessage(err, "更新收藏夹失败"));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    const id = deleteTarget.id;
    await api(`/api/collections/${encodeURIComponent(id)}`, { method: "DELETE" });
    setCollections((prev) => (prev ? prev.filter((c) => c.id !== id) : prev));
    if (selectedId === id) {
      setSelectedId(null);
      setDetail(null);
    }
    setDeleteTarget(null);
    toast.success("已删除收藏夹");
  };

  const handleRemoveFromCollection = async (collectionId: string, promptId: string) => {
    if (removingItem) return;
    setRemovingItem(true);
    try {
      const { collection } = await api<{ collection: CollectionDTO | null }>(
        `/api/collections/${encodeURIComponent(collectionId)}/items?promptId=${encodeURIComponent(promptId)}`,
        { method: "DELETE" }
      );
      setDetail((prev) =>
        prev?.collection.id === collectionId && collection
          ? {
              collection,
              items: prev.items.filter((p) => p.id !== promptId),
            }
          : prev
      );
      setCollections((prev) =>
        collection ? prev?.map((c) => c.id === collectionId ? collection : c) ?? null : prev
      );
      toast.success("已从当前合集移除");
    } catch (err) {
      toast.error(errorMessage(err, "移除失败"));
    } finally {
      setRemovingItem(false);
    }
  };

  const COL_BG = ["bg-g1", "bg-g2", "bg-g3", "bg-g4"] as const;

  return (
    <div className="flex w-full flex-1 flex-col bg-g0">
      <SectionHero
        number="06"
        eyebrow="Collections"
        eyebrowZh="个人收藏夹"
        title={detail ? detail.collection.name : "按项目整理参考灵感合集。"}
        actions={
          <div className="flex items-center gap-2">
            {selectedId ? (
              <Button variant="secondary" size="sm" onClick={() => setSelectedId(null)}>
                <ArrowLeft />
                全部收藏夹
              </Button>
            ) : (
              <Button asChild variant="secondary" size="sm">
                <Link href="/">
                  <ArrowLeft />
                  返回探索
                </Link>
              </Button>
            )}
            <Button variant="primary" size="sm" onClick={openCreateModal}>
              <Plus />
              新建收藏夹
            </Button>
          </div>
        }
      />

      {!selectedId ? (
        collections === null ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="border-r border-b border-line p-4">
                <Skeleton className="aspect-[4/3] w-full" />
                <Skeleton className="mt-3 h-4 w-2/3" />
                <Skeleton className="mt-2 h-3 w-1/2" />
              </div>
            ))}
          </div>
        ) : collections.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 border-b border-line bg-g1 p-16 text-center text-muted">
            <Bookmark className="size-6 text-accent" />
            <p className="text-sm text-fg">还没有创建任何个人收藏夹</p>
            <p className="text-xs text-muted">
              你可以在探索画廊的详情页点击「收藏」，或直接在这里新建灵感合集。
            </p>
            <Button variant="primary" onClick={openCreateModal}>
              <FolderPlus />
              新建第一个收藏夹
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
            {collections.map((col, idx) => (
              <div
                key={col.id}
                className={cn(
                  "group flex flex-col border-r border-b border-line transition-colors",
                  COL_BG[idx % 4]
                )}
              >
                <button
                  type="button"
                  onClick={() => setSelectedId(col.id)}
                  className="relative aspect-[4/3] w-full overflow-hidden border-b border-line bg-g2 text-left"
                >
                  {col.coverMedia ? (
                    <LoadingImage
                      src={col.coverMedia.thumbUrl}
                      alt={col.name}
                      imageClassName="object-cover transition-transform duration-500 ease-[var(--ease-out-expo)] group-hover:scale-[1.05]"
                      compact
                      retry={false}
                    />
                  ) : (
                    <div className="flex size-full flex-col items-center justify-center gap-2 text-muted">
                      <Bookmark className="size-6 opacity-50" />
                      <span className="font-mono text-[11px]">EMPTY SET</span>
                    </div>
                  )}
                  <span className="absolute top-0 left-0 border-r border-b border-line bg-g0 px-2 py-1 font-mono text-[11px] text-fg">
                    {String(idx + 1).padStart(2, "0")}
                  </span>
                  <Badge variant="solid" className="absolute right-2 bottom-2">
                    {col.itemCount} 条
                  </Badge>
                </button>
                <div className="flex flex-1 flex-col justify-between gap-3 p-4">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedId(col.id)}
                        className="truncate text-left text-sm font-semibold text-fg hover:text-accent"
                      >
                        {col.name}
                      </button>
                      <Badge size="sm" variant="muted">
                        {VISIBILITY_META[col.visibility].label}
                      </Badge>
                    </div>
                    {col.description && (
                      <p className="mt-1 line-clamp-2 text-xs text-muted">{col.description}</p>
                    )}
                  </div>
                  <div className="flex items-center justify-between border-t border-line pt-2.5 text-[11px] text-muted">
                    <span className="font-mono">{formatDate(col.updatedAt)}</span>
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        aria-label="编辑收藏夹"
                        onClick={() => openEditModal(col)}
                      >
                        <Pencil className="size-3.5" />
                      </Button>
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        aria-label="删除收藏夹"
                        onClick={() => setDeleteTarget(col)}
                        className="hover:text-danger"
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )
      ) : detailLoading || !detail ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="border-r border-b border-line p-4">
              <Skeleton className="aspect-[3/4] w-full" />
              <Skeleton className="mt-3 h-4 w-3/4" />
            </div>
          ))}
        </div>
      ) : (
        <div className="flex flex-1 flex-col">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-g1 px-6 py-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
              <Badge variant="muted">{VISIBILITY_META[detail.collection.visibility].label}</Badge>
              <span>共 {detail.items.length} 条参考</span>
              {detail.collection.description && <span>· {detail.collection.description}</span>}
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="ghost" onClick={() => openEditModal(detail.collection)}>
                <Pencil />
                编辑信息
              </Button>
              <Button
                size="sm"
                variant="danger"
                onClick={() => setDeleteTarget(detail.collection)}
              >
                <Trash2 />
                删除收藏夹
              </Button>
            </div>
          </div>

          {detail.items.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-16 text-center text-muted">
              <Bookmark className="size-6 opacity-50" />
              <p className="text-sm text-fg">该收藏夹还没有参考条目</p>
              <Button asChild variant="secondary" size="sm">
                <Link href="/">去探索画廊添加收藏</Link>
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
              {detail.items.map((item, idx) => (
                <div key={item.id} className="relative">
                  <ReferenceCard
                    item={item}
                    index={idx}
                    displayNumber={idx + 1}
                    colIndex={idx % 4}
                    onOpen={(clicked) => setModalItem(clicked)}
                    onCopy={copyPrompt}
                  />
                  <button
                    type="button"
                    title="从当前收藏夹移除"
                    onClick={() => void handleRemoveFromCollection(detail.collection.id, item.id)}
                    disabled={removingItem}
                    className="absolute top-2 right-2 z-20 inline-flex size-7 items-center justify-center border border-line bg-g0/90 text-muted transition-colors hover:border-danger hover:text-danger"
                  >
                    <X className="size-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Create / Edit Collection Modal */}
      <Dialog
        open={createOpen || Boolean(editTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setCreateOpen(false);
            setEditTarget(null);
          }
        }}
      >
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>{editTarget ? "编辑收藏夹" : "新建收藏夹"}</DialogTitle>
            <DialogDescription>整理提示词与视觉参考合集。</DialogDescription>
          </DialogHeader>
          <form onSubmit={editTarget ? handleUpdate : handleCreate}>
            <DialogBody className="space-y-4">
              <Field label="名称" htmlFor="col-name" required>
                <Input
                  id="col-name"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  maxLength={80}
                  placeholder="例如：赛博朋克角色设定"
                />
              </Field>
              <Field label="描述" htmlFor="col-desc">
                <Textarea
                  id="col-desc"
                  rows={2}
                  maxLength={400}
                  value={formDesc}
                  onChange={(e) => setFormDesc(e.target.value)}
                  placeholder="可选说明…"
                />
              </Field>
              <Field label="可见性">
                <Select value={formVis} onValueChange={(v) => setFormVis(v as Visibility)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {VISIBILITIES.map((v) => (
                      <SelectItem key={v} value={v}>
                        {VISIBILITY_META[v].label} · {VISIBILITY_META[v].desc}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </DialogBody>
            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setCreateOpen(false);
                  setEditTarget(null);
                }}
              >
                取消
              </Button>
              <Button type="submit" variant="primary" loading={saving}>
                {editTarget ? "保存" : "创建"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="删除收藏夹"
        description={`确定要删除「${deleteTarget?.name ?? ""}」吗？其中的参考条目不会被删除。`}
        confirmLabel="确认删除"
        onConfirm={handleDelete}
      />

      <ReferenceDetailModal
        item={modalItem}
        open={Boolean(modalItem)}
        items={detail?.items}
        onOpenChange={(open) => {
          if (!open) setModalItem(null);
        }}
        onSelectItem={setModalItem}
        onRestoreFocus={() => {}}
        onCopy={copyPrompt}
        onTagClick={(tag) => router.push(`/?tag=${encodeURIComponent(tag)}`)}
        onEdit={(item) => router.push(`/?editPromptId=${encodeURIComponent(item.id)}`)}
        onDeleted={(id) => {
          setDetail((prev) =>
            prev ? { ...prev, items: prev.items.filter((i) => i.id !== id) } : prev
          );
          setModalItem(null);
        }}
      />
    </div>
  );
}
