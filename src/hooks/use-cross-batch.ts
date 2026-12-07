"use client";

import * as React from "react";
import { toast } from "sonner";
import { api, errorMessage } from "@/hooks/api";
import { buildStoreZip } from "@/lib/zip";
import type {
  GenerationBatchAction,
  GenerationBatchCostOptions,
  GenerationBatchDTO,
  GenerationBatchItemDTO,
  GenerationBatchListResponse,
  GenerationBatchRefSlot,
  GenerationBatchResponse,
  GenerationJobDTO,
  PromptItemDTO,
  UserQuotaSummary,
} from "@/types/api";

const ACTIVE_BATCH_KEY_PREFIX = "refbox.workbench.activeBatchId.v1:";

export interface PatchBatchInput {
  title?: string;
  globalStylePrompt?: string;
  globalBubbleStyle?: string;
  globalRefs?: GenerationBatchRefSlot[];
  providerId?: string | null;
  modelId?: string | null;
  aspectRatio?: string | null;
  resolution?: string | null;
  concurrency?: number;
  costOptions?: Partial<GenerationBatchCostOptions>;
}

export interface PatchBatchItemInput {
  code?: string;
  title?: string;
  shotSize?: string;
  cameraAngle?: string;
  prompt?: string;
  negativePrompt?: string;
  dialogue?: string;
  bubbleStyle?: string;
  chainPrev?: boolean;
  mutedGlobalRefIds?: string[];
  panelRefs?: GenerationBatchRefSlot[];
}

function readStoredActiveBatchId(userId: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(`${ACTIVE_BATCH_KEY_PREFIX}${userId}`);
  } catch {
    return null;
  }
}

function writeStoredActiveBatchId(userId: string, batchId: string | null): void {
  if (typeof window === "undefined") return;
  try {
    const key = `${ACTIVE_BATCH_KEY_PREFIX}${userId}`;
    if (batchId) {
      window.localStorage.setItem(key, batchId);
    } else {
      window.localStorage.removeItem(key);
    }
  } catch {
    // ignore storage quota errors
  }
}

function guessExtFromMime(mime?: string | null): string {
  if (!mime) return "png";
  if (mime.includes("jpeg") || mime.includes("jpg")) return "jpg";
  if (mime.includes("webp")) return "webp";
  return "png";
}

