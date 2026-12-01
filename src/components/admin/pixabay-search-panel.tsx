"use client";

import * as React from "react";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { LoadingImage } from "@/components/ui/loading-image";
import { api, errorMessage } from "@/hooks/api";
import type { PixabayConfigStatus, PixabaySearchResponse } from "@/types/api";
import { PanelError } from "./shared";

const endpoint = "/api/admin/external-artworks/pixabay";

export function PixabaySearchPanel() {
  const [config, setConfig] = React.useState<PixabayConfigStatus | null>(null);
  const [configError, setConfigError] = React.useState<string | null>(null);
  const [editingKey, setEditingKey] = React.useState(false);
 const [keyInput, setKeyInput] = React.useState("");
  const [savingKey, setSavingKey] = React.useState(false);
  const [keyError, setKeyError] = React.useState<string | null>(null);
 const [query, setQuery] = React.useState("");
  const [result, setResult] = React.useState<{ query: string; response: PixabaySearchResponse } | null>(null);
  const [searching, setSearching] = React.useState(false);
  const [searchError, setSearchError] = React.useState<string | null>(null);

  const loadStatus = React.useCallback(async () => {
    setConfigError(null);
    try {
      setConfig(await api<PixabayConfigStatus>(endpoint));
    } catch (error) {
 setConfigError(errorMessage(error, "无法读取 Pixabay 配置状态"));
    }
  }, []);

  React.useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const saveKey = async () => {
    const key = keyInput.trim();
    if (!key || savingKey) return;
    setSavingKey(true);
    setKeyError(null);
    try {
 const status = await api<PixabayConfigStatus>(endpoint, { method: "PATCH", json: { key } });
      setConfig(status);
 setKeyInput("");
      setEditingKey(false);
      setSearchError(null);
 toast.success("Pixabay Key 已保存");
    } catch (error) {
 setKeyError(errorMessage(error, "保存 Pixabay Key 失败"));
    } finally {
      setSavingKey(false);
    }
  };

  const search = async (keyword: string, page = 1) => {
    const q = keyword.trim();
    if (!config?.configured || !q || searching || savingKey) return;
    setSearching(true);
    setSearchError(null);
    try {
      const params = new URLSearchParams({ q, page: String(page) });
      const response = await api<PixabaySearchResponse>(`${endpoint}?${params}`);
      setResult({ query: q, response });
    } catch (error) {
 setSearchError(errorMessage(error, "Pixabay 搜索失败"));
    } finally {
      setSearching(false);
    }
  };

  if (configError) return <PanelError message={configError} onRetry={() => void loadStatus()} />;
 if (!config) return <p role="status" className="text-sm text-muted">正在检查 Pixabay 配置…</p>;
  const showKeyForm = editingKey || !config.configured;
 const keyStatus = config.source === "PANEL" ? "面板已配置" : config.source === "ENV" ? "环境变量已配置" : "尚未配置";

  return (
 <div className="space-y-4">
 <Card className="space-y-3 p-4 text-sm">
 <div className="flex items-center justify-between gap-3">
 <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
 <span className="font-medium text-fg">Pixabay API Key</span>
 <span className="text-muted" role="status">{keyStatus}</span>
          </div>
          {!showKeyForm && (
 <Button type="button" size="sm" variant="secondary" onClick={() => setEditingKey(true)}>
              更换 Key
            </Button>
          )}
        </div>
        {showKeyForm && (
 <form className="space-y-2" onSubmit={(event) => {
            event.preventDefault();
            void saveKey();
          }}>
 <label htmlFor="pixabay-api-key" className="sr-only">新的 Pixabay API Key</label>
 <div className="flex flex-wrap gap-2">
 <Input id="pixabay-api-key" type="password" autoComplete="new-password" spellCheck={false}
                value={keyInput} onChange={(event) => setKeyInput(event.target.value)} maxLength={256}
 placeholder="粘贴 Pixabay API Key" disabled={savingKey} className="min-w-32 flex-1" />
              {config.configured && (
 <Button type="button" size="sm" variant="ghost" disabled={savingKey} onClick={() => {
                  setEditingKey(false);
 setKeyInput("");
                  setKeyError(null);
                }}>取消</Button>
              )}
 <Button type="submit" size="sm" loading={savingKey} disabled={!keyInput.trim()}>保存 Key</Button>
            </div>
 {keyError && <p role="alert" className="text-red-300">{keyError}</p>}
 <a href="https://pixabay.com/api/docs/" target="_blank" rel="noopener noreferrer"
 className="inline-block text-xs text-accent underline underline-offset-4">
              登录 Pixabay 查看 API Key
            </a>
          </form>
        )}
      </Card>
 {config.configured && <form className="flex items-end gap-2" onSubmit={(event) => {
        event.preventDefault();
        void search(query);
      }}>
 <div className="min-w-0 flex-1">
 <label htmlFor="pixabay-query" className="mb-1.5 block text-sm text-muted">搜索 Pixabay 照片</label>
 <Input id="pixabay-query" value={query} onChange={(event) => setQuery(event.target.value)}
 maxLength={100} placeholder="试试 人像、街拍 或 portrait" />
        </div>
 <Button type="submit" loading={searching} disabled={!query.trim() || savingKey}>
 <Search className="size-4" aria-hidden /> 搜索
        </Button>
      </form>}
 {searchError && <p role="alert" className="text-sm text-red-300">{searchError}</p>}

      {result && (
 <div className="space-y-3" aria-busy={searching}>
 {result.response.items.length === 0 && <p className="text-sm text-muted">本页没有可预览的照片。</p>}
 <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
            {result.response.items.map((item) => (
 <Card key={item.id} className="overflow-hidden">
 <a href={item.originalUrl} target="_blank" rel="noopener noreferrer" className="block">
 <LoadingImage src={item.previewUrl} alt={item.tags ? "" : "Pixabay 照片"} loading="lazy" compact
 retry={false} className="aspect-[4/3] h-auto bg-g0" />
 <div className="space-y-1 p-3">
 {item.tags && <p className="line-clamp-2 text-sm text-fg">{item.tags}</p>}
 <p className="truncate text-xs text-muted">{item.creator ? `${item.creator} · Pixabay` : "Pixabay"}</p>
 <span className="text-xs text-accent underline underline-offset-4">查看原页</span>
                  </div>
                </a>
              </Card>
            ))}
          </div>
 <div className="flex items-center justify-between gap-3">
 <Button type="button" size="sm" variant="secondary" disabled={result.response.page <= 1 || searching}
              onClick={() => void search(result.query, result.response.page - 1)}>
 <ChevronLeft className="size-4" aria-hidden /> 上一页
            </Button>
 <span className="truncate text-xs text-muted">{result.query} · 第 {result.response.page} 页</span>
 <Button type="button" size="sm" variant="secondary" disabled={!result.response.hasNext || searching}
              onClick={() => void search(result.query, result.response.page + 1)}>
 下一页 <ChevronRight className="size-4" aria-hidden />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
