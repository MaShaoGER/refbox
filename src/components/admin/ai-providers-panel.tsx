"use client";

import * as React from "react";
import {
  CheckCircle2,
  Cpu,
  KeyRound,
  Pencil,
  PlugZap,
  Plus,
  RefreshCw,
  Sparkles,
  Star,
  Trash2,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import type {
  AdminAiProvidersListResponse,
  AiProviderDTO,
  AiProviderTestResponse,
} from "@/types/api";
import { api, errorMessage } from "@/hooks/api";
import {
  AI_CAPABILITY_META,
  formatRelative,
  matchesProviderTab,
  type AiProviderFilterTab,
} from "@/components/labels";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { ConfirmDialog, PanelError, PanelHeader } from "./shared";
import { AiProviderDialog } from "@/components/ai/ai-provider-dialog";

export function AiProvidersPanel() {
  const [items, setItems] = React.useState<AiProviderDTO[] | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<AiProviderDTO | null>(null);
  const [activeTab, setActiveTab] = React.useState<AiProviderFilterTab>("ALL");
  const [deleteTarget, setDeleteTarget] =
    React.useState<AiProviderDTO | null>(null);
  const [testingId, setTestingId] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState<Record<string, boolean>>({});

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api<AdminAiProvidersListResponse>(
        "/api/admin/ai-providers"
      );
      setItems(res.items);
    } catch (err) {
      setError(errorMessage(err, "加载 AI 渠道失败"));
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  const handleTest = async (provider: AiProviderDTO) => {
    setTestingId(provider.id);
    try {
      const res = await api<AiProviderTestResponse>(
        `/api/admin/ai-providers/${encodeURIComponent(provider.id)}/test`,
        { method: "POST" }
      );
      if (res.provider) {
        setItems((prev) =>
          prev
            ? prev.map((p) => (p.id === provider.id ? res.provider! : p))
            : prev
        );
      }
      if (res.ok) {
        toast.success(`「${provider.name}」连通成功 (${res.latencyMs}ms)`);
      } else {
        toast.error(`「${provider.name}」连接失败：${res.message}`);
      }
    } catch (err) {
      toast.error(errorMessage(err, "测试连通性失败"));
    } finally {
      setTestingId(null);
    }
  };

  const handlePatch = async (
    provider: AiProviderDTO,
    patch: { isDefault?: boolean; isEnabled?: boolean },
    msg: string
  ) => {
    setPending((p) => ({ ...p, [provider.id]: true }));
    try {
      await api<{ provider: AiProviderDTO }>(
        `/api/admin/ai-providers/${encodeURIComponent(provider.id)}`,
        { method: "PATCH", json: patch }
      );
      toast.success(msg);
      await load();
    } catch (err) {
      toast.error(errorMessage(err, "更新渠道失败"));
    } finally {
      setPending((p) => ({ ...p, [provider.id]: false }));
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    await api(
      `/api/admin/ai-providers/${encodeURIComponent(deleteTarget.id)}`,
      { method: "DELETE" }
    );
    toast.success(`已删除渠道「${deleteTarget.name}」`);
    setItems((prev) =>
      prev ? prev.filter((p) => p.id !== deleteTarget.id) : prev
    );
  };

  const visibleItems = React.useMemo(
    () => (items ?? []).filter((p) => matchesProviderTab(p.capability, activeTab)),
    [items, activeTab]
  );

  const tabCounts = React.useMemo(() => {
    const list = items ?? [];
    return {
      ALL: list.length,
      IMAGE: list.filter((p) => matchesProviderTab(p.capability, "IMAGE")).length,
      CHAT: list.filter((p) => matchesProviderTab(p.capability, "CHAT")).length,
    };
  }, [items]);

  return (
    <div>
      <PanelHeader
        title="AI 渠道管理"
        description="分别配置站点全局生图 API（工作台生成与改图）与对话/润色 API（AI 润色、互译与反推），也支持单个渠道兼用。"
        actions={
          <>
            <Button variant="ghost" size="sm" onClick={() => void load()}>
              <RefreshCw className={loading ? "animate-spin" : ""} />
              刷新
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setEditing(null);
                setDialogOpen(true);
              }}
            >
              <Plus />
              {activeTab === "CHAT"
                ? "添加对话渠道"
                : activeTab === "IMAGE"
                  ? "添加生图渠道"
                  : "添加 AI 渠道"}
            </Button>
          </>
        }
      />

      {items && items.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-1.5">
          {(
            [
              ["ALL", "全部渠道"],
              ["IMAGE", "生图 API"],
              ["CHAT", "对话 / 润色 API"],
            ] as const
          ).map(([tab, label]) => (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveTab(tab)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors",
                activeTab === tab
                  ? "border-amber/50 bg-amber/15 text-amber"
                  : "border-white/[0.08] bg-white/[0.03] text-muted hover:text-ivory"
              )}
            >
              <span>{label}</span>
              <span className="font-mono text-[11px] opacity-80 tabular-nums">
                {tabCounts[tab]}
              </span>
            </button>
          ))}
        </div>
      )}

      {loading && !items ? (
        <div className="flex flex-col gap-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
      ) : error ? (
        <PanelError message={error} onRetry={() => void load()} />
      ) : !items || items.length === 0 ? (
        <Card className="flex flex-col items-center gap-3 p-10 text-center">
          <div className="flex size-12 items-center justify-center rounded-2xl border border-amber/25 bg-amber/10 text-amber">
            <Sparkles className="size-6" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-ivory">
              尚未配置全局 AI 生图渠道
            </h3>
            <p className="mt-1 max-w-md text-xs leading-relaxed text-muted">
              添加一个 Google Gemini 或 OpenAI 兼容渠道后，全站成员即可使用三槽位生图工作台、AI 改图、提示词润色与图片反推打标。
            </p>
          </div>
          <Button
            variant="accent"
            size="sm"
            onClick={() => {
              setEditing(null);
              setDialogOpen(true);
            }}
          >
            <Plus />
            立即配置首个渠道
          </Button>
        </Card>
      ) : visibleItems.length === 0 ? (
        <Card className="p-8 text-center text-xs text-muted">
          当前分类下暂无渠道，点击右上角按钮即可添加。
        </Card>
      ) : (
        <div className="flex flex-col gap-3">
          {visibleItems.map((provider) => {
            const busy = Boolean(pending[provider.id]);
            const isTesting = testingId === provider.id;
            return (
              <Card key={provider.id} className="p-5">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[15px] font-semibold text-ivory">
                        {provider.name}
                      </span>
                      <Badge
                        variant={
                          provider.providerType === "GEMINI" ? "amber" : "default"
                        }
                        size="sm"
                      >
                        {provider.providerType === "GEMINI"
                          ? "Google Gemini / Imagen"
                          : "OpenAI 兼容"}
                      </Badge>
                      <Badge
                        variant={
                          provider.capability === "CHAT"
                            ? "info"
                            : provider.capability === "IMAGE"
                              ? "amber"
                              : "default"
                        }
                        size="sm"
                      >
                        {AI_CAPABILITY_META[provider.capability ?? "BOTH"].label}
                      </Badge>
                      {provider.isDefault && (
                        <Badge variant="success" size="sm">
                          <Star className="size-3" />
                          {provider.capability === "CHAT"
                            ? "默认对话"
                            : provider.capability === "IMAGE"
                              ? "默认生图"
                              : "默认兼用"}
                        </Badge>
                      )}
                      {!provider.isEnabled && (
                        <Badge variant="muted" size="sm">
                          已停用
                        </Badge>
                      )}
                      {provider.lastTestStatus === "OK" && (
                        <Badge variant="success" size="sm">
                          <CheckCircle2 className="size-3" />
                          连通正常
                        </Badge>
                      )}
                      {provider.lastTestStatus === "ERROR" && (
                        <Badge variant="danger" size="sm">
                          <XCircle className="size-3" />
                          连接异常
                        </Badge>
                      )}
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11.5px] text-muted">
                      <span className="inline-flex items-center gap-1">
                        <KeyRound className="size-3 text-subtle" />
                        {provider.apiKeyMasked}
                      </span>
                      <span className="truncate">
                        Base URL:{" "}
                        {provider.baseUrl ||
                          (provider.providerType === "GEMINI"
                            ? "https://generativelanguage.googleapis.com"
                            : "https://api.openai.com/v1")}
                      </span>
                      {provider.defaultModel && (
                        <span className="inline-flex items-center gap-1 text-ivory/80">
                          <Cpu className="size-3 text-amber" />
                          默认：{provider.defaultModel}
                        </span>
                      )}
                    </div>

                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                      {provider.models.slice(0, 6).map((m) => (
                        <span
                          key={m}
                          className="rounded border border-white/[0.08] bg-white/[0.03] px-1.5 py-0.5 font-mono text-[10.5px] text-muted"
                        >
                          {m}
                        </span>
                      ))}
                      {provider.models.length > 6 && (
                        <span className="text-[11px] text-subtle">
                          +{provider.models.length - 6} 个模型
                        </span>
                      )}
                      {typeof provider.usageCount === "number" && (
                        <span className="ml-auto text-[11px] text-subtle tabular-nums">
                          累计调用 {provider.usageCount} 次
                          {provider.lastTestedAt
                            ? ` · 最近测试 ${formatRelative(provider.lastTestedAt)}`
                            : ""}
                        </span>
                      )}
                    </div>

                    {provider.lastTestStatus === "ERROR" &&
                      provider.lastTestMessage && (
                        <p className="mt-2 rounded-lg border border-red-400/20 bg-red-400/[0.05] px-2.5 py-1.5 text-[11.5px] text-red-200/90">
                          {provider.lastTestMessage}
                        </p>
                      )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 border-t border-white/[0.06] pt-3 lg:border-t-0 lg:pt-0">
                    <div className="mr-1 flex items-center gap-2 text-xs text-muted">
                      <span>启用</span>
                      <Switch
                        checked={provider.isEnabled}
                        disabled={busy || provider.isDefault}
                        onCheckedChange={(v) =>
                          void handlePatch(
                            provider,
                            { isEnabled: v },
                            v ? "已启用渠道" : "已停用渠道"
                          )
                        }
                      />
                    </div>
                    {!provider.isDefault && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() =>
                          void handlePatch(
                            provider,
                            { isDefault: true, isEnabled: true },
                            `已将「${provider.name}」设为全局默认`
                          )
                        }
                      >
                        <Star className="size-3.5" />
                        设为默认
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={isTesting}
                      onClick={() => void handleTest(provider)}
                    >
                      <PlugZap className="size-3.5" />
                      测试
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setEditing(provider);
                        setDialogOpen(true);
                      }}
                    >
                      <Pencil className="size-3.5" />
                      编辑
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => setDeleteTarget(provider)}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <AiProviderDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        scope="GLOBAL"
        editing={editing}
        defaultCapability={activeTab === "CHAT" ? "CHAT" : "IMAGE"}
        onSaved={() => void load()}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title="删除全局 AI 渠道"
        description={`确定要删除全局渠道「${deleteTarget?.name ?? ""}」吗？历史生成记录会保留，但后续将无法继续使用此渠道。`}
        confirmLabel="确认删除"
        onConfirm={handleDelete}
      />
    </div>
  );
}
