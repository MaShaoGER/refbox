"use client";

import * as React from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Cpu,
  Pencil,
  PlugZap,
  Plus,
  Sparkles,
  Star,
  Trash2,
  Wand2,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import type {
  AiProviderDTO,
  AiProviderTestResponse,
  AiProvidersResponse,
  UserQuotaSummary,
} from "@/types/api";
import { api, errorMessage } from "@/hooks/api";
import {
  AI_CAPABILITY_META,
  matchesProviderTab,
  type AiProviderFilterTab,
} from "@/components/labels";
import { cn } from "@/lib/utils";
import { AiProviderDialog } from "@/components/ai/ai-provider-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";

export function PersonalAiProvidersSection() {
  const [personal, setPersonal] = React.useState<AiProviderDTO[]>([]);
  const [globalCount, setGlobalCount] = React.useState(0);
  const [quota, setQuota] = React.useState<UserQuotaSummary | null>(null);
  const [loading, setLoading] = React.useState(true);

  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<AiProviderDTO | null>(null);
  const [activeTab, setActiveTab] = React.useState<AiProviderFilterTab>("ALL");
  const [deleteTarget, setDeleteTarget] =
    React.useState<AiProviderDTO | null>(null);
  const [testingId, setTestingId] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await api<AiProvidersResponse>("/api/ai/providers");
      setPersonal(res.personal);
      setQuota(res.quota);
      setGlobalCount(res.available.filter((a) => a.scope === "GLOBAL").length);
    } catch {
      // non-blocking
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
        `/api/ai/providers/${encodeURIComponent(provider.id)}/test`,
        { method: "POST" }
      );
      if (res.provider) {
        setPersonal((prev) =>
          prev.map((p) => (p.id === provider.id ? res.provider! : p))
        );
      }
      if (res.ok) {
        toast.success(`「${provider.name}」连通成功 (${res.latencyMs}ms)`);
      } else {
        toast.error(res.message);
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
    try {
      await api(`/api/ai/providers/${encodeURIComponent(provider.id)}`, {
        method: "PATCH",
        json: patch,
      });
      toast.success(msg);
      await load();
    } catch (err) {
      toast.error(errorMessage(err, "更新失败"));
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    await api(`/api/ai/providers/${encodeURIComponent(deleteTarget.id)}`, {
      method: "DELETE",
    });
    toast.success(`已删除个人渠道「${deleteTarget.name}」`);
    setPersonal((prev) => prev.filter((p) => p.id !== deleteTarget.id));
  };

  const visiblePersonal = React.useMemo(
    () => personal.filter((p) => matchesProviderTab(p.capability, activeTab)),
    [personal, activeTab]
  );

  const tabCounts = React.useMemo(
    () => ({
      ALL: personal.length,
      IMAGE: personal.filter((p) => matchesProviderTab(p.capability, "IMAGE")).length,
      CHAT: personal.filter((p) => matchesProviderTab(p.capability, "CHAT")).length,
    }),
    [personal]
  );

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="flex items-center gap-2">
            <Sparkles className="size-4 text-amber" />
            生图配额与个人专属 AI 渠道
          </CardTitle>
          <CardDescription>
            支持将生图 API 与对话/润色 API 分开配置或兼用；个人渠道密钥仅自己可用，且生图不消耗站点每日全局配额。
          </CardDescription>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="secondary" size="sm">
            <Link href="/workbench">
              <Wand2 />
              前往工作台
            </Link>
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
                : "添加个人渠道"}
          </Button>
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        {/* Quota & Global channel status bar */}
        {quota && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-3 text-xs">
            <div className="flex flex-wrap items-center gap-4">
              <div>
                <span className="text-muted">今日全局配额：</span>
                <span className="font-medium text-ivory tabular-nums">
                  {quota.dailyQuota > 0
                    ? `${quota.usedToday} / ${quota.dailyQuota} 次（剩余 ${quota.remainingToday ?? 0} 次）`
                    : `已用 ${quota.usedToday} 次 · 不限制`}
                </span>
              </div>
              <div>
                <span className="text-muted">可用全局渠道：</span>
                <span className="font-medium text-ivory tabular-nums">
                  {globalCount} 个
                </span>
              </div>
            </div>
            <Badge variant="amber" size="sm">
              个人渠道免计配额
            </Badge>
          </div>
        )}

        {personal.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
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
                  "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors",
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

        {loading ? (
          <Skeleton className="h-24" />
        ) : personal.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-white/[0.1] bg-white/[0.015] px-4 py-8 text-center">
            <p className="text-xs text-muted">
              {globalCount > 0
                ? "你尚未添加个人专属 API 渠道，当前默认可直接使用站点全局 AI 渠道。"
                : "尚未配置任何个人渠道。添加自己的 Gemini 或 OpenAI API Key 后即可随时生图与反推提示词。"}
            </p>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setEditing(null);
                setDialogOpen(true);
              }}
            >
              <Plus />
              配置个人渠道
            </Button>
          </div>
        ) : visiblePersonal.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/[0.08] px-4 py-6 text-center text-xs text-muted">
            当前分类下暂无个人渠道。
          </div>
        ) : (
          <div className="flex flex-col gap-2.5">
            {visiblePersonal.map((p) => (
              <div
                key={p.id}
                className="flex flex-col gap-3 rounded-xl border border-white/[0.08] bg-white/[0.02] p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-ivory">{p.name}</span>
                    <Badge
                      variant={p.providerType === "GEMINI" ? "amber" : "default"}
                      size="sm"
                    >
                      {p.providerType === "GEMINI" ? "Gemini" : "OpenAI 兼容"}
                    </Badge>
                    <Badge
                      variant={
                        p.capability === "CHAT"
                          ? "info"
                          : p.capability === "IMAGE"
                            ? "amber"
                            : "default"
                      }
                      size="sm"
                    >
                      {AI_CAPABILITY_META[p.capability ?? "BOTH"].label}
                    </Badge>
                    {p.isDefault && (
                      <Badge variant="success" size="sm">
                        <Star className="size-3" />
                        {p.capability === "CHAT"
                          ? "默认对话"
                          : p.capability === "IMAGE"
                            ? "默认生图"
                            : "默认"}
                      </Badge>
                    )}
                    {p.lastTestStatus === "OK" && (
                      <Badge variant="success" size="sm">
                        <CheckCircle2 className="size-3" />
                        连通
                      </Badge>
                    )}
                    {p.lastTestStatus === "ERROR" && (
                      <Badge variant="danger" size="sm">
                        <XCircle className="size-3" />
                        异常
                      </Badge>
                    )}
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-muted">
                    <span>{p.apiKeyMasked}</span>
                    {p.defaultModel && (
                      <span className="inline-flex items-center gap-1 text-ivory/80">
                        <Cpu className="size-3 text-amber" />
                        {p.defaultModel}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Switch
                    checked={p.isEnabled}
                    disabled={p.isDefault}
                    onCheckedChange={(v) =>
                      void handlePatch(
                        p,
                        { isEnabled: v },
                        v ? "已启用" : "已停用"
                      )
                    }
                  />
                  {!p.isDefault && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        void handlePatch(
                          p,
                          { isDefault: true, isEnabled: true },
                          `已将「${p.name}」设为个人默认`
                        )
                      }
                    >
                      设为默认
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={testingId === p.id}
                    onClick={() => void handleTest(p)}
                  >
                    <PlugZap className="size-3.5" />
                    测试
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setEditing(p);
                      setDialogOpen(true);
                    }}
                  >
                    <Pencil className="size-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => setDeleteTarget(p)}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>

      <AiProviderDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        scope="USER"
        editing={editing}
        defaultCapability={activeTab === "CHAT" ? "CHAT" : "IMAGE"}
        onSaved={() => void load()}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title="删除个人 AI 渠道"
        description={`确定删除「${deleteTarget?.name ?? ""}」吗？`}
        confirmLabel="确认删除"
        onConfirm={handleDelete}
      />
    </Card>
  );
}
