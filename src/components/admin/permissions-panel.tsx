"use client";

import * as React from "react";
import {
  Check,
  KeyRound,
  MonitorSmartphone,
  RotateCcw,
  Save,
  Search,
  Shield,
  Sparkles,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import type {
  AdminPermissionsResponse,
  AdminPermissionUserDTO,
  AdminUserAccessResponse,
  GuestPermissions,
  PermissionKey,
  PermissionPresetId,
  UserPermissions,
} from "@/types/api";
import { api, errorMessage } from "@/hooks/api";
import { formatDate, formatRelative } from "@/components/labels";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { PanelError, PanelHeader } from "./shared";
import { cn } from "@/lib/utils";

const PERMISSION_META: Array<{
  key: PermissionKey;
  shortLabel: string;
  label: string;
  group: "browse" | "create" | "ai" | "pat";
}> = [
  { key: "browsePublic", shortLabel: "看公开", label: "查看公开参考", group: "browse" },
  { key: "browseAuthOnly", shortLabel: "看登录", label: "查看仅登录可见", group: "browse" },
  { key: "viewNsfw", shortLabel: "NSFW", label: "查看 NSFW 内容", group: "browse" },
  { key: "createPrivate", shortLabel: "建私有", label: "新建/编辑私有参考", group: "create" },
  { key: "publishAuthOnly", shortLabel: "发登录", label: "发布仅登录可见", group: "create" },
  { key: "publishPublic", shortLabel: "发公开", label: "直接发布公开参考", group: "create" },
  { key: "batchImport", shortLabel: "批量", label: "批量上传与审核队列", group: "create" },
  { key: "aiSharedProvider", shortLabel: "共享AI", label: "站点共享 AI 渠道", group: "ai" },
  { key: "aiPersonalProvider", shortLabel: "个人AI", label: "个人 AI 渠道", group: "ai" },
  { key: "aiGenerate", shortLabel: "生图", label: "AI 生图", group: "ai" },
  { key: "aiAssist", shortLabel: "辅助", label: "AI 提示词辅助与打标", group: "ai" },
  { key: "patManage", shortLabel: "PAT", label: "创建与使用 PAT 令牌", group: "pat" },
];

const GROUP_LABELS: Record<"browse" | "create" | "ai" | "pat", string> = {
  browse: "浏览边界",
  create: "创作与发布",
  ai: "AI 能力",
  pat: "外部接入",
};

const PRESETS: Record<
  PermissionPresetId,
  { label: string; desc: string; value: UserPermissions }
> = {
  readonly: {
    label: "只读浏览",
    desc: "仅浏览公开与登录可见参考，禁止发布、AI 与 PAT",
    value: {
      browsePublic: true,
      browseAuthOnly: true,
      viewNsfw: false,
      createPrivate: false,
      publishAuthOnly: false,
      publishPublic: false,
      batchImport: false,
      aiSharedProvider: false,
      aiPersonalProvider: false,
      aiGenerate: false,
      aiAssist: false,
      patManage: false,
    },
  },
  creator: {
    label: "普通创作者",
    desc: "可浏览、新建私有/登录可见参考、使用 AI 与 PAT",
    value: {
      browsePublic: true,
      browseAuthOnly: true,
      viewNsfw: false,
      createPrivate: true,
      publishAuthOnly: true,
      publishPublic: false,
      batchImport: false,
      aiSharedProvider: true,
      aiPersonalProvider: true,
      aiGenerate: true,
      aiAssist: true,
      patManage: true,
    },
  },
  contributor: {
    label: "受信任贡献者",
    desc: "开放全部普通用户权限（含公开直发、NSFW 与批量队列）",
    value: {
      browsePublic: true,
      browseAuthOnly: true,
      viewNsfw: true,
      createPrivate: true,
      publishAuthOnly: true,
      publishPublic: true,
      batchImport: true,
      aiSharedProvider: true,
      aiPersonalProvider: true,
      aiGenerate: true,
      aiAssist: true,
      patManage: true,
    },
  },
};

function formatQuotaHint(q: number): string {
  if (q === -1) return "不限";
  if (q === 0) return "跟随默认";
  return `${q} 次/日`;
}

export function PermissionsPanel({ onSaveResult }: { onSaveResult?: (result: "success" | "error") => void }) {
  const [data, setData] = React.useState<AdminPermissionsResponse | null>(null);
  const [guestDraft, setGuestDraft] = React.useState<GuestPermissions | null>(null);
  const [defaultDraft, setDefaultDraft] = React.useState<UserPermissions | null>(null);
  const [userDrafts, setUserDrafts] = React.useState<
    Record<string, { permissions: UserPermissions; dailyQuota: number }>
  >({});
  const [search, setSearch] = React.useState("");
  const [roleFilter, setRoleFilter] = React.useState<"ALL" | "USER" | "ADMIN">("ALL");
  const [error, setError] = React.useState<string | null>(null);
  const [savingTemplates, setSavingTemplates] = React.useState(false);
  const [savingUserId, setSavingUserId] = React.useState<string | null>(null);

  const [accessUser, setAccessUser] = React.useState<AdminPermissionUserDTO | null>(null);
  const [accessData, setAccessData] = React.useState<AdminUserAccessResponse | null>(null);
  const [accessLoading, setAccessLoading] = React.useState(false);
  const [accessBusyKey, setAccessBusyKey] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setError(null);
    try {
      const res = await api<AdminPermissionsResponse>("/api/admin/permissions");
      setData(res);
      setGuestDraft(res.guestPermissions);
      setDefaultDraft(res.defaultUserPermissions);
      const nextDrafts: Record<
        string,
        { permissions: UserPermissions; dailyQuota: number }
      > = {};
      for (const u of res.users) {
        nextDrafts[u.id] = {
          permissions: { ...u.permissions },
          dailyQuota: u.dailyQuota,
        };
      }
      setUserDrafts(nextDrafts);
    } catch (err) {
      setError(errorMessage(err, "加载权限配置失败"));
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  const templatesDirty = Boolean(
    data &&
      guestDraft &&
      defaultDraft &&
      (JSON.stringify(guestDraft) !== JSON.stringify(data.guestPermissions) ||
        JSON.stringify(defaultDraft) !== JSON.stringify(data.defaultUserPermissions))
  );

  const saveTemplates = async () => {
    if (!guestDraft || !defaultDraft) return;
    setSavingTemplates(true);
    try {
      const res = await api<{
        guestPermissions: GuestPermissions;
        defaultUserPermissions: UserPermissions;
      }>("/api/admin/permissions/templates", {
        method: "PATCH",
        json: {
          guestPermissions: guestDraft,
          defaultUserPermissions: defaultDraft,
        },
      });
      setData((prev) =>
        prev
          ? {
              ...prev,
              guestPermissions: res.guestPermissions,
              defaultUserPermissions: res.defaultUserPermissions,
            }
          : prev
      );
      setGuestDraft(res.guestPermissions);
      setDefaultDraft(res.defaultUserPermissions);
      toast.success("访客权限与新用户默认权限模板已保存");
      onSaveResult?.("success");
    } catch (err) {
      toast.error(errorMessage(err, "保存模板失败"));
      onSaveResult?.("error");
    } finally {
      setSavingTemplates(false);
    }
  };

  const toggleUserPerm = (userId: string, key: PermissionKey) => {
    setUserDrafts((prev) => {
      const cur = prev[userId];
      if (!cur) return prev;
      return {
        ...prev,
        [userId]: {
          ...cur,
          permissions: {
            ...cur.permissions,
            [key]: !cur.permissions[key],
          },
        },
      };
    });
  };

  const applyUserPreset = (userId: string, presetId: PermissionPresetId) => {
    setUserDrafts((prev) => {
      const cur = prev[userId];
      if (!cur) return prev;
      return {
        ...prev,
        [userId]: {
          ...cur,
          permissions: { ...PRESETS[presetId].value },
        },
      };
    });
  };

  const updateUserQuotaDraft = (userId: string, raw: string) => {
    const parsed = parseInt(raw, 10);
    const nextQuota = Number.isNaN(parsed)
      ? 0
      : Math.max(-1, Math.min(100000, parsed));
    setUserDrafts((prev) => {
      const cur = prev[userId];
      if (!cur) return prev;
      return {
        ...prev,
        [userId]: {
          ...cur,
          dailyQuota: nextQuota,
        },
      };
    });
  };

  const saveUserRow = async (user: AdminPermissionUserDTO) => {
    const draft = userDrafts[user.id];
    if (!draft) return;
    setSavingUserId(user.id);
    try {
      await api(`/api/admin/users/${encodeURIComponent(user.id)}`, {
        method: "PATCH",
        json: {
          dailyQuota: draft.dailyQuota,
          permissions: user.role === "ADMIN" ? undefined : draft.permissions,
        },
      });
      setData((prev) =>
        prev
          ? {
              ...prev,
              users: prev.users.map((item) =>
                item.id === user.id
                  ? {
                      ...item,
                      dailyQuota: draft.dailyQuota,
                      permissions:
                        user.role === "ADMIN"
                          ? item.permissions
                          : { ...draft.permissions },
                    }
                  : item
              ),
            }
          : prev
      );
      toast.success(`已保存 ${user.username} 的权限与配额`);
      onSaveResult?.("success");
    } catch (err) {
      toast.error(errorMessage(err, "保存用户权限失败"));
      onSaveResult?.("error");
    } finally {
      setSavingUserId(null);
    }
  };

  const openAccessDialog = async (user: AdminPermissionUserDTO) => {
    setAccessUser(user);
    setAccessData(null);
    setAccessLoading(true);
    try {
      const res = await api<AdminUserAccessResponse>(
        `/api/admin/users/${encodeURIComponent(user.id)}/access`
      );
      setAccessData(res);
    } catch (err) {
      toast.error(errorMessage(err, "加载会话与 PAT 失败"));
    } finally {
      setAccessLoading(false);
    }
  };

  const revokeAccess = async (
    payload:
      | { type: "session"; sessionId: string }
      | { type: "all_sessions" }
      | { type: "pat"; tokenId: string }
  ) => {
    if (!accessUser) return;
    const key =
      payload.type === "session"
        ? `s:${payload.sessionId}`
        : payload.type === "pat"
          ? `p:${payload.tokenId}`
          : "all_sessions";
    setAccessBusyKey(key);
    try {
      await api(`/api/admin/users/${encodeURIComponent(accessUser.id)}/access`, {
        method: "DELETE",
        json: payload,
      });
      const refreshed = await api<AdminUserAccessResponse>(
        `/api/admin/users/${encodeURIComponent(accessUser.id)}/access`
      );
      setAccessData(refreshed);
      const activePatCount = refreshed.tokens.filter((t) => t.revokedAt === null).length;
      setData((prev) =>
        prev
          ? {
              ...prev,
              users: prev.users.map((u) =>
                u.id === accessUser.id
                  ? {
                      ...u,
                      activeSessionCount: refreshed.sessions.length,
                      activePatCount,
                    }
                  : u
              ),
            }
          : prev
      );
      toast.success(
        payload.type === "pat"
          ? "已强制吊销 PAT 令牌"
          : payload.type === "all_sessions"
            ? "已强制下线全部会话"
            : "已吊销指定会话"
      );
    } catch (err) {
      toast.error(errorMessage(err, "操作失败"));
    } finally {
      setAccessBusyKey(null);
    }
  };

  const filteredUsers = React.useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.users.filter((u) => {
      if (roleFilter !== "ALL" && u.role !== roleFilter) return false;
      if (!q) return true;
      return (
        u.username.toLowerCase().includes(q) ||
        u.displayName.toLowerCase().includes(q) ||
        (u.email ?? "").toLowerCase().includes(q)
      );
    });
  }, [data, search, roleFilter]);

  return (
    <div className="flex flex-col gap-6">
      <PanelHeader
        title="权限管理"
        description="管理访客边界、新用户模板、用户权限矩阵与会话 / PAT。"
        actions={
          guestDraft &&
          defaultDraft && (
            <div className="flex items-center gap-2">
              {templatesDirty && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={savingTemplates}
                  onClick={() => {
                    if (!data) return;
                    setGuestDraft(data.guestPermissions);
                    setDefaultDraft(data.defaultUserPermissions);
                  }}
                >
                  <RotateCcw />
                  撤销模板更改
                </Button>
              )}
              <Button
                size="sm"
                variant="primary"
                loading={savingTemplates}
                disabled={!templatesDirty}
                onClick={saveTemplates}
              >
                <Check />
                保存默认模板
              </Button>
            </div>
          )
        }
      />

      {error ? (
        <PanelError message={error} onRetry={load} />
      ) : !data || !guestDraft || !defaultDraft ? (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <Skeleton className="h-44 rounded-none" />
            <Skeleton className="h-44 rounded-none" />
          </div>
          <Skeleton className="h-80 rounded-none" />
        </div>
      ) : (
        <>
          {/* Top templates row */}
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-[360px_1fr]">
            {/* Guest Permissions */}
            <Card className="p-5">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-fg">访客权限（Guest）</h3>
                  <p className="mt-1 text-xs text-muted">
                    控制未登录用户的公共浏览与 NSFW 内容可见边界。
                  </p>
                </div>
                <Badge variant="default" size="sm">
                  GUEST
                </Badge>
              </div>
              <div className="flex flex-col divide-y divide-line">
                <div className="flex items-center justify-between gap-4 py-3">
                  <div>
                    <div className="text-xs font-medium text-fg">查看公开参考</div>
                    <div className="text-[11px] text-muted">
                      与站点设置「允许访客浏览」保持双向同步
                    </div>
                  </div>
                  <Switch
                    checked={guestDraft.browsePublic}
                    onCheckedChange={(v) =>
                      setGuestDraft((prev) =>
                        prev ? { ...prev, browsePublic: v } : prev
                      )
                    }
                    aria-label="访客查看公开参考"
                  />
                </div>
                <div className="flex items-center justify-between gap-4 py-3">
                  <div>
                    <div className="text-xs font-medium text-fg">查看 NSFW 内容</div>
                    <div className="text-[11px] text-muted">
                      关闭时访客即使开启前端开关也无法拉取 NSFW 数据
                    </div>
                  </div>
                  <Switch
                    checked={guestDraft.viewNsfw}
                    onCheckedChange={(v) =>
                      setGuestDraft((prev) =>
                        prev ? { ...prev, viewNsfw: v } : prev
                      )
                    }
                    aria-label="访客查看 NSFW 内容"
                  />
                </div>
              </div>
            </Card>

            {/* Default New User Permissions Template */}
            <Card className="p-5">
              <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-fg">
                    新注册用户默认权限模板
                  </h3>
                  <p className="mt-1 text-xs text-muted">
                    新用户通过注册页或后台开号（未单独覆盖时）自动继承此模板。
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(Object.keys(PRESETS) as PermissionPresetId[]).map((presetId) => (
                    <Button
                      key={presetId}
                      type="button"
                      size="sm"
                      variant="secondary"
                      title={PRESETS[presetId].desc}
                      onClick={() => setDefaultDraft({ ...PRESETS[presetId].value })}
                    >
                      <Sparkles className="size-3 text-accent" />
                      {PRESETS[presetId].label}
                    </Button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {(["browse", "create", "ai", "pat"] as const).map((groupKey) => (
                  <div
                    key={groupKey}
                    className="border border-line bg-g0 p-3"
                  >
                    <div className="swiss-mono mb-2.5 text-[10px]">
                      {GROUP_LABELS[groupKey]}
                    </div>
                    <div className="flex flex-col gap-2">
                      {PERMISSION_META.filter((m) => m.group === groupKey).map(
                        (item) => (
                          <label
                            key={item.key}
                            className="flex cursor-pointer items-center gap-2 text-xs text-fg hover:text-accent"
                          >
                            <input
                              type="checkbox"
                              checked={defaultDraft[item.key]}
                              onChange={() =>
                                setDefaultDraft((prev) =>
                                  prev
                                    ? { ...prev, [item.key]: !prev[item.key] }
                                    : prev
                                )
                              }
                              className="size-3.5 accent-[var(--accent)]"
                            />
                            <span>{item.label}</span>
                          </label>
                        )
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          </div>

          {/* OpenList-style User Permission Matrix */}
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-g1 px-4 py-3">
              <div className="flex items-center gap-2">
                <Shield className="size-4 text-accent" />
                <span className="text-sm font-semibold text-fg">
                  用户权限勾选矩阵
                </span>
                <span className="font-mono text-[11px] text-muted">
                  （{filteredUsers.length} / {data.users.length}）
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-56">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-subtle" />
                  <Input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="筛选用户名 / 昵称…"
                    className="h-8 pl-8 text-xs"
                  />
                </div>
                <div className="flex border border-line bg-g0">
                  {(
                    [
                      ["ALL", "全部"],
                      ["USER", "普通用户"],
                      ["ADMIN", "管理员"],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setRoleFilter(val)}
                      className={cn(
                        "px-2.5 py-1 font-mono text-[11px] transition-colors",
                        roleFilter === val
                          ? "bg-accent font-semibold text-black"
                          : "text-muted hover:text-fg"
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[1140px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-line bg-g0 text-[10px] tracking-wider text-subtle uppercase">
                    <th className="sticky left-0 z-10 border-r border-line bg-g0 px-4 py-2.5 font-mono">
                      用户
                    </th>
                    <th
                      colSpan={3}
                      className="border-r border-line px-2 py-2 text-center font-mono text-muted"
                    >
                      浏览边界
                    </th>
                    <th
                      colSpan={4}
                      className="border-r border-line px-2 py-2 text-center font-mono text-muted"
                    >
                      创作与发布
                    </th>
                    <th
                      colSpan={4}
                      className="border-r border-line px-2 py-2 text-center font-mono text-muted"
                    >
                      AI 能力
                    </th>
                    <th className="border-r border-line px-2 py-2 text-center font-mono text-muted">
                      外部
                    </th>
                    <th className="border-r border-line px-3 py-2 text-center font-mono text-muted">
                      日配额
                    </th>
                    <th className="px-3 py-2 text-right font-mono text-muted">
                      操作
                    </th>
                  </tr>
                  <tr className="border-b border-line bg-g1 text-[11px] text-muted">
                    <th className="sticky left-0 z-10 border-r border-line bg-g1 px-4 py-2 font-medium">
                      账号 / 角色
                    </th>
                    {PERMISSION_META.map((col, idx) => (
                      <th
                        key={col.key}
                        title={col.label}
                        className={cn(
                          "px-2 py-2 text-center font-mono text-[10.5px] font-medium whitespace-nowrap",
                          (idx === 2 || idx === 6 || idx === 10 || idx === 11) &&
                            "border-r border-line"
                        )}
                      >
                        {col.shortLabel}
                      </th>
                    ))}
                    <th
                      title="0=跟随站点默认，-1=不限，正数=自定义"
                      className="border-r border-line px-3 py-2 text-center font-mono text-[10.5px] font-medium"
                    >
                      0默认 / -1不限
                    </th>
                    <th className="px-3 py-2 text-right font-mono text-[10.5px] font-medium">
                      预设 · 保存 · 会话
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {filteredUsers.map((u) => {
                    const draft = userDrafts[u.id] ?? {
                      permissions: u.permissions,
                      dailyQuota: u.dailyQuota,
                    };
                    const isAdminRow = u.role === "ADMIN";
                    const dirty =
                      draft.dailyQuota !== u.dailyQuota ||
                      (!isAdminRow &&
                        JSON.stringify(draft.permissions) !==
                          JSON.stringify(u.permissions));
                    const savingThis = savingUserId === u.id;

                    return (
                      <tr
                        key={u.id}
                        className={cn(
                          "transition-colors hover:bg-g1/60",
                          dirty && "bg-accent/[0.04]"
                        )}
                      >
                        <td className="sticky left-0 z-10 border-r border-line bg-g0 px-4 py-2.5">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-fg">
                              {u.displayName}
                            </span>
                            {isAdminRow ? (
                              <Badge variant="accent" size="sm">
                                ADMIN
                              </Badge>
                            ) : (
                              <Badge variant="default" size="sm">
                                USER
                              </Badge>
                            )}
                            {u.status === "DISABLED" && (
                              <Badge variant="danger" size="sm">
                                停用
                              </Badge>
                            )}
                          </div>
                          <div className="mt-0.5 font-mono text-[10.5px] text-subtle">
                            @{u.username}
                          </div>
                        </td>

                        {PERMISSION_META.map((col, idx) => {
                          const checked = isAdminRow
                            ? true
                            : draft.permissions[col.key];
                          return (
                            <td
                              key={col.key}
                              className={cn(
                                "px-2 py-2.5 text-center",
                                (idx === 2 ||
                                  idx === 6 ||
                                  idx === 10 ||
                                  idx === 11) &&
                                  "border-r border-line"
                              )}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={isAdminRow || savingThis}
                                aria-label={`${u.username} - ${col.label}`}
                                onChange={() => toggleUserPerm(u.id, col.key)}
                                className="size-3.5 accent-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-60"
                              />
                            </td>
                          );
                        })}

                        <td className="border-r border-line px-3 py-2.5 text-center">
                          <div className="flex items-center justify-center gap-1.5">
                            <input
                              type="number"
                              min={-1}
                              max={100000}
                              value={draft.dailyQuota}
                              disabled={savingThis}
                              onChange={(e) =>
                                updateUserQuotaDraft(u.id, e.target.value)
                              }
                              aria-label={`${u.username} 每日配额`}
                              className="h-7 w-16 border border-line bg-g1 px-1.5 text-center font-mono text-xs text-fg tabular-nums outline-none focus:border-accent"
                            />
                            <span className="font-mono text-[10px] text-subtle whitespace-nowrap">
                              {formatQuotaHint(draft.dailyQuota)}
                            </span>
                          </div>
                        </td>

                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {!isAdminRow && (
                              <select
                                aria-label={`为 ${u.username} 套用预设`}
                                defaultValue=""
                                onChange={(e) => {
                                  const val = e.target.value as
                                    | PermissionPresetId
                                    | "";
                                  if (val) applyUserPreset(u.id, val);
                                  e.target.value = "";
                                }}
                                className="h-7 border border-line bg-g1 px-1.5 font-mono text-[10.5px] text-muted outline-none hover:border-accent"
                              >
                                <option value="">预设…</option>
                                <option value="readonly">只读浏览</option>
                                <option value="creator">普通创作者</option>
                                <option value="contributor">受信任贡献者</option>
                              </select>
                            )}

                            <Button
                              size="sm"
                              variant={dirty ? "primary" : "secondary"}
                              disabled={!dirty || savingThis}
                              loading={savingThis}
                              onClick={() => void saveUserRow(u)}
                              className="h-7 px-2.5 text-[11px]"
                            >
                              <Save className="size-3" />
                              保存
                            </Button>

                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => void openAccessDialog(u)}
                              className="h-7 px-2 font-mono text-[10.5px]"
                              title="查看与吊销活跃会话和 PAT"
                            >
                              <MonitorSmartphone className="size-3 text-muted" />
                              {u.activeSessionCount}/{u.activePatCount}
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}

      {/* Session & PAT Governance Dialog */}
      <Dialog
        open={Boolean(accessUser)}
        onOpenChange={(open) => !open && setAccessUser(null)}
      >
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>
              会话与 PAT 治理 · {accessUser?.displayName} (@{accessUser?.username})
            </DialogTitle>
            <DialogDescription>
              强制下线指定登录会话或吊销该用户的 Personal Access Token。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="flex max-h-[68dvh] flex-col gap-5 overflow-y-auto">
            {accessLoading || !accessData ? (
              <div className="flex flex-col gap-3">
                <Skeleton className="h-24 rounded-none" />
                <Skeleton className="h-24 rounded-none" />
              </div>
            ) : (
              <>
                {/* Sessions */}
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-semibold text-fg">
                      <MonitorSmartphone className="size-4 text-accent" />
                      活跃会话（{accessData.sessions.length}）
                    </div>
                    {accessData.sessions.length > 0 && (
                      <Button
                        size="sm"
                        variant="danger"
                        loading={accessBusyKey === "all_sessions"}
                        onClick={() => void revokeAccess({ type: "all_sessions" })}
                      >
                        <Trash2 className="size-3.5" />
                        全部强制下线
                      </Button>
                    )}
                  </div>
                  {accessData.sessions.length === 0 ? (
                    <div className="border border-dashed border-line bg-g0 p-4 text-center text-xs text-muted">
                      暂无活跃 Web 会话
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {accessData.sessions.map((s) => (
                        <div
                          key={s.id}
                          className="flex items-center justify-between gap-3 border border-line bg-g0 px-3 py-2.5 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-mono text-[11px] text-fg">
                              {s.userAgent || "未知客户端"}
                            </div>
                            <div className="mt-1 flex flex-wrap gap-3 font-mono text-[10.5px] text-muted">
                              <span>IP: {s.ipAddress || "未记录"}</span>
                              <span>创建: {formatRelative(s.createdAt)}</span>
                              <span>过期: {formatDate(s.expiresAt)}</span>
                            </div>
                          </div>
                          <Button
                            size="sm"
                            variant="ghost"
                            loading={accessBusyKey === `s:${s.id}`}
                            onClick={() =>
                              void revokeAccess({ type: "session", sessionId: s.id })
                            }
                          >
                            踢出
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* PATs */}
                <div>
                  <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-fg">
                    <KeyRound className="size-4 text-accent" />
                    Personal Access Tokens（{accessData.tokens.length}）
                  </div>
                  {accessData.tokens.length === 0 ? (
                    <div className="border border-dashed border-line bg-g0 p-4 text-center text-xs text-muted">
                      该用户尚未签发 PAT
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {accessData.tokens.map((t) => {
                        const isRevoked = t.revokedAt !== null;
                        return (
                          <div
                            key={t.id}
                            className="flex items-center justify-between gap-3 border border-line bg-g0 px-3 py-2.5 text-xs"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-medium text-fg">{t.name}</span>
                                <code className="bg-g2 px-1.5 py-0.5 font-mono text-[10.5px] text-muted">
                                  {t.tokenPrefix}…
                                </code>
                                {isRevoked ? (
                                  <Badge variant="danger" size="sm">
                                    已吊销
                                  </Badge>
                                ) : (
                                  <Badge variant="success" size="sm">
                                    有效
                                  </Badge>
                                )}
                              </div>
                              <div className="mt-1.5 flex flex-wrap gap-1">
                                {t.scopes.map((sc) => (
                                  <Badge key={sc} variant="default" size="sm">
                                    {sc}
                                  </Badge>
                                ))}
                              </div>
                              <div className="mt-1 font-mono text-[10.5px] text-subtle">
                                最近使用：
                                {t.lastUsedAt ? formatDate(t.lastUsedAt, true) : "尚未使用"}
                              </div>
                            </div>
                            {!isRevoked && (
                              <Button
                                size="sm"
                                variant="danger"
                                loading={accessBusyKey === `p:${t.id}`}
                                onClick={() =>
                                  void revokeAccess({ type: "pat", tokenId: t.id })
                                }
                              >
                                强制吊销
                              </Button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </>
            )}
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setAccessUser(null)}>
              关闭
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
