"use client";

import * as React from "react";
import { CheckCircle2, Cloud, FolderSync, PlugZap, XCircle } from "lucide-react";
import { toast } from "sonner";
import type {
  AdminCreateStorageRequest,
  AdminTestStorageConfigRequest,
  AdminUpdateStorageRequest,
  S3StorageConfigInput,
  S3StorageConfigMasked,
  StorageSourceDTO,
  StorageSyncConfig,
  StorageTestResponse,
  WebDavAuthType,
  WebDavStorageConfigInput,
  WebDavStorageConfigMasked,
} from "@/types/api";
import { api, errorMessage } from "@/hooks/api";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

interface S3FormState {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  prefix: string;
  forcePathStyle: boolean;
  publicBaseUrl: string;
}

interface WebDavFormState {
  url: string;
  username: string;
  password: string;
  authType: WebDavAuthType;
  basePath: string;
}

const EMPTY_S3: S3FormState = {
 endpoint: "",
 region: "auto",
 bucket: "",
 accessKeyId: "",
 secretAccessKey: "",
 prefix: "refbox",
  forcePathStyle: false,
 publicBaseUrl: "",
};

const EMPTY_WEBDAV: WebDavFormState = {
 url: "",
 username: "",
 password: "",
 authType: "auto",
 basePath: "/",
};

const S3_PRESETS: Array<{
  label: string;
  patch: Partial<S3FormState>;
  placeholder: string;
}> = [
  {
 label: "Cloudflare R2",
 patch: { region: "auto", forcePathStyle: false },
 placeholder: "https://<account-id>.r2.cloudflarestorage.com",
  },
  {
 label: "MinIO / 自建 S3",
 patch: { region: "us-east-1", forcePathStyle: true },
 placeholder: "http://127.0.0.1:9000",
  },
  {
 label: "阿里云 OSS",
 patch: { region: "oss-cn-hangzhou", forcePathStyle: false },
 placeholder: "https://oss-cn-hangzhou.aliyuncs.com",
  },
  {
 label: "AWS S3",
 patch: { region: "us-east-1", forcePathStyle: false },
 placeholder: "https://s3.us-east-1.amazonaws.com",
  },
];

const WEBDAV_PRESETS: Array<{
  label: string;
  patch: Partial<WebDavFormState>;
  placeholder: string;
}> = [
  {
 label: "Alist / OpenList",
 patch: { authType: "password", basePath: "/" },
 placeholder: "https://pan.example.com/dav",
  },
  {
 label: "Nextcloud",
 patch: { authType: "password", basePath: "/" },
 placeholder: "https://cloud.example.com/remote.php/dav/files/<username>",
  },
  {
 label: "NAS / 群晖",
 patch: { authType: "auto", basePath: "/" },
 placeholder: "https://nas.example.com:5006",
  },
];

