"use client";

import * as React from "react";
import { ArrowDown, ArrowUp, Plus, RotateCcw, Save, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  PROMPT_CATEGORIES,
  type PromptsListResponse,
  type QuickTagConfigMap,
  type TagDTO,
  type TagsListResponse,
} from "@/types/api";
import { api, errorMessage } from "@/hooks/api";
import {
  fetchQuickTagsConfig,
  getDefaultQuickTagsConfig,
  saveQuickTagsConfig,
} from "@/lib/quick-tags-client";
import { getCategoryMeta } from "@/components/labels";
import { cn } from "@/lib/utils";

type DragPayload =
  | { source: "quick"; index: number; tag: string }
  | { source: "pool"; tag: string };

export function TagsPanel() {
  const [scope, setScope] = React.useState<string>("ALL");
  const [extraCategories, setExtraCategories] = React.useState<string[]>([]);
  const [draft, setDraft] = React.useState<QuickTagConfigMap>(() => getDefaultQuickTagsConfig());
  const [savedSnapshot, setSavedSnapshot] = React.useState<QuickTagConfigMap>(() =>
    getDefaultQuickTagsConfig()
  );
  const [scopeTags, setScopeTags] = React.useState<TagDTO[]>([]);
  const [loadingTags, setLoadingTags] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [poolSearch, setPoolSearch] = React.useState("");
  const [dragOver, setDragOver] = React.useState(false);

  // Load current quick-tags config + discover dynamic categories
  React.useEffect(() => {
    let active = true;
    fetchQuickTagsConfig().then((cfg) => {
      if (!active) return;
      setDraft(cfg);
      setSavedSnapshot(cfg);
    });

    api<PromptsListResponse>("/api/prompts?pageSize=1")
      .then((res) => {
        if (!active || !res?.categoryCounts) return;
        const builtins = new Set<string>(PROMPT_CATEGORIES);
        const extras = Object.keys(res.categoryCounts).filter(
          (k) => k !== "ALL" && !builtins.has(k) && res.categoryCounts[k] > 0
        );
        setExtraCategories(extras);
      })
      .catch(() => {
        /* non-blocking */
      });

    return () => {
      active = false;
    };
  }, []);

  // Load visible tags for active scope
  React.useEffect(() => {
    let active = true;
    setLoadingTags(true);
    const qs = scope !== "ALL" ? `?category=${encodeURIComponent(scope)}` : "";
    api<TagsListResponse>(`/api/tags${qs}`)
      .then((res) => {
        if (active) setScopeTags(res.items);
      })
      .catch((err) => {
        if (active) toast.error(errorMessage(err, "加载标签列表失败"));
      })
      .finally(() => {
        if (active) setLoadingTags(false);
      });

    return () => {
      active = false;
    };
  }, [scope]);

  const scopes = React.useMemo(() => {
    const keys = [...PROMPT_CATEGORIES, ...extraCategories];
    return [
      { key: "ALL", zh: "全部", color: "#e8be6a", dotClass: "" },
      ...keys.map((k) => {
        const meta = getCategoryMeta(k);
        return { key: k, zh: meta.zh, color: "", dotClass: meta.dot };
      }),
    ];
  }, [extraCategories]);

  const dirty = React.useMemo(
    () => JSON.stringify(draft) !== JSON.stringify(savedSnapshot),
    [draft, savedSnapshot]
  );

  const quickList = draft[scope] ?? [];

  const tagCountMap = React.useMemo(() => {
    const map = new Map<string, number>();
    for (const t of scopeTags) {
      if (t.name === "PoseWear") continue;
      map.set(t.name.toLowerCase(), t.promptCount ?? 0);
    }
    return map;
  }, [scopeTags]);

  const quickLowerSet = React.useMemo(
    () => new Set(quickList.map((t) => t.toLowerCase())),
    [quickList]
  );

  const availablePool = React.useMemo(() => {
    const q = poolSearch.trim().toLowerCase();
    return scopeTags
      .filter((t) => {
        if (t.name === "PoseWear") return false;
        if ((t.promptCount ?? 0) <= 0) return false;
        if (quickLowerSet.has(t.name.toLowerCase())) return false;
        if (q && !t.name.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => (b.promptCount ?? 0) - (a.promptCount ?? 0) || a.name.localeCompare(b.name, "zh-CN"));
  }, [scopeTags, quickLowerSet, poolSearch]);

  // Live preview of center quick tags + outer auto-filled tags (deduplicated)
  const previewTags = React.useMemo(() => {
    const hittingByLower = new Map<string, TagDTO>();
    for (const t of scopeTags) {
      if (t.name === "PoseWear" || (t.promptCount ?? 0) <= 0) continue;
      hittingByLower.set(t.name.toLowerCase(), t);
    }

    const seen = new Set<string>();
    const out: Array<{ name: string; count: number; isQuick: boolean }> = [];

    for (const name of quickList) {
      const hit = hittingByLower.get(name.toLowerCase());
      if (!hit) continue;
      const lower = hit.name.toLowerCase();
      if (seen.has(lower)) continue;
      seen.add(lower);
      out.push({ name: hit.name, count: hit.promptCount ?? 0, isQuick: true });
    }

    const rest: Array<{ name: string; count: number; isQuick: boolean }> = [];
    for (const hit of hittingByLower.values()) {
      const lower = hit.name.toLowerCase();
      if (seen.has(lower)) continue;
      seen.add(lower);
      rest.push({ name: hit.name, count: hit.promptCount ?? 0, isQuick: false });
    }
    rest.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "zh-CN"));
    return out.concat(rest);
  }, [scopeTags, quickList]);

  const updateCurrentQuickList = (updater: (list: string[]) => string[]) => {
    setDraft((prev) => ({
      ...prev,
      [scope]: updater([...(prev[scope] ?? [])]),
    }));
  };

  const addQuickTag = (name: string, targetIdx?: number) => {
    updateCurrentQuickList((list) => {
      if (list.some((x) => x.toLowerCase() === name.toLowerCase())) return list;
      if (typeof targetIdx === "number") {
        list.splice(targetIdx, 0, name);
      } else {
        list.push(name);
      }
      return list;
    });
  };

  const moveQuickTag = (idx: number, delta: -1 | 1) => {
    updateCurrentQuickList((list) => {
      const next = idx + delta;
      if (next < 0 || next >= list.length) return list;
      const [item] = list.splice(idx, 1);
      list.splice(next, 0, item);
      return list;
    });
  };

  const removeQuickTag = (idx: number) => {
    updateCurrentQuickList((list) => {
      list.splice(idx, 1);
      return list;
    });
  };

  const handleDropAt = (e: React.DragEvent, targetIdx?: number) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(false);

    const raw = e.dataTransfer.getData("text/plain");
    if (!raw) return;
    let payload: DragPayload | null = null;
    try {
      payload = JSON.parse(raw) as DragPayload;
    } catch {
      return;
    }
    if (!payload || !payload.tag) return;

    if (payload.source === "quick") {
      const from = payload.index;
      updateCurrentQuickList((list) => {
        if (from < 0 || from >= list.length) return list;
        const [moved] = list.splice(from, 1);
        const to = typeof targetIdx === "number" ? targetIdx : list.length;
        list.splice(to, 0, moved);
        return list;
      });
    } else if (payload.source === "pool") {
      addQuickTag(payload.tag, targetIdx);
    }
  };

  const handleResetScope = () => {
    const defaults = getDefaultQuickTagsConfig();
    setDraft((prev) => ({
      ...prev,
      [scope]: defaults[scope] ?? [],
    }));
    toast.info(`已恢复「${scope === "ALL" ? "全部" : getCategoryMeta(scope).zh}」默认快速标签草稿`);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await saveQuickTagsConfig(draft);
      setDraft(res.scopes);
      setSavedSnapshot(res.scopes);
      if (res.persistedToServer) {
        toast.success("快速标签栏配置已保存并全站生效");
      } else {
        toast.success("已应用到当前浏览器预览（后端持久化接口就绪后将自动同步全站）");
      }
    } catch (err) {
      toast.error(errorMessage(err, "保存快速标签配置失败"));
    } finally {
      setSaving(false);
    }
  };

  const activeScopeLabel = scope === "ALL" ? "全部" : getCategoryMeta(scope).zh;

  return (
    <div className="flex flex-col gap-4">
      {/* Scope bar + Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 border border-[#1f2735] bg-[#0c0f14] p-3 rounded-none">
        <div className="flex flex-wrap items-center gap-1.5">
          {scopes.map((sc) => {
            const active = scope === sc.key;
            return (
              <button
                key={sc.key}
                type="button"
                onClick={() => setScope(sc.key)}
                className={cn(
                  "inline-flex items-center gap-1.5 border px-2.5 py-1.5 text-xs transition-colors rounded-none",
                  active
                    ? "border-[#e8be6a] bg-[#e8be6a]/[0.14] text-[#e8be6a]"
                    : "border-[#2d384b] bg-[#121721] text-[#8c98ab] hover:border-[#e8be6a]/60 hover:text-[#eef2f7]"
                )}
              >
                <span
                  className={cn("size-1.5 shrink-0 rounded-none", sc.dotClass)}
                  style={sc.color ? { backgroundColor: sc.color } : undefined}
                />
                <span>{sc.zh}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2.5">
          <span
            className={cn(
              "font-mono text-[11px]",
              dirty ? "text-[#e8be6a]" : "text-[#566173]"
            )}
          >
            {dirty ? "● 有未保存修改" : "✓ 已同步"}
          </span>
          <button
            type="button"
            onClick={handleResetScope}
            className="inline-flex items-center gap-1.5 border border-[#2d384b] bg-[#121721] px-2.5 py-1.5 font-mono text-[11px] text-[#eef2f7] transition-colors hover:border-[#e8be6a] hover:text-[#e8be6a] rounded-none"
          >
            <RotateCcw className="size-3" />
            恢复默认
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 border border-[#e8be6a] bg-[#e8be6a]/[0.14] px-3 py-1.5 font-mono text-[11px] text-[#e8be6a] transition-colors hover:bg-[#e8be6a] hover:text-[#07080b] disabled:opacity-50 rounded-none"
          >
            <Save className="size-3" />
            {saving ? "保存中…" : "保存并应用"}
          </button>
        </div>
      </div>

      {/* Two-column drag & drop editor */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Left: Pinned Quick Tags */}
        <div className="relative flex flex-col border border-[#1f2735] bg-[#0c0f14] rounded-none">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-0 left-0 z-10 h-2 w-2 border-t border-l border-[#e8be6a]"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-0 bottom-0 z-10 h-2 w-2 border-r border-b border-[#38bdf8]"
          />

          <div className="flex items-center justify-between border-b border-[#1f2735] bg-[#07080b]/70 px-3.5 py-2.5">
            <span className="font-mono text-xs font-semibold text-[#eef2f7]">
              快速标签栏 — [{activeScopeLabel}]
            </span>
            <span className="font-mono text-[11px] text-[#566173]">{quickList.length} 项置顶</span>
          </div>

          <div className="flex flex-1 flex-col gap-3 p-3.5">
            <p className="font-mono text-[11px] text-[#8c98ab]">
              从右侧拖入标签、上下拖拽调整顺序，或点击箭头调节。移出仅改变展示位置，不删除素材原有标签关联。
            </p>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => handleDropAt(e)}
              className={cn(
                "flex min-h-[220px] flex-col gap-1.5 border border-dashed p-2.5 transition-colors rounded-none",
                dragOver
                  ? "border-[#e8be6a] bg-[#e8be6a]/[0.05]"
                  : "border-[#2d384b] bg-[#07080b]"
              )}
            >
              {quickList.length === 0 ? (
                <div className="flex flex-1 items-center justify-center py-10 font-mono text-xs text-[#566173]">
                  暂无快速标签，从右侧拖入或点击「加入」
                </div>
              ) : (
                quickList.map((tagName, idx) => {
                  const cnt = tagCountMap.get(tagName.toLowerCase()) ?? 0;
                  return (
                    <div
                      key={tagName}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.effectAllowed = "move";
                        e.dataTransfer.setData(
                          "text/plain",
                          JSON.stringify({ source: "quick", index: idx, tag: tagName } satisfies DragPayload)
                        );
                      }}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => handleDropAt(e, idx)}
                      className="flex cursor-grab items-center justify-between gap-2 border border-[#2d384b] bg-[#121721] px-2.5 py-1.5 hover:border-[#e8be6a] rounded-none"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="w-6 font-mono text-[10px] text-[#e8be6a]">
                          #{String(idx + 1).padStart(2, "0")}
                        </span>
                        <span className="truncate text-xs font-medium text-[#eef2f7]">
                          {tagName}
                        </span>
                        <span className="font-mono text-[10px] tabular-nums text-[#566173]">
                          ({cnt})
                        </span>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveQuickTag(idx, -1)}
                          title="上移"
                          className="border border-[#2d384b] bg-[#07080b] p-1 text-[#8c98ab] hover:border-[#e8be6a] hover:text-[#e8be6a] disabled:opacity-30 rounded-none"
                        >
                          <ArrowUp className="size-3" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === quickList.length - 1}
                          onClick={() => moveQuickTag(idx, 1)}
                          title="下移"
                          className="border border-[#2d384b] bg-[#07080b] p-1 text-[#8c98ab] hover:border-[#e8be6a] hover:text-[#e8be6a] disabled:opacity-30 rounded-none"
                        >
                          <ArrowDown className="size-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeQuickTag(idx)}
                          title="从快速栏移出"
                          className="border border-[#2d384b] bg-[#07080b] p-1 text-[#8c98ab] hover:border-[#fb7185] hover:text-[#fb7185] rounded-none"
                        >
                          <Trash2 className="size-3" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Live Center-Out Preview */}
            <div className="border-t border-[#1f2735] pt-3">
              <div className="mb-2 font-mono text-[11px] text-[#8c98ab]">
                画廊次级面板预览：中心快速栏 + 外圈按可见数量降序自动补齐（去重）
              </div>
              <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
                {previewTags.length === 0 ? (
                  <span className="font-mono text-[11px] text-[#566173]">当前分类暂无命中标签</span>
                ) : (
                  previewTags.map((t) => (
                    <span
                      key={t.name}
                      className={cn(
                        "inline-flex items-center gap-1.5 border px-2 py-0.5 text-[11px] rounded-none",
                        t.isQuick
                          ? "border-[#e8be6a]/50 bg-[#07080b] text-[#e8be6a]"
                          : "border-[#1f2735] bg-[#07080b] text-[#8c98ab]"
                      )}
                    >
                      <span>{t.isQuick ? `★ ${t.name}` : t.name}</span>
                      <span className="font-mono text-[10px] opacity-70">{t.count}</span>
                    </span>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Right: Available Tags Pool */}
        <div className="relative flex flex-col border border-[#1f2735] bg-[#0c0f14] rounded-none">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-0 left-0 z-10 h-2 w-2 border-t border-l border-[#e8be6a]"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-0 bottom-0 z-10 h-2 w-2 border-r border-b border-[#38bdf8]"
          />

          <div className="flex items-center justify-between border-b border-[#1f2735] bg-[#07080b]/70 px-3.5 py-2.5">
            <span className="font-mono text-xs font-semibold text-[#eef2f7]">
              已有标签池（当前分类可见素材）
            </span>
            <span className="font-mono text-[11px] text-[#566173]">
              {loadingTags ? "加载中…" : `${availablePool.length} 项可选`}
            </span>
          </div>

          <div className="flex flex-1 flex-col gap-3 p-3.5">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-[#566173]" />
              <input
                type="search"
                value={poolSearch}
                onChange={(e) => setPoolSearch(e.target.value)}
                placeholder="过滤标签池…"
                className="h-9 w-full border border-[#2d384b] bg-[#07080b] pr-3 pl-8 font-mono text-xs text-[#eef2f7] placeholder:text-[#566173] outline-none focus:border-[#e8be6a] rounded-none"
              />
            </div>

            <div className="flex max-h-[380px] flex-wrap content-start gap-2 overflow-y-auto">
              {!loadingTags && availablePool.length === 0 ? (
                <div className="w-full py-10 text-center font-mono text-xs text-[#566173]">
                  没有可添加的标签
                </div>
              ) : (
                availablePool.map((t) => (
                  <div
                    key={t.id}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.effectAllowed = "copy";
                      e.dataTransfer.setData(
                        "text/plain",
                        JSON.stringify({ source: "pool", tag: t.name } satisfies DragPayload)
                      );
                    }}
                    className="inline-flex cursor-grab items-center gap-2 border border-[#2d384b] bg-[#121721] px-2.5 py-1.5 text-xs text-[#eef2f7] hover:border-[#38bdf8] rounded-none"
                  >
                    <span>{t.name}</span>
                    <span className="font-mono text-[10px] tabular-nums text-[#566173]">
                      {t.promptCount ?? 0}
                    </span>
                    <button
                      type="button"
                      onClick={() => addQuickTag(t.name)}
                      className="inline-flex items-center gap-0.5 border border-[#2d384b] bg-[#07080b] px-1.5 py-0.5 font-mono text-[10px] text-[#8c98ab] hover:border-[#e8be6a] hover:text-[#e8be6a] rounded-none"
                    >
                      <Plus className="size-2.5" />
                      加入
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
