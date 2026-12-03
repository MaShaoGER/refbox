"use client";

import * as React from "react";
import { Bookmark, Check, FolderPlus, Loader2 } from "lucide-react";
import { toast } from "sonner";
import type { CollectionDTO } from "@/types/api";
import { api, errorMessage } from "@/hooks/api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export function CollectionPickerDialog({
  open,
  promptId,
  promptTitle,
  onOpenChange,
}: {
  open: boolean;
  promptId: string | null;
  promptTitle?: string;
  onOpenChange: (open: boolean) => void;
}) {
  const [collections, setCollections] = React.useState<CollectionDTO[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [togglingId, setTogglingId] = React.useState<string | null>(null);
  const [newName, setNewName] = React.useState("");
  const [creating, setCreating] = React.useState(false);

  const load = React.useCallback(async () => {
    if (!promptId) return;
    setLoading(true);
    try {
      const res = await api<{ items: CollectionDTO[] }>(
        `/api/collections?promptId=${encodeURIComponent(promptId)}`
      );
      setCollections(res.items);
    } catch (err) {
      toast.error(errorMessage(err, "加载收藏夹失败"));
    } finally {
      setLoading(false);
    }
  }, [promptId]);

  React.useEffect(() => {
    if (open && promptId) {
      void load();
    }
  }, [open, promptId, load]);

  const toggleItem = async (col: CollectionDTO) => {
    if (!promptId || togglingId) return;
    setTogglingId(col.id);
    const currentlyIn = Boolean(col.containsPrompt);
    try {
      if (currentlyIn) {
        await api(
          `/api/collections/${encodeURIComponent(col.id)}/items?promptId=${encodeURIComponent(promptId)}`,
          { method: "DELETE" }
        );
      } else {
        await api(`/api/collections/${encodeURIComponent(col.id)}/items`, {
          method: "POST",
          json: { promptId },
        });
      }
      setCollections((prev) =>
        prev.map((c) =>
          c.id === col.id
            ? {
                ...c,
                containsPrompt: !currentlyIn,
                itemCount: Math.max(0, c.itemCount + (currentlyIn ? -1 : 1)),
              }
            : c
        )
      );
      toast.success(currentlyIn ? `已从「${col.name}」移除` : `已收藏到「${col.name}」`);
    } catch (err) {
      toast.error(errorMessage(err, "更新收藏失败"));
    } finally {
      setTogglingId(null);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newName.trim();
    if (!name || !promptId || creating) return;
    setCreating(true);
    try {
      const { collection } = await api<{ collection: CollectionDTO }>("/api/collections", {
        method: "POST",
        json: { name, visibility: "PRIVATE" },
      });
      await api(`/api/collections/${encodeURIComponent(collection.id)}/items`, {
        method: "POST",
        json: { promptId },
      });
      setNewName("");
      setCollections((prev) => [
        { ...collection, containsPrompt: true, itemCount: 1 },
        ...prev,
      ]);
      toast.success(`已新建「${collection.name}」并收藏`);
    } catch (err) {
      toast.error(errorMessage(err, "创建收藏夹失败"));
    } finally {
      setCreating(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Bookmark className="size-4 text-accent" />
            收藏到灵感合集
          </DialogTitle>
          <DialogDescription className="truncate">
            {promptTitle ? `将「${promptTitle}」整理到个人收藏夹` : "选择或新建收藏夹"}
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4">
          <form onSubmit={handleCreate} className="flex items-center gap-2">
            <Input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="新建收藏夹名称…"
              maxLength={80}
              className="flex-1"
            />
            <Button
              type="submit"
              variant="secondary"
              size="sm"
              loading={creating}
              disabled={!newName.trim()}
            >
              <FolderPlus />
              新建并收藏
            </Button>
          </form>

          {loading ? (
            <div className="flex items-center justify-center py-8 text-xs text-muted">
              <Loader2 className="mr-2 size-4 animate-spin" />
              正在加载收藏夹…
            </div>
          ) : collections.length === 0 ? (
            <p className="border border-dashed border-line bg-g1 py-8 text-center text-xs text-muted">
              还没有个人收藏夹，可在上方快速创建一个。
            </p>
          ) : (
            <div className="max-h-72 divide-y divide-line overflow-y-auto border border-line">
              {collections.map((col) => {
                const checked = Boolean(col.containsPrompt);
                const busy = togglingId === col.id;
                return (
                  <button
                    key={col.id}
                    type="button"
                    disabled={busy}
                    onClick={() => void toggleItem(col)}
                    className={cn(
                      "flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-g2",
                      checked && "bg-g1"
                    )}
                  >
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-fg">{col.name}</div>
                      <div className="font-mono text-[11px] text-muted">
                        {col.itemCount} 条参考 · {col.visibility}
                      </div>
                    </div>
                    <span
                      className={cn(
                        "inline-flex size-6 shrink-0 items-center justify-center border transition-colors",
                        checked
                          ? "border-accent bg-accent text-black"
                          : "border-line bg-g0 text-muted"
                      )}
                    >
                      {busy ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : checked ? (
                        <Check className="size-3.5" />
                      ) : null}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