export function StorageSourceDialog({
  open,
  onOpenChange,
  editing,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing: StorageSourceDTO | null;
  onSaved: (source: StorageSourceDTO, isNew: boolean) => void;
}) {
  const isEdit = Boolean(editing);
 const [type, setType] = React.useState<"S3" | "WEBDAV">("S3");
 const [name, setName] = React.useState("");
  const [isDefault, setIsDefault] = React.useState(false);
  const [isEnabled, setIsEnabled] = React.useState(true);
  const [onlyTaggedSidecars, setOnlyTaggedSidecars] = React.useState(false);
  const [autoSyncEnabled, setAutoSyncEnabled] = React.useState(false);
  const [syncPathsRaw, setSyncPathsRaw] = React.useState("/");
  const [syncRecursive, setSyncRecursive] = React.useState(true);
  const [syncIntervalMinutes, setSyncIntervalMinutes] = React.useState(60);
  const [s3, setS3] = React.useState<S3FormState>(EMPTY_S3);
  const [dav, setDav] = React.useState<WebDavFormState>(EMPTY_WEBDAV);
  const [endpointHint, setEndpointHint] = React.useState(S3_PRESETS[0].placeholder);
  const [davHint, setDavHint] = React.useState(WEBDAV_PRESETS[0].placeholder);
  const [busy, setBusy] = React.useState(false);
  const [testing, setTesting] = React.useState(false);
  const [testResult, setTestResult] = React.useState<StorageTestResponse | null>(
    null
  );

  React.useEffect(() => {
    if (!open) return;
    setTestResult(null);
 if (editing && editing.type !== "LOCAL") {
      setType(editing.type);
      setName(editing.name);
      setIsDefault(editing.isDefault);
      setIsEnabled(editing.isEnabled);
      setOnlyTaggedSidecars(Boolean(editing.syncConfig?.onlyTaggedSidecars));
      setAutoSyncEnabled(Boolean(editing.syncConfig?.autoSyncEnabled));
      setSyncPathsRaw((editing.syncConfig?.syncPaths ?? ["/"]).join(", "));
      setSyncRecursive(editing.syncConfig?.recursive !== false);
      setSyncIntervalMinutes(editing.syncConfig?.intervalMinutes ?? 60);
 if (editing.type === "S3") {
        const cfg = editing.config as S3StorageConfigMasked;
        setS3({
 endpoint: cfg.endpoint ?? "",
 region: cfg.region ?? "auto",
 bucket: cfg.bucket ?? "",
 accessKeyId: cfg.accessKeyId ?? "",
 secretAccessKey: "",
 prefix: cfg.prefix ?? "",
          forcePathStyle: Boolean(cfg.forcePathStyle),
 publicBaseUrl: cfg.publicBaseUrl ?? "",
        });
        setDav(EMPTY_WEBDAV);
      } else {
        const cfg = editing.config as WebDavStorageConfigMasked;
        setDav({
 url: cfg.url ?? "",
 username: cfg.username ?? "",
 password: "",
 authType: cfg.authType ?? "auto",
 basePath: cfg.basePath ?? "/",
        });
        setS3(EMPTY_S3);
      }
    } else {
 setType("S3");
 setName("");
      setIsDefault(false);
      setIsEnabled(true);
      setOnlyTaggedSidecars(false);
      setAutoSyncEnabled(false);
      setSyncPathsRaw("/");
      setSyncRecursive(true);
      setSyncIntervalMinutes(60);
      setS3(EMPTY_S3);
      setDav(EMPTY_WEBDAV);
    }
  }, [open, editing]);

  const buildConfigPayload = (): S3StorageConfigInput | WebDavStorageConfigInput => {
 if (type === "S3") {
      return {
        endpoint: s3.endpoint.trim(),
 region: s3.region.trim() || "auto",
        bucket: s3.bucket.trim(),
        accessKeyId: s3.accessKeyId.trim(),
        secretAccessKey: s3.secretAccessKey.trim() || undefined,
        prefix: s3.prefix.trim(),
        forcePathStyle: s3.forcePathStyle,
        publicBaseUrl: s3.publicBaseUrl.trim(),
      };
    }
    return {
      url: dav.url.trim(),
      username: dav.username.trim(),
      password: dav.password || undefined,
      authType: dav.authType,
 basePath: dav.basePath.trim() || "/",
    };
  };

  const validateBeforeCall = (requireSecretOnCreate: boolean): string | null => {
 if (type === "S3") {
 if (!s3.endpoint.trim()) return "请填写 S3 Endpoint 地址";
 if (!s3.bucket.trim()) return "请填写 Bucket 名称";
 if (!s3.accessKeyId.trim()) return "请填写 Access Key ID";
      if (requireSecretOnCreate && !isEdit && !s3.secretAccessKey.trim()) {
 return "请填写 Secret Access Key";
      }
    } else {
 if (!dav.url.trim()) return "请填写 WebDAV 服务地址";
    }
    return null;
  };

  const handleTest = async () => {
    const err = validateBeforeCall(true);
    if (err) {
      toast.error(err);
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      const payload: AdminTestStorageConfigRequest = {
        type,
        sourceId: editing?.id,
        config: buildConfigPayload(),
      };
 const res = await api<StorageTestResponse>("/api/admin/storage/test", {
 method: "POST",
        json: payload,
      });
      setTestResult(res);
      if (res.ok) {
        toast.success(`连接成功 (${res.latencyMs}ms)`);
      } else {
 toast.error(res.message || "连接测试失败");
      }
    } catch (e) {
 toast.error(errorMessage(e, "连接测试失败"));
    } finally {
      setTesting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
 toast.error("请填写存储源名称");
      return;
    }
    const err = validateBeforeCall(true);
    if (err) {
      toast.error(err);
      return;
    }

    const buildSyncConfigPayload = (): StorageSyncConfig => {
      const parsedPaths = syncPathsRaw
        .split(/[,，\n]/)
        .map((p) => p.trim())
        .filter(Boolean);
      const interval = Number.isFinite(syncIntervalMinutes)
        ? Math.max(5, Math.min(10080, Math.round(syncIntervalMinutes)))
        : 60;
      return {
        onlyTaggedSidecars,
        autoSyncEnabled,
        syncPaths: parsedPaths.length > 0 ? parsedPaths : ["/"],
        recursive: syncRecursive,
        intervalMinutes: interval,
      };
    };

    setBusy(true);
    try {
      if (editing) {
        const body: AdminUpdateStorageRequest = {
          name: name.trim(),
          config: buildConfigPayload(),
          isDefault: isDefault || undefined,
          isEnabled: isDefault ? true : isEnabled,
          syncConfig: buildSyncConfigPayload(),
        };
        const res = await api<{ source: StorageSourceDTO }>(
          `/api/admin/storage/${editing.id}`,
 { method: "PATCH", json: body }
        );
        onSaved(res.source, false);
        toast.success(`存储源「${res.source.name}」已更新`);
      } else {
        const body: AdminCreateStorageRequest = {
          name: name.trim(),
          type,
          config: buildConfigPayload(),
          isDefault,
          isEnabled: isDefault ? true : isEnabled,
          syncConfig: buildSyncConfigPayload(),
        };
        const res = await api<{ source: StorageSourceDTO }>(
 "/api/admin/storage",
 { method: "POST", json: body }
        );
        onSaved(res.source, true);
        toast.success(`存储源「${res.source.name}」已添加`);
      }
      onOpenChange(false);
    } catch (e) {
 toast.error(errorMessage(e, "保存存储源失败"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && !testing && onOpenChange(o)}>
 <DialogContent size="lg">
 <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <DialogHeader>
 <DialogTitle>{isEdit ? "编辑存储源" : "新增存储源"}</DialogTitle>
            <DialogDescription>
              密钥加密保存，通过服务端代理访问。
            </DialogDescription>
          </DialogHeader>

 <DialogBody className="flex flex-col gap-5">
            {/* Storage type switcher */}
            {!isEdit && (
 <div className="grid grid-cols-2 gap-2.5">
                <button
 type="button"
                  onClick={() => {
 setType("S3");
                    setTestResult(null);
                  }}
                  className={cn(
 "flex items-center gap-3 rounded-none border p-3.5 text-left transition-[color,background-color,border-color] duration-150 ease-[var(--ease-press)]",
 type === "S3"
 ? "border-accent bg-g2 text-fg"
 : "border-line bg-g0 text-muted hover:border-line hover:text-fg"
                  )}
                >
 <span className="flex size-9 shrink-0 items-center justify-center rounded-none border border-line bg-g0 text-accent">
 <Cloud className="size-4" />
                  </span>
 <div className="min-w-0">
 <div className="text-sm font-medium">S3 兼容对象存储</div>
 <div className="text-[11px] text-muted">
                      R2 · AWS S3 · MinIO · 阿里云 OSS
                    </div>
                  </div>
                </button>
                <button
 type="button"
                  onClick={() => {
 setType("WEBDAV");
                    setTestResult(null);
                  }}
                  className={cn(
 "flex items-center gap-3 rounded-none border p-3.5 text-left transition-[color,background-color,border-color] duration-150 ease-[var(--ease-press)]",
 type === "WEBDAV"
 ? "border-accent bg-g2 text-fg"
 : "border-line bg-g0 text-muted hover:border-line hover:text-fg"
                  )}
                >
 <span className="flex size-9 shrink-0 items-center justify-center rounded-none border border-line bg-g0 text-sky-300">
 <FolderSync className="size-4" />
                  </span>
 <div className="min-w-0">
 <div className="text-sm font-medium">WebDAV 存储</div>
 <div className="text-[11px] text-muted">
                      NAS · Alist · Nextcloud · 批量导入
                    </div>
                  </div>
                </button>
              </div>
            )}

            {/* Common Name */}
 <Field label="存储源名称" htmlFor="ss-name" required>
              <Input
 id="ss-name"
                value={name}
                maxLength={80}
                onChange={(e) => setName(e.target.value)}
                placeholder={
 type === "S3" ? "例如：Cloudflare R2 主图库" : "例如：家里 NAS 素材盘"
                }
              />
            </Field>

            {/* S3 Config Fields */}
 {type === "S3" ? (
 <div className="flex flex-col gap-4">
 <div className="flex flex-wrap items-center gap-1.5">
 <span className="mr-1 text-[11px] text-subtle">快捷预设：</span>
                  {S3_PRESETS.map((p) => (
                    <button
                      key={p.label}
 type="button"
                      onClick={() => {
                        setS3((cur) => ({ ...cur, ...p.patch }));
                        setEndpointHint(p.placeholder);
                      }}
 className="rounded-none border border-line bg-g0 px-2 py-1 text-[11px] text-muted transition-colors hover:border-accent hover:text-fg"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

 <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field
 label="Endpoint 地址"
 htmlFor="s3-endpoint"
                    required
 className="sm:col-span-2"
                  >
                    <Input
 id="s3-endpoint"
                      value={s3.endpoint}
                      onChange={(e) => setS3({ ...s3, endpoint: e.target.value })}
                      placeholder={endpointHint}
 className="font-mono text-xs"
                    />
                  </Field>
 <Field label="Bucket 名称" htmlFor="s3-bucket" required>
                    <Input
 id="s3-bucket"
                      value={s3.bucket}
                      onChange={(e) => setS3({ ...s3, bucket: e.target.value })}
 placeholder="refbox-media"
 className="font-mono text-xs"
                    />
                  </Field>
 <Field label="Region" htmlFor="s3-region" hint="R2 填 auto">
                    <Input
 id="s3-region"
                      value={s3.region}
                      onChange={(e) => setS3({ ...s3, region: e.target.value })}
 placeholder="auto"
 className="font-mono text-xs"
                    />
                  </Field>
 <Field label="Access Key ID" htmlFor="s3-ak" required>
                    <Input
 id="s3-ak"
 autoComplete="off"
                      value={s3.accessKeyId}
                      onChange={(e) => setS3({ ...s3, accessKeyId: e.target.value })}
 placeholder="AKIA..."
 className="font-mono text-xs"
                    />
                  </Field>
                  <Field
 label="Secret Access Key"
 htmlFor="s3-sk"
                    required={!isEdit}
 hint={isEdit ? "留空则保留当前已加密密钥" : undefined}
                  >
                    <Input
 id="s3-sk"
 type="password"
 autoComplete="new-password"
                      value={s3.secretAccessKey}
                      onChange={(e) =>
                        setS3({ ...s3, secretAccessKey: e.target.value })
                      }
 placeholder={isEdit ? "••••••••（留空不修改）" : "输入 Secret Key"}
 className="font-mono text-xs"
                    />
                  </Field>
                  <Field
 label="目录前缀（Prefix）"
 htmlFor="s3-prefix"
 hint="可选，例如 refbox"
                  >
                    <Input
 id="s3-prefix"
                      value={s3.prefix}
                      onChange={(e) => setS3({ ...s3, prefix: e.target.value })}
 placeholder="refbox"
 className="font-mono text-xs"
                    />
                  </Field>
 <div className="flex items-center justify-between rounded-none border border-line bg-g0 px-3.5 py-2.5">
                    <div>
 <div className="text-xs font-medium text-fg">
                        Path-Style 寻址
                      </div>
 <div className="text-[11px] text-muted">
                        MinIO / 本地 S3 建议开启
                      </div>
                    </div>
                    <Switch
                      checked={s3.forcePathStyle}
                      onCheckedChange={(v) => setS3({ ...s3, forcePathStyle: v })}
                    />
                  </div>
                </div>
              </div>
            ) : (
              /* WebDAV Config Fields */
 <div className="flex flex-col gap-4">
 <div className="flex flex-wrap items-center gap-1.5">
 <span className="mr-1 text-[11px] text-subtle">快捷预设：</span>
                  {WEBDAV_PRESETS.map((p) => (
                    <button
                      key={p.label}
 type="button"
                      onClick={() => {
                        setDav((cur) => ({ ...cur, ...p.patch }));
                        setDavHint(p.placeholder);
                      }}
 className="rounded-none border border-line bg-g0 px-2 py-1 text-[11px] text-muted transition-colors hover:border-accent hover:text-fg"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

 <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field
 label="WebDAV 服务地址"
 htmlFor="dav-url"
                    required
 className="sm:col-span-2"
                  >
                    <Input
 id="dav-url"
                      value={dav.url}
                      onChange={(e) => setDav({ ...dav, url: e.target.value })}
                      placeholder={davHint}
 className="font-mono text-xs"
                    />
                  </Field>
 <Field label="用户名" htmlFor="dav-user" hint="匿名访问可留空">
                    <Input
 id="dav-user"
 autoComplete="off"
                      value={dav.username}
                      onChange={(e) => setDav({ ...dav, username: e.target.value })}
 placeholder="username"
                    />
                  </Field>
                  <Field
 label="密码 / 应用令牌"
 htmlFor="dav-pass"
 hint={isEdit ? "留空保留当前已加密密码" : "匿名访问可留空"}
                  >
                    <Input
 id="dav-pass"
 type="password"
 autoComplete="new-password"
                      value={dav.password}
                      onChange={(e) => setDav({ ...dav, password: e.target.value })}
 placeholder={isEdit ? "••••••••（留空不修改）" : "输入密码"}
                    />
                  </Field>
                  <Field
 label="根目录（Base Path）"
 htmlFor="dav-base"
 hint="限制浏览与上传在该子目录内"
                  >
                    <Input
 id="dav-base"
                      value={dav.basePath}
                      onChange={(e) => setDav({ ...dav, basePath: e.target.value })}
 placeholder="/"
 className="font-mono text-xs"
                    />
                  </Field>
 <Field label="认证方式" htmlFor="dav-auth">
                    <Select
                      value={dav.authType}
                      onValueChange={(v) =>
                        setDav({ ...dav, authType: v as WebDavAuthType })
                      }
                    >
 <SelectTrigger id="dav-auth">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
 <SelectItem value="auto">自动协商（推荐）</SelectItem>
 <SelectItem value="password">Basic 密码认证</SelectItem>
 <SelectItem value="digest">Digest 摘要认证</SelectItem>
 <SelectItem value="none">无认证（匿名）</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                </div>
              </div>
            )}

            {/* Default & Enabled toggles */}
 <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
 <div className="flex items-center justify-between rounded-none border border-line bg-g0 px-3.5 py-2.5">
                <div>
 <div className="text-xs font-medium text-fg">设为默认上传源</div>
 <div className="text-[11px] text-muted">
                    新上传参考图将写入此存储源
                  </div>
                </div>
                <Switch
                  checked={isDefault}
                  disabled={Boolean(editing?.isDefault)}
                  onCheckedChange={(v) => {
                    setIsDefault(v);
                    if (v) setIsEnabled(true);
                  }}
                />
              </div>
 <div className="flex items-center justify-between rounded-none border border-line bg-g0 px-3.5 py-2.5">
                <div>
 <div className="text-xs font-medium text-fg">启用此存储源</div>
 <div className="text-[11px] text-muted">停用后无法设为默认或导入</div>
                </div>
                <Switch
                  checked={isDefault ? true : isEnabled}
                  disabled={isDefault}
                  onCheckedChange={setIsEnabled}
                />
              </div>
            </div>

            {/* Sidecar Auto-Sync Settings */}
            <div className="flex flex-col gap-3 rounded-none border border-line bg-g0 p-3.5">
              <div className="text-xs font-semibold text-fg">
                伴生元数据同步（.refbox.json）
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-medium text-fg">
                      仅同步带 .refbox.json 的图片
                    </div>
                    <div className="text-[11px] text-muted">
                      自动跳过未打标的散图
                    </div>
                  </div>
                  <Switch
                    checked={onlyTaggedSidecars}
                    onCheckedChange={setOnlyTaggedSidecars}
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-medium text-fg">
                      开启定时自动同步
                    </div>
                    <div className="text-[11px] text-muted">
                      按间隔自动拉取并增量合并
                    </div>
                  </div>
                  <Switch
                    checked={autoSyncEnabled}
                    onCheckedChange={setAutoSyncEnabled}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field
                  label="同步目录"
                  htmlFor="ss-sync-paths"
                  hint="逗号分隔，默认 /"
                >
                  <Input
                    id="ss-sync-paths"
                    value={syncPathsRaw}
                    onChange={(e) => setSyncPathsRaw(e.target.value)}
                    placeholder="/"
                    className="font-mono text-xs"
                  />
                </Field>
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between rounded-none border border-line bg-g1 px-3 py-2">
                    <span className="text-xs text-fg">递归子目录</span>
                    <Switch
                      checked={syncRecursive}
                      onCheckedChange={setSyncRecursive}
                    />
                  </div>
                  {autoSyncEnabled && (
                    <Field label="同步间隔（分钟）" htmlFor="ss-sync-interval">
                      <Input
                        id="ss-sync-interval"
                        type="number"
                        min={5}
                        max={10080}
                        value={syncIntervalMinutes}
                        onChange={(e) =>
                          setSyncIntervalMinutes(Number(e.target.value) || 60)
                        }
                        className="font-mono text-xs"
                      />
                    </Field>
                  )}
                </div>
              </div>
            </div>

            {/* Inline test connection result */}
            {testResult && (
              <div
                className={cn(
 "flex items-start gap-2.5 rounded-none border px-3.5 py-3 text-xs",
                  testResult.ok
 ? "border-emerald-400/20 bg-emerald-400/[0.06] text-emerald-200"
 : "border-red-400/20 bg-red-400/[0.06] text-red-200"
                )}
              >
                {testResult.ok ? (
 <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-300" />
                ) : (
 <XCircle className="mt-0.5 size-4 shrink-0 text-red-300" />
                )}
 <div className="min-w-0 flex-1">
 <div className="font-medium">
                    {testResult.ok
                      ? `连通性测试通过（${testResult.latencyMs}ms）`
 : "连通性测试失败"}
                  </div>
 <div className="mt-0.5 break-all opacity-85">
                    {testResult.message}
                  </div>
                </div>
              </div>
            )}
          </DialogBody>

 <DialogFooter className="flex-wrap justify-between gap-2">
            <Button
 type="button"
 variant="secondary"
              onClick={handleTest}
              loading={testing}
              disabled={busy}
            >
              <PlugZap />
              测试连接
            </Button>
 <div className="flex items-center gap-2">
              <Button
 type="button"
 variant="ghost"
                onClick={() => onOpenChange(false)}
                disabled={busy || testing}
              >
                取消
              </Button>
 <Button type="submit" variant="primary" loading={busy} disabled={testing}>
 {isEdit ? "保存修改" : "添加存储源"}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