function sanitizeFilename(input: string): string {
  return (input || "storyboard")
    .replace(/[\\/:*?"<>|]+/g, "_")
    .replace(/\s+/g, "_")
    .slice(0, 60);
}

export function useCrossBatch(params: {
  userId: string;
  defaultProviderId?: string;
  defaultModelId?: string;
  onQuotaChange?: (quota: UserQuotaSummary) => void;
}) {
  const { userId, defaultProviderId, defaultModelId, onQuotaChange } = params;

  const [batches, setBatches] = React.useState<GenerationBatchDTO[]>([]);
  const [activeBatch, setActiveBatch] = React.useState<GenerationBatchDTO | null>(null);
  const [loadingList, setLoadingList] = React.useState(true);
  const [loadingBatch, setLoadingBatch] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [actionBusy, setActionBusy] = React.useState(false);
  const [publishing, setPublishing] = React.useState(false);
  const [downloadingZip, setDownloadingZip] = React.useState(false);

  const pendingItemTimers = React.useRef<Map<string, number>>(new Map());
  const pendingItemPatches = React.useRef<Map<string, { batchId: string; patch: PatchBatchItemInput }>>(
    new Map()
  );
  const prevBatchStatusRef = React.useRef<string | null>(null);

  const loadBatchList = React.useCallback(async (): Promise<GenerationBatchDTO[]> => {
    const res = await api<GenerationBatchListResponse>("/api/ai/batches?page=1&pageSize=30");
    setBatches(res.items);
    return res.items;
  }, []);

  const fetchBatchDetail = React.useCallback(async (batchId: string): Promise<GenerationBatchDTO> => {
    const res = await api<{ batch: GenerationBatchDTO }>(`/api/ai/batches/${batchId}`);
    setActiveBatch(res.batch);
    setBatches((prev) =>
      prev.some((b) => b.id === res.batch.id)
        ? prev.map((b) => (b.id === res.batch.id ? { ...b, ...res.batch, items: undefined } : b))
        : [{ ...res.batch, items: undefined }, ...prev]
    );
    return res.batch;
  }, []);

  const flushPendingItemSaves = React.useCallback(async () => {
    const entries = Array.from(pendingItemPatches.current.entries());
    if (entries.length === 0) return;

    for (const [itemId] of entries) {
      const timer = pendingItemTimers.current.get(itemId);
      if (timer !== undefined) {
        window.clearTimeout(timer);
        pendingItemTimers.current.delete(itemId);
      }
      pendingItemPatches.current.delete(itemId);
    }

    setSaving(true);
    try {
      let latestBatch: GenerationBatchDTO | null = null;
      for (const [itemId, payload] of entries) {
        const res = await api<{ batch: GenerationBatchDTO }>(
          `/api/ai/batches/${payload.batchId}/items/${itemId}`,
          { method: "PATCH", json: payload.patch }
        );
        latestBatch = res.batch;
      }
      if (latestBatch) {
        setActiveBatch(latestBatch);
      }
    } finally {
      setSaving(false);
    }
  }, []);

  const createNewBatch = React.useCallback(
    async (title?: string) => {
      await flushPendingItemSaves();
      setLoadingBatch(true);
      try {
        const res = await api<GenerationBatchResponse>("/api/ai/batches", {
          method: "POST",
          json: {
            title: title?.trim() || "未命名分镜故事",
            source: "UI_CROSS",
            providerId: defaultProviderId || null,
            modelId: defaultModelId || null,
            aspectRatio: "16:9",
            concurrency: 2,
            costOptions: { onlyDirty: true, pilotFirst: false, reuseSeed: false, n: 1 },
            items: [
              { title: "", shotSize: "", cameraAngle: "", prompt: "", chainPrev: false },
            ],
          },
        });
        setActiveBatch(res.batch);
        writeStoredActiveBatchId(userId, res.batch.id);
        await loadBatchList();
        return res.batch;
      } finally {
        setLoadingBatch(false);
      }
    },
    [defaultModelId, defaultProviderId, flushPendingItemSaves, loadBatchList, userId]
  );

  // Initial load: restore stored batch, or pick latest, or auto-create a starter storyboard
  React.useEffect(() => {
    let active = true;
    setLoadingList(true);
    loadBatchList()
      .then(async (items) => {
        if (!active) return;
        const storedId = readStoredActiveBatchId(userId);
        const preferred =
          (storedId ? items.find((b) => b.id === storedId) : undefined) ?? items[0];
        if (preferred) {
          setLoadingBatch(true);
          try {
            const detail = await api<{ batch: GenerationBatchDTO }>(
              `/api/ai/batches/${preferred.id}`
            );
            if (!active) return;
            setActiveBatch(detail.batch);
            writeStoredActiveBatchId(userId, detail.batch.id);
          } finally {
            if (active) setLoadingBatch(false);
          }
        } else {
          await createNewBatch("未命名分镜故事");
        }
      })
      .catch((err) => {
        if (active) toast.error(errorMessage(err, "加载分镜工作台失败"));
      })
      .finally(() => {
        if (active) setLoadingList(false);
      });

    return () => {
      active = false;
    };
  }, [createNewBatch, loadBatchList, userId]);

  // Clear pending timers on unmount
  React.useEffect(() => {
    const timers = pendingItemTimers.current;
    return () => {
      for (const timer of timers.values()) {
        window.clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  // Poll while batch is RUNNING
  React.useEffect(() => {
    if (!activeBatch) return;
    const prevStatus = prevBatchStatusRef.current;
    prevBatchStatusRef.current = activeBatch.status;

    if (prevStatus === "RUNNING" && activeBatch.status !== "RUNNING") {
      if (activeBatch.status === "SUCCEEDED") {
        toast.success(`批量分镜生成完成（${activeBatch.doneItems}/${activeBatch.totalItems} 格）`);
      } else if (activeBatch.status === "PAUSED") {
        toast.info(`批次已暂停（已完成 ${activeBatch.doneItems}/${activeBatch.totalItems} 格）`);
      } else if (activeBatch.status === "PARTIAL_FAILED") {
        toast.error(`批次部分失败（成功 ${activeBatch.doneItems}，失败 ${activeBatch.failedItems}）`);
      }
      void api<{ quota: UserQuotaSummary }>("/api/ai/providers")
        .then((res) => {
          if (res.quota) onQuotaChange?.(res.quota);
        })
        .catch(() => {});
    }

    if (activeBatch.status !== "RUNNING") return;

    const id = window.setInterval(() => {
      void fetchBatchDetail(activeBatch.id).catch(() => {});
    }, 1500);
    return () => window.clearInterval(id);
  }, [activeBatch, fetchBatchDetail, onQuotaChange]);

  const selectBatch = React.useCallback(
    async (batchId: string) => {
      await flushPendingItemSaves();
      setLoadingBatch(true);
      try {
        await fetchBatchDetail(batchId);
        writeStoredActiveBatchId(userId, batchId);
      } catch (err) {
        toast.error(errorMessage(err, "切换分镜故事失败"));
      } finally {
        setLoadingBatch(false);
      }
    },
    [fetchBatchDetail, flushPendingItemSaves, userId]
  );

  const deleteActiveBatch = React.useCallback(async () => {
    if (!activeBatch) return;
    await flushPendingItemSaves();
    const targetId = activeBatch.id;
    try {
      await api(`/api/ai/batches/${targetId}`, { method: "DELETE" });
      toast.success("已删除当前分镜故事");
      const items = await loadBatchList();
      if (items[0]) {
        await fetchBatchDetail(items[0].id);
        writeStoredActiveBatchId(userId, items[0].id);
      } else {
        await createNewBatch("未命名分镜故事");
      }
    } catch (err) {
      toast.error(errorMessage(err, "删除分镜故事失败"));
    }
  }, [activeBatch, createNewBatch, fetchBatchDetail, flushPendingItemSaves, loadBatchList, userId]);

  const patchBatch = React.useCallback(
    async (patch: PatchBatchInput) => {
      if (!activeBatch) return;
      const batchId = activeBatch.id;
      const prev = activeBatch;

      // Optimistic merge
      setActiveBatch((cur) => {
        if (!cur || cur.id !== batchId) return cur;
        return {
          ...cur,
          ...(patch.title !== undefined ? { title: patch.title } : {}),
          ...(patch.globalStylePrompt !== undefined
            ? { globalStylePrompt: patch.globalStylePrompt }
            : {}),
          ...(patch.globalBubbleStyle !== undefined
            ? { globalBubbleStyle: patch.globalBubbleStyle }
            : {}),
          ...(patch.globalRefs !== undefined ? { globalRefs: patch.globalRefs } : {}),
          ...(patch.providerId !== undefined ? { providerId: patch.providerId } : {}),
          ...(patch.modelId !== undefined ? { modelId: patch.modelId } : {}),
          ...(patch.aspectRatio !== undefined ? { aspectRatio: patch.aspectRatio } : {}),
          ...(patch.resolution !== undefined ? { resolution: patch.resolution } : {}),
          ...(patch.concurrency !== undefined ? { concurrency: patch.concurrency } : {}),
          ...(patch.costOptions !== undefined
            ? { costOptions: { ...cur.costOptions, ...patch.costOptions } }
            : {}),
        };
      });

      setSaving(true);
      try {
        const res = await api<{ batch: GenerationBatchDTO }>(`/api/ai/batches/${batchId}`, {
          method: "PATCH",
          json: patch,
        });
        setActiveBatch(res.batch);
        setBatches((list) =>
          list.map((b) => (b.id === res.batch.id ? { ...b, ...res.batch, items: undefined } : b))
        );
      } catch (err) {
        setActiveBatch(prev);
        toast.error(errorMessage(err, "保存全局设置失败"));
      } finally {
        setSaving(false);
      }
    },
    [activeBatch]
  );

  const patchItem = React.useCallback(
    async (
      itemId: string,
      patch: PatchBatchItemInput,
      options?: { immediate?: boolean }
    ) => {
      if (!activeBatch) return;
      const batchId = activeBatch.id;

      // Optimistic local state update (including DIRTY indicator on DONE panels when inputs change)
      const dirtiesDone =
        patch.prompt !== undefined ||
        patch.negativePrompt !== undefined ||
        patch.dialogue !== undefined ||
        patch.bubbleStyle !== undefined ||
        patch.shotSize !== undefined ||
        patch.cameraAngle !== undefined ||
        patch.chainPrev !== undefined ||
        patch.mutedGlobalRefIds !== undefined ||
        patch.panelRefs !== undefined;

      setActiveBatch((cur) => {
        if (!cur || cur.id !== batchId || !cur.items) return cur;
        return {
          ...cur,
          items: cur.items.map((it) => {
            if (it.id !== itemId) return it;
            const nextStatus = it.status === "DONE" && dirtiesDone ? "DIRTY" : it.status;
            return { ...it, ...patch, status: nextStatus };
          }),
        };
      });

      if (options?.immediate) {
        const timer = pendingItemTimers.current.get(itemId);
        if (timer !== undefined) {
          window.clearTimeout(timer);
          pendingItemTimers.current.delete(itemId);
        }
        const pending = pendingItemPatches.current.get(itemId);
        pendingItemPatches.current.delete(itemId);
        const merged = pending ? { ...pending.patch, ...patch } : patch;

        setSaving(true);
        try {
          const res = await api<{ batch: GenerationBatchDTO }>(
            `/api/ai/batches/${batchId}/items/${itemId}`,
            { method: "PATCH", json: merged }
          );
          setActiveBatch(res.batch);
        } catch (err) {
          toast.error(errorMessage(err, "保存分镜失败"));
          await fetchBatchDetail(batchId).catch(() => {});
        } finally {
          setSaving(false);
        }
        return;
      }

      const existing = pendingItemPatches.current.get(itemId);
      pendingItemPatches.current.set(itemId, {
        batchId,
        patch: { ...(existing?.patch ?? {}), ...patch },
      });
      const existingTimer = pendingItemTimers.current.get(itemId);
      if (existingTimer !== undefined) {
        window.clearTimeout(existingTimer);
      }
      const timer = window.setTimeout(() => {
        pendingItemTimers.current.delete(itemId);
        const payload = pendingItemPatches.current.get(itemId);
        if (!payload) return;
        pendingItemPatches.current.delete(itemId);
        setSaving(true);
        void api<{ batch: GenerationBatchDTO }>(
          `/api/ai/batches/${payload.batchId}/items/${itemId}`,
          { method: "PATCH", json: payload.patch }
        )
          .then((res) => {
            setActiveBatch((cur) => (cur?.id === res.batch.id ? res.batch : cur));
          })
          .catch((err) => {
            toast.error(errorMessage(err, "自动保存分镜失败"));
          })
          .finally(() => {
            setSaving(false);
          });
      }, 450);
      pendingItemTimers.current.set(itemId, timer);
    },
    [activeBatch, fetchBatchDetail]
  );

  const addItem = React.useCallback(
    async (opts?: { insertAfterItemId?: string; seed?: Partial<PatchBatchItemInput> }) => {
      if (!activeBatch) return null;
      await flushPendingItemSaves();
      try {
        const res = await api<{ batch: GenerationBatchDTO }>(
          `/api/ai/batches/${activeBatch.id}/items`,
          {
            method: "POST",
            json: {
              title: opts?.seed?.title ?? "",
              shotSize: opts?.seed?.shotSize ?? "",
              cameraAngle: opts?.seed?.cameraAngle ?? "",
              prompt: opts?.seed?.prompt ?? "",
              negativePrompt: opts?.seed?.negativePrompt ?? "",
              dialogue: opts?.seed?.dialogue ?? "",
              chainPrev: opts?.seed?.chainPrev ?? true,
              mutedGlobalRefIds: opts?.seed?.mutedGlobalRefIds ?? [],
              panelRefs: opts?.seed?.panelRefs ?? [],
              ...(opts?.insertAfterItemId ? { insertAfterItemId: opts.insertAfterItemId } : {}),
            },
          }
        );
        setActiveBatch(res.batch);
        return res.batch;
      } catch (err) {
        toast.error(errorMessage(err, "新增分镜失败"));
        return null;
      }
    },
    [activeBatch, flushPendingItemSaves]
  );

  const duplicateItem = React.useCallback(
    async (item: GenerationBatchItemDTO) => {
      return addItem({
        insertAfterItemId: item.id,
        seed: {
          title: item.title ? `${item.title} (副本)` : "分镜副本",
          shotSize: item.shotSize,
          cameraAngle: item.cameraAngle,
          prompt: item.prompt,
          negativePrompt: item.negativePrompt,
          dialogue: item.dialogue,
          chainPrev: item.chainPrev,
          mutedGlobalRefIds: item.mutedGlobalRefIds,
          panelRefs: item.panelRefs,
        },
      });
    },
    [addItem]
  );

  const deleteItem = React.useCallback(
    async (itemId: string) => {
      if (!activeBatch) return null;
      await flushPendingItemSaves();
      try {
        const res = await api<{ batch: GenerationBatchDTO }>(
          `/api/ai/batches/${activeBatch.id}/items/${itemId}`,
          { method: "DELETE" }
        );
        setActiveBatch(res.batch);
        return res.batch;
      } catch (err) {
        toast.error(errorMessage(err, "删除分镜失败"));
        return null;
      }
    },
    [activeBatch, flushPendingItemSaves]
  );

  const moveItem = React.useCallback(
    async (index: number, delta: -1 | 1) => {
      if (!activeBatch?.items) return;
      const items = activeBatch.items;
      const targetIndex = index + delta;
      if (targetIndex < 0 || targetIndex >= items.length) return;
      await flushPendingItemSaves();
      const next = [...items];
      const [moved] = next.splice(index, 1);
      next.splice(targetIndex, 0, moved);
      try {
        const res = await api<{ batch: GenerationBatchDTO }>(
          `/api/ai/batches/${activeBatch.id}/items`,
          {
            method: "PUT",
            json: { itemIds: next.map((i) => i.id) },
          }
        );
        setActiveBatch(res.batch);
      } catch (err) {
        toast.error(errorMessage(err, "调整分镜顺序失败"));
      }
    },
    [activeBatch, flushPendingItemSaves]
  );

  const applyPanelPatches = React.useCallback(
    async (
      patches: Array<{ itemId: string; patch: PatchBatchItemInput }>,
      options?: { globalStylePrompt?: string }
    ): Promise<GenerationBatchDTO | null> => {
      if (!activeBatch) return null;
      const batchId = activeBatch.id;
      await flushPendingItemSaves();
      setSaving(true);
      try {
        let latestBatch: GenerationBatchDTO | null = null;
        if (options?.globalStylePrompt !== undefined) {
          const batchRes = await api<{ batch: GenerationBatchDTO }>(
            `/api/ai/batches/${batchId}`,
            {
              method: "PATCH",
              json: { globalStylePrompt: options.globalStylePrompt },
            }
          );
          latestBatch = batchRes.batch;
        }
        for (const entry of patches) {
          const timer = pendingItemTimers.current.get(entry.itemId);
          if (timer !== undefined) {
            window.clearTimeout(timer);
            pendingItemTimers.current.delete(entry.itemId);
          }
          pendingItemPatches.current.delete(entry.itemId);
          const itemRes = await api<{ batch: GenerationBatchDTO }>(
            `/api/ai/batches/${batchId}/items/${entry.itemId}`,
            {
              method: "PATCH",
              json: entry.patch,
            }
          );
          latestBatch = itemRes.batch;
        }
        if (latestBatch) {
          setActiveBatch(latestBatch);
          setBatches((list) =>
            list.map((b) =>
              b.id === latestBatch!.id ? { ...b, ...latestBatch!, items: undefined } : b
            )
          );
        }
        const changedCount = patches.length;
        if (changedCount > 0 && options?.globalStylePrompt !== undefined) {
          toast.success(`已更新画风前缀及 ${changedCount} 个分镜格`);
        } else if (changedCount > 0) {
          toast.success(`已更新 ${changedCount} 个分镜格`);
        } else if (options?.globalStylePrompt !== undefined) {
          toast.success("已更新全话共享画风前缀");
        }
        return latestBatch;
      } catch (err) {
        toast.error(errorMessage(err, "应用 AI 修改建议失败"));
        await fetchBatchDetail(batchId).catch(() => {});
        return null;
      } finally {
        setSaving(false);
      }
    },
    [activeBatch, fetchBatchDetail, flushPendingItemSaves]
  );

  const applyNewPanels = React.useCallback(
    async (
      panels: Array<Partial<PatchBatchItemInput>>,
      options: { mode: "append" | "replace_drafts"; globalStylePrompt?: string }
    ): Promise<{ batch: GenerationBatchDTO | null; addedItemIds: string[] }> => {
      if (!activeBatch || panels.length === 0) {
        return { batch: activeBatch, addedItemIds: [] };
      }
      const batchId = activeBatch.id;
      await flushPendingItemSaves();
      setSaving(true);
      try {
        const draftIdsToDelete =
          options.mode === "replace_drafts"
            ? (activeBatch.items ?? [])
                .filter((it) => it.status === "DRAFT" && !it.outputMediaId)
                .map((it) => it.id)
            : [];

        let latestBatch: GenerationBatchDTO | null = activeBatch;
        if (options.globalStylePrompt !== undefined) {
          const batchRes = await api<{ batch: GenerationBatchDTO }>(
            `/api/ai/batches/${batchId}`,
            {
              method: "PATCH",
              json: { globalStylePrompt: options.globalStylePrompt },
            }
          );
          latestBatch = batchRes.batch;
        }

        const existingIds = new Set((latestBatch?.items ?? []).map((it) => it.id));
        const addedItemIds: string[] = [];

        for (const panel of panels) {
          const res = await api<{ batch: GenerationBatchDTO }>(
            `/api/ai/batches/${batchId}/items`,
            {
              method: "POST",
              json: {
                title: panel.title ?? "",
                shotSize: panel.shotSize ?? "",
                cameraAngle: panel.cameraAngle ?? "",
                prompt: panel.prompt ?? "",
                negativePrompt: panel.negativePrompt ?? "",
                dialogue: panel.dialogue ?? "",
                chainPrev: panel.chainPrev ?? true,
                mutedGlobalRefIds: [],
                panelRefs: [],
              },
            }
          );
          latestBatch = res.batch;
          for (const it of res.batch.items ?? []) {
            if (!existingIds.has(it.id)) {
              existingIds.add(it.id);
              addedItemIds.push(it.id);
            }
          }
        }

        // Delete old ungenerated draft items AFTER inserting new panels so the batch never hits empty state
        for (const oldId of draftIdsToDelete) {
          const delRes = await api<{ batch: GenerationBatchDTO }>(
            `/api/ai/batches/${batchId}/items/${oldId}`,
            { method: "DELETE" }
          );
          latestBatch = delRes.batch;
        }

        if (latestBatch) {
          setActiveBatch(latestBatch);
          setBatches((list) =>
            list.map((b) =>
              b.id === latestBatch!.id ? { ...b, ...latestBatch!, items: undefined } : b
            )
          );
        }
        toast.success(
          options.mode === "replace_drafts" && draftIdsToDelete.length > 0
            ? `已写入 ${addedItemIds.length} 格新分镜并替换 ${draftIdsToDelete.length} 格草稿`
            : `已追加 ${addedItemIds.length} 格新分镜`
        );
        return { batch: latestBatch, addedItemIds };
      } catch (err) {
        toast.error(errorMessage(err, "写入分镜草稿失败"));
        await fetchBatchDetail(batchId).catch(() => {});
        return { batch: null, addedItemIds: [] };
      } finally {
        setSaving(false);
      }
    },
    [activeBatch, fetchBatchDetail, flushPendingItemSaves]
  );

  const runAction = React.useCallback(
    async (
      action: GenerationBatchAction,
      opts?: { itemId?: string; pilotFirst?: boolean; onlyDirty?: boolean }
    ) => {
      if (!activeBatch) return null;
      await flushPendingItemSaves();
      setActionBusy(true);
      try {
        const res = await api<GenerationBatchResponse>(
          `/api/ai/batches/${activeBatch.id}/actions`,
          {
            method: "POST",
            json: {
              action,
              ...(opts?.itemId ? { itemId: opts.itemId } : {}),
              ...(opts?.pilotFirst !== undefined ? { pilotFirst: opts.pilotFirst } : {}),
              ...(opts?.onlyDirty !== undefined ? { onlyDirty: opts.onlyDirty } : {}),
            },
          }
        );
        setActiveBatch(res.batch);
        if (res.quota) onQuotaChange?.(res.quota);
        if (res.pausedReason === "QUOTA_EXCEEDED") {
          toast.warning("今日共享配额已耗尽，批次已暂停");
        } else if (action === "pause") {
          toast.info("正在暂停批次…");
        } else if (action === "cancel") {
          toast.info("正在取消批次…");
        } else if (res.started) {
          toast.success(action === "run_item" ? "已开始重绘当前格" : "已启动批量生图任务");
        } else {
          toast.info("没有需要生成的待生格");
        }
        return res;
      } catch (err) {
        toast.error(errorMessage(err, "执行批量动作失败"));
        return null;
      } finally {
        setActionBusy(false);
      }
    },
    [activeBatch, flushPendingItemSaves, onQuotaChange]
  );

  const selectItemCandidate = React.useCallback(
    async (jobId: string, candidateIndex: number) => {
      if (!activeBatch) return;
      try {
        const res = await api<{ job: GenerationJobDTO; quota: UserQuotaSummary }>(
          `/api/ai/jobs/${jobId}`,
          {
            method: "PATCH",
            json: { candidateIndex },
          }
        );
        if (res.quota) onQuotaChange?.(res.quota);
        setActiveBatch((cur) => {
          if (!cur?.items) return cur;
          return {
            ...cur,
            items: cur.items.map((it) =>
              it.jobId === jobId
                ? {
                    ...it,
                    job: res.job,
                    outputMediaId: res.job.outputMediaId,
                    outputMedia: res.job.outputMedia,
                  }
                : it
            ),
          };
        });
      } catch (err) {
        toast.error(errorMessage(err, "切换候选结果失败"));
      }
    },
    [activeBatch, onQuotaChange]
  );

  const publishPanels = React.useCallback(
    async (targetItems: GenerationBatchItemDTO[]) => {
      if (!activeBatch) return 0;
      const doneItems = targetItems.filter((it) => it.status === "DONE" && it.outputMediaId);
      if (doneItems.length === 0) {
        toast.info("没有已完成的分镜可入库");
        return 0;
      }
      setPublishing(true);
      let okCount = 0;
      try {
        for (const item of doneItems) {
          const title = `${activeBatch.title} · ${item.code}${item.title ? ` ${item.title}` : ""}`;
          await api<PromptItemDTO>("/api/prompts", {
            method: "POST",
            json: {
              title: title.slice(0, 120),
              category: "FULL",
              visibility: "PRIVATE",
              promptZh: item.prompt,
              promptEn: "",
              negativePrompt: item.negativePrompt,
              notes: item.dialogue ? `对白：${item.dialogue}` : "",
              modelHint: activeBatch.modelId || null,
              aspectRatio: activeBatch.aspectRatio || null,
              coverMediaId: item.outputMediaId,
              sourceType: "GENERATED",
              generationJobId: item.jobId,
              deduplicateGeneration: true,
            },
          });
          okCount += 1;
        }
        toast.success(`已将 ${okCount} 格分镜入库至参考库（私密）`);
        return okCount;
      } catch (err) {
        toast.error(errorMessage(err, `已入库 ${okCount} 格，后续入库失败`));
        return okCount;
      } finally {
        setPublishing(false);
      }
    },
    [activeBatch]
  );

  const downloadBatchZip = React.useCallback(async () => {
    if (!activeBatch?.items) return;
    const doneItems = activeBatch.items.filter(
      (it) => it.status === "DONE" && it.outputMedia?.url
    );
    if (doneItems.length === 0) {
      toast.info("暂无已完成分镜图片可供打包下载");
      return;
    }
    setDownloadingZip(true);
    try {
      const entries: Array<{ name: string; data: Uint8Array }> = [];
      for (const item of doneItems) {
        const res = await fetch(item.outputMedia!.url, { credentials: "same-origin" });
        if (!res.ok) continue;
        const buf = new Uint8Array(await res.arrayBuffer());
        const ext = guessExtFromMime(item.outputMedia?.mimeType);
        const label = sanitizeFilename(item.title || "panel");
        entries.push({
          name: `${item.code}_${label}.${ext}`,
          data: buf,
        });
      }

      const manifest = {
        id: activeBatch.id,
        title: activeBatch.title,
        globalStylePrompt: activeBatch.globalStylePrompt,
        aspectRatio: activeBatch.aspectRatio,
        modelId: activeBatch.modelId,
        panels: activeBatch.items.map((it) => ({
          code: it.code,
          title: it.title,
          shotSize: it.shotSize,
          cameraAngle: it.cameraAngle,
          prompt: it.prompt,
          dialogue: it.dialogue,
          chainPrev: it.chainPrev,
          status: it.status,
          outputMediaId: it.outputMediaId,
        })),
      };
      entries.push({
        name: "storyboard.json",
        data: new TextEncoder().encode(JSON.stringify(manifest, null, 2)),
      });

      const zipBytes = buildStoreZip(entries);
      const blob = new Blob([zipBytes.buffer as ArrayBuffer], { type: "application/zip" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${sanitizeFilename(activeBatch.title)}.zip`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      toast.success(`已导出 ${entries.length - 1} 张分镜与脚本清单`);
    } catch (err) {
      toast.error(errorMessage(err, "打包下载失败"));
    } finally {
      setDownloadingZip(false);
    }
  }, [activeBatch]);

  return {
    batches,
    activeBatch,
    loadingList,
    loadingBatch,
    saving,
    actionBusy,
    publishing,
    downloadingZip,
    createNewBatch,
    selectBatch,
    deleteActiveBatch,
    refreshActiveBatch: () =>
      activeBatch ? fetchBatchDetail(activeBatch.id) : Promise.resolve(null),
    patchBatch,
    patchItem,
    flushPendingItemSaves,
    addItem,
    duplicateItem,
    deleteItem,
    moveItem,
    applyPanelPatches,
    applyNewPanels,
    runAction,
    selectItemCandidate,
    publishPanels,
    downloadBatchZip,
  };
}
