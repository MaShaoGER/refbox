"use client";

import * as React from "react";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { toast } from "sonner";
import { useCategoryCatalog } from "@/components/category-catalog";
import { openCreateReference } from "@/components/gallery/events";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { LoadingImage } from "@/components/ui/loading-image";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api, ApiError, errorMessage } from "@/hooks/api";
import type {
  AdminStorageListResponse,
  ExternalArtwork,
  ExternalArtworkSearchResponse,
  PromptItemDTO,
  StorageSourceDTO,
} from "@/types/api";
import { PanelError, PanelHeader } from "./shared";
import { PixabaySearchPanel } from "./pixabay-search-panel";

const endpoint = "/api/admin/external-artworks";
const maxSelection = 20;

type ImportedArtwork = { artwork: ExternalArtwork; promptId: string; status: "IMPORTED" | "EXISTS" };

export function ExternalArtworksPanel() {
  return (
    <div>
 <PanelHeader title="外部素材采集" />
 <Tabs defaultValue="cleveland">
 <TabsList aria-label="素材来源" className="mb-4">
 <TabsTrigger value="cleveland">克利夫兰艺术博物馆</TabsTrigger>
 <TabsTrigger value="pixabay">Pixabay</TabsTrigger>
        </TabsList>
 <TabsContent value="cleveland" forceMount className="data-[state=inactive]:hidden">
          <ClevelandArtworksPanel />
        </TabsContent>
 <TabsContent value="pixabay">
          <PixabaySearchPanel />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function ClevelandArtworksPanel() {
  const { categories } = useCategoryCatalog();
 const [category, setCategory] = React.useState("OUTFIT");
  const [sources, setSources] = React.useState<StorageSourceDTO[]>([]);
 const [sourceId, setSourceId] = React.useState("");
  const [sourceError, setSourceError] = React.useState<string | null>(null);
 const [query, setQuery] = React.useState("");
 const [submittedQuery, setSubmittedQuery] = React.useState("");
  const [results, setResults] = React.useState<ExternalArtworkSearchResponse | null>(null);
  const [searching, setSearching] = React.useState(false);
  const [searchError, setSearchError] = React.useState<string | null>(null);
  const [selected, setSelected] = React.useState(new Map<number, ExternalArtwork>());
  const [imported, setImported] = React.useState(new Map<number, ImportedArtwork>());
  const [failures, setFailures] = React.useState(new Map<number, string>());
  const [progress, setProgress] = React.useState<string | null>(null);
  const [reviewing, setReviewing] = React.useState<string | null>(null);
  const batchRequest = React.useRef<AbortController | null>(null);
  const importing = progress !== null;
  const selectedCategory = categories.some(({ key }) => key === category)
    ? category
 : categories[0]?.key ?? "";

  const loadSources = React.useCallback(async () => {
    setSourceError(null);
    try {
 const { items } = await api<AdminStorageListResponse>("/api/admin/storage");
      const enabled = items.filter((source) => source.isEnabled);
      setSources(enabled);
      setSourceId((current) => enabled.some(({ id }) => id === current)
        ? current
 : (enabled.find((source) => source.isDefault) ?? enabled[0])?.id ?? "");
    } catch (error) {
 setSourceError(errorMessage(error, "加载存储源失败"));
    }
  }, []);

  React.useEffect(() => {
    void loadSources();
    return () => batchRequest.current?.abort();
  }, [loadSources]);

  const search = async (keyword: string, page = 1) => {
    const q = keyword.trim();
    if (!q || searching || importing) return;
    setSearching(true);
    setSearchError(null);
    try {
      const params = new URLSearchParams({ q, page: String(page) });
      const response = await api<ExternalArtworkSearchResponse>(`${endpoint}?${params}`);
      setResults(response);
      setSubmittedQuery(q);
      setSelected((current) => {
        const next = new Map(current);
        for (const item of response.items) {
          if (item.importedPromptId) next.delete(item.id);
        }
        return next;
      });
    } catch (error) {
 setSearchError(errorMessage(error, "搜索失败"));
    } finally {
      setSearching(false);
    }
  };

  const toggleSelection = (item: ExternalArtwork) => {
    if (!selected.has(item.id) && selected.size >= maxSelection) {
      toast.info(`每批最多选择 ${maxSelection} 张图片`);
      return;
    }
    const next = new Map(selected);
    if (next.has(item.id)) next.delete(item.id);
    else next.set(item.id, item);
    setSelected(next);
  };

  const importSelected = async () => {
    if (batchRequest.current || !selected.size || !sourceId || !selectedCategory) return;
    const batch = [...selected.values()];
    const controller = new AbortController();
    batchRequest.current = controller;
    setFailures(new Map());
    try {
      for (const [index, artwork] of batch.entries()) {
        if (controller.signal.aborted) break;
        setProgress(`正在导入第 ${index + 1} / ${batch.length} 张`);
        try {
 const result = await api<Omit<ImportedArtwork, "artwork">>(endpoint, {
 method: "POST",
            json: { artworkId: artwork.id, storageSourceId: sourceId, category: selectedCategory },
            signal: controller.signal,
          });
          setImported((current) => new Map(current).set(artwork.id, { artwork, ...result }));
          setSelected((current) => {
            const next = new Map(current);
            next.delete(artwork.id);
            return next;
          });
        } catch (error) {
          if (controller.signal.aborted) break;
 setFailures((current) => new Map(current).set(artwork.id, errorMessage(error, "导入失败")));
          if (error instanceof ApiError && error.status === 429) break;
        }
      }
    } finally {
      batchRequest.current = null;
      setProgress(null);
    }
  };

  const review = async (promptId: string) => {
    setReviewing(promptId);
    try {
      const { item } = await api<{ item: PromptItemDTO }>(`/api/prompts/${encodeURIComponent(promptId)}`);
      openCreateReference(item);
    } catch (error) {
 toast.error(errorMessage(error, "无法打开参考"));
    } finally {
      setReviewing(null);
    }
  };

  return (
 <div className="min-w-0 space-y-4">
 <p className="text-sm text-muted">搜索 CC0 藏品图片，批量导入为私有参考。</p>
      <form
 className="flex items-end gap-2"
        onSubmit={(event) => { event.preventDefault(); void search(query); }}
      >
 <div className="min-w-0 flex-1">
 <label htmlFor="external-artwork-query" className="mb-1.5 block text-sm text-muted">搜索馆藏</label>
          <Input
 id="external-artwork-query"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            maxLength={100}
 placeholder="试试 robe、kimono 或 textile"
            disabled={importing}
          />
        </div>
 <Button type="submit" loading={searching} disabled={!query.trim() || importing}>
 <Search className="size-4" aria-hidden />
          搜索
        </Button>
      </form>

 {searchError && <p role="alert" className="text-sm text-red-300">{searchError}</p>}
      {sourceError && <PanelError message={sourceError} onRetry={() => void loadSources()} />}

      {(results || selected.size > 0 || imported.size > 0) && (
 <Card className="space-y-3 p-4">
 <div className="grid gap-3 sm:grid-cols-2">
            <div>
 <label htmlFor="external-artwork-category" className="mb-1.5 block text-sm text-muted">参考分类</label>
              <Select value={selectedCategory} onValueChange={setCategory} disabled={importing}>
 <SelectTrigger id="external-artwork-category"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {categories.map(({ key, label }) => <SelectItem key={key} value={key}>{label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
 <label htmlFor="external-artwork-storage" className="mb-1.5 block text-sm text-muted">目标存储</label>
              <Select value={sourceId} onValueChange={setSourceId} disabled={importing || !sources.length}>
 <SelectTrigger id="external-artwork-storage"><SelectValue placeholder="无可用存储源" /></SelectTrigger>
                <SelectContent>
                  {sources.map((source) => (
                    <SelectItem key={source.id} value={source.id}>
 {source.name}{source.type === "LOCAL" ? "" : ` · ${source.type}`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
 <div className="flex flex-wrap items-center justify-between gap-2">
 <p className="text-sm text-muted" role="status">
              {progress ?? `已选 ${selected.size} / ${maxSelection} 张，可跨页勾选`}
            </p>
 <div className="flex gap-2">
              {selected.size > 0 && (
 <Button type="button" variant="ghost" disabled={importing} onClick={() => {
                  setSelected(new Map());
                  setFailures(new Map());
                }}>清空</Button>
              )}
 <Button type="button" onClick={() => void importSelected()} loading={importing}
                disabled={!selected.size || !sourceId || !selectedCategory || searching}>
 {selected.size > 0 && [...selected.keys()].some((id) => failures.has(id)) ? "重试所选" : "导入为私有参考"}
              </Button>
            </div>
          </div>
          {[...selected.values()].filter(({ id }) => failures.has(id)).map(({ id, title }) => (
 <p key={id} className="text-sm text-red-300" role="alert">{title} · {failures.get(id)}</p>
          ))}
          {imported.size > 0 && (
 <details className="border-t border-line pt-3" open>
 <summary className="cursor-pointer text-sm text-fg">本次处理 {imported.size} 张</summary>
 <ul className="mt-2 space-y-1">
                {[...imported.values()].map(({ artwork, promptId, status }) => (
 <li key={artwork.id} className="flex items-center justify-between gap-3 text-sm text-muted">
 <span className="truncate">{artwork.title}{status === "EXISTS" ? " · 已存在" : ""}</span>
 <Button type="button" variant="secondary" size="sm"
                      onClick={() => void review(promptId)} loading={reviewing === promptId} disabled={!!reviewing}>
                      审核参考
                    </Button>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </Card>
      )}

      {results && (
 <div className="space-y-3" aria-busy={searching}>
          {results.items.length === 0 && (
 <p className="rounded-none border border-line p-5 text-sm text-muted">本页没有可导入的 CC0 图片。</p>
          )}
 <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
            {results.items.map((item) => {
              const promptId = imported.get(item.id)?.promptId ?? item.importedPromptId;
              return (
 <Card key={item.id} className="flex min-w-0 flex-col overflow-hidden">
 <LoadingImage src={item.previewUrl} alt={item.title} loading="lazy" compact
 className="aspect-[4/3] h-auto bg-g0" />
 <div className="flex flex-1 flex-col justify-between gap-2 p-3">
                    <div>
 <h3 className="line-clamp-2 text-sm font-medium text-fg" title={item.title}>{item.title}</h3>
 <p className="mt-1 truncate text-xs text-muted" title={item.creator ?? undefined}>
 {[item.creator, "CC0"].filter(Boolean).join(" · ")}
                      </p>
                    </div>
 <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
 <a href={item.originalUrl} target="_blank" rel="noopener noreferrer"
 className="text-muted underline underline-offset-4 hover:text-fg">原作</a>
                      {promptId ? (
 <button type="button" onClick={() => void review(promptId)} disabled={!!reviewing}
 className="text-accent underline underline-offset-4 disabled:opacity-60">已入库 · 审核</button>
                      ) : (
 <label className="flex items-center gap-1.5 text-fg">
 <input type="checkbox" className="size-4 accent-accent" checked={selected.has(item.id)}
                            disabled={importing || searching} onChange={() => toggleSelection(item)}
                            aria-label={`选择 ${item.title}`} />
                          选入本批
                        </label>
                      )}
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
 <div className="flex items-center justify-between gap-3">
 <Button type="button" size="sm" variant="secondary" disabled={results.page <= 1 || searching || importing}
              onClick={() => void search(submittedQuery, results.page - 1)}>
 <ChevronLeft className="size-4" aria-hidden /> 上一页
            </Button>
 <span className="truncate text-xs text-muted">{submittedQuery} · 第 {results.page} 页</span>
 <Button type="button" size="sm" variant="secondary" disabled={!results.hasNext || searching || importing}
              onClick={() => void search(submittedQuery, results.page + 1)}>
 下一页 <ChevronRight className="size-4" aria-hidden />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
