"use client";

import * as React from "react";
import {
  Check,
  CheckCircle2,
  Cpu,
  Download,
  Loader2,
  PlugZap,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import type {
  AiProviderCapability,
  AiProviderDTO,
  AiProviderScope,
  AiProviderTestResponse,
  AiProviderType,
  CreateAiProviderRequest,
  UpdateAiProviderRequest,
} from "@/types/api";
import { api, errorMessage } from "@/hooks/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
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

const GEMINI_IMAGE_SUGGESTIONS = [
  "gemini-2.5-flash-image",
  "imagen-3.0-generate-002",
];

const GEMINI_CHAT_SUGGESTIONS = [
  "gemini-2.5-flash",
  "gemini-2.5-pro",
];

const GEMINI_SUGGESTIONS = [
  "gemini-2.5-flash-image",
  "gemini-2.5-flash",
  "gemini-2.5-pro",
  "imagen-3.0-generate-002",
];

const OPENAI_IMAGE_SUGGESTIONS = [
  "gpt-image-1",
  "dall-e-3",
];

const OPENAI_CHAT_SUGGESTIONS = [
  "gpt-4o-mini",
  "gpt-4o",
  "deepseek-chat",
];

const OPENAI_SUGGESTIONS = [
  "gpt-image-1",
  "gpt-4o-mini",
  "gpt-4o",
  "dall-e-3",
];

type RemoteFilter = "all" | "image" | "chat" | "unselected";

function isImageModelId(id: string): boolean {
  const lower = id.toLowerCase();
  return (
    lower.includes("image") ||
    lower.includes("imagen") ||
    lower.includes("banana") ||
    lower.includes("seedream") ||
    lower.includes("midjourney") ||
    lower.startsWith("mj") ||
    lower.includes("flux") ||
    lower.includes("dall") ||
    lower.includes("ideogram") ||
    lower.includes("kolors")
  );
}

interface ProviderTemplate {
  id: string;
  label: string;
  capability: AiProviderCapability;
  providerType: AiProviderType;
  name: string;
  baseUrl: string;
  models: string[];
  defaultModel: string;
}

const TEMPLATES_BY_CAPABILITY: Record<AiProviderCapability, ProviderTemplate[]> = {
  IMAGE: [
    {
      id: "gemini-image",
      label: "Google Gemini / Imagen 生图",
      capability: "IMAGE",
      providerType: "GEMINI",
      name: "Google Gemini 生图",
      baseUrl: "https://generativelanguage.googleapis.com",
      models: ["gemini-2.5-flash-image", "imagen-3.0-generate-002"],
      defaultModel: "gemini-2.5-flash-image",
    },
    {
      id: "openai-image",
      label: "OpenAI 生图",
      capability: "IMAGE",
      providerType: "OPENAI_COMPAT",
      name: "OpenAI 生图",
      baseUrl: "https://api.openai.com/v1",
      models: ["gpt-image-1", "dall-e-3"],
      defaultModel: "gpt-image-1",
    },
    {
      id: "newapi-image",
      label: "NewAPI 生图中转",
      capability: "IMAGE",
      providerType: "OPENAI_COMPAT",
      name: "NewAPI 生图渠道",
      baseUrl: "https://your-proxy.example.com/v1",
      models: [],
      defaultModel: "",
    },
  ],
  CHAT: [
    {
      id: "openai-chat",
      label: "OpenAI 对话",
      capability: "CHAT",
      providerType: "OPENAI_COMPAT",
      name: "OpenAI 对话",
      baseUrl: "https://api.openai.com/v1",
      models: ["gpt-4o-mini", "gpt-4o"],
      defaultModel: "gpt-4o-mini",
    },
    {
      id: "deepseek-chat",
      label: "DeepSeek 对话",
      capability: "CHAT",
      providerType: "OPENAI_COMPAT",
      name: "DeepSeek 对话",
      baseUrl: "https://api.deepseek.com/v1",
      models: ["deepseek-chat"],
      defaultModel: "deepseek-chat",
    },
    {
      id: "gemini-chat",
      label: "Google Gemini 对话",
      capability: "CHAT",
      providerType: "GEMINI",
      name: "Google Gemini 对话",
      baseUrl: "https://generativelanguage.googleapis.com",
      models: ["gemini-2.5-flash", "gemini-2.5-pro"],
      defaultModel: "gemini-2.5-flash",
    },
    {
      id: "newapi-chat",
      label: "NewAPI 对话中转",
      capability: "CHAT",
      providerType: "OPENAI_COMPAT",
      name: "NewAPI 对话渠道",
      baseUrl: "https://your-proxy.example.com/v1",
      models: [],
      defaultModel: "",
    },
  ],
  BOTH: [
    {
      id: "gemini-both",
      label: "Google Gemini (兼用)",
      capability: "BOTH",
      providerType: "GEMINI",
      name: "Google Gemini",
      baseUrl: "https://generativelanguage.googleapis.com",
      models: ["gemini-2.5-flash-image", "gemini-2.5-flash", "imagen-3.0-generate-002"],
      defaultModel: "gemini-2.5-flash-image",
    },
    {
      id: "openai-both",
      label: "OpenAI 官方 (兼用)",
      capability: "BOTH",
      providerType: "OPENAI_COMPAT",
      name: "OpenAI Official",
      baseUrl: "https://api.openai.com/v1",
      models: ["gpt-image-1", "gpt-4o-mini", "dall-e-3"],
      defaultModel: "gpt-image-1",
    },
    {
      id: "newapi-both",
      label: "NewAPI / OneAPI 中转站 (兼用)",
      capability: "BOTH",
      providerType: "OPENAI_COMPAT",
      name: "NewAPI 中转渠道",
      baseUrl: "https://your-proxy.example.com/v1",
      models: [],
      defaultModel: "",
    },
  ],
};

function defaultPresetFor(
  capability: AiProviderCapability,
  providerType: AiProviderType
): { models: string[]; defaultModel: string } {
  if (providerType === "GEMINI") {
    if (capability === "IMAGE") {
      return {
        models: ["gemini-2.5-flash-image", "imagen-3.0-generate-002"],
        defaultModel: "gemini-2.5-flash-image",
      };
    }
    if (capability === "CHAT") {
      return {
        models: ["gemini-2.5-flash", "gemini-2.5-pro"],
        defaultModel: "gemini-2.5-flash",
      };
    }
    return {
      models: ["gemini-2.5-flash-image", "gemini-2.5-flash", "imagen-3.0-generate-002"],
      defaultModel: "gemini-2.5-flash-image",
    };
  }
  if (capability === "IMAGE") {
    return { models: ["gpt-image-1", "dall-e-3"], defaultModel: "gpt-image-1" };
  }
  if (capability === "CHAT") {
    return { models: ["gpt-4o-mini", "gpt-4o"], defaultModel: "gpt-4o-mini" };
  }
  return {
    models: ["gpt-image-1", "gpt-4o-mini", "dall-e-3"],
    defaultModel: "gpt-image-1",
  };
}

function defaultRemoteFilterFor(capability: AiProviderCapability): RemoteFilter {
  if (capability === "IMAGE") return "image";
  if (capability === "CHAT") return "chat";
  return "all";
}

export function AiProviderDialog({
  open,
  onOpenChange,
  scope,
  editing,
  defaultCapability = "IMAGE",
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  scope: AiProviderScope;
  editing: AiProviderDTO | null;
  defaultCapability?: AiProviderCapability;
  onSaved: () => void;
}) {
  const isEdit = Boolean(editing);
  const apiBase =
    scope === "GLOBAL" ? "/api/admin/ai-providers" : "/api/ai/providers";

  const [name, setName] = React.useState("");
  const [capability, setCapability] =
    React.useState<AiProviderCapability>(defaultCapability);
  const [providerType, setProviderType] =
    React.useState<AiProviderType>("GEMINI");
  const [baseUrl, setBaseUrl] = React.useState("");
  const [apiKey, setApiKey] = React.useState("");
  const [models, setModels] = React.useState<string[]>([
    "gemini-2.5-flash-image",
    "gemini-2.5-flash",
  ]);
  const [defaultModel, setDefaultModel] = React.useState("gemini-2.5-flash-image");
  const [modelInput, setModelInput] = React.useState("");
  const [isDefault, setIsDefault] = React.useState(false);
  const [isEnabled, setIsEnabled] = React.useState(true);

  const [saving, setSaving] = React.useState(false);
  const [testing, setTesting] = React.useState(false);
  const [fetchingModels, setFetchingModels] = React.useState(false);
  const [testResult, setTestResult] =
    React.useState<AiProviderTestResponse | null>(null);
  const [remoteModels, setRemoteModels] = React.useState<string[]>([]);
  const [remoteSearch, setRemoteSearch] = React.useState("");
  const [remoteFilter, setRemoteFilter] = React.useState<RemoteFilter>("all");

  const runRemoteModelFetch = React.useCallback(
    async (opts: {
      silent?: boolean;
      providerType: AiProviderType;
      providerId?: string;
      baseUrl: string;
      apiKey: string;
      model?: string;
    }) => {
      setFetchingModels(true);
      try {
        const res = await api<AiProviderTestResponse>(`${apiBase}/test`, {
          method: "POST",
          json: {
            providerType: opts.providerType,
            providerId: opts.providerId,
            baseUrl: opts.baseUrl.trim() || null,
            apiKey: opts.apiKey.trim() || undefined,
            model: opts.model || null,
          },
        });
        setTestResult(res);
        if (res.detectedModels?.length) {
          setRemoteModels(res.detectedModels);
        }
        if (!opts.silent) {
          if (res.ok) {
            toast.success(
              res.detectedModels?.length
                ? `已拉取 ${res.detectedModels.length} 个远端可用模型 (${res.latencyMs}ms)`
                : `连接成功 (${res.latencyMs}ms)`
            );
          } else {
            toast.error(res.message);
          }
        }
      } catch (err) {
        if (!opts.silent) {
          toast.error(errorMessage(err, "拉取模型失败"));
        }
      } finally {
        setFetchingModels(false);
      }
    },
    [apiBase]
  );

  React.useEffect(() => {
    if (!open) return;
    setTestResult(null);
    setModelInput("");
    setRemoteModels([]);
    setRemoteSearch("");
    if (editing) {
      const cap = editing.capability ?? "BOTH";
      setCapability(cap);
      setRemoteFilter(defaultRemoteFilterFor(cap));
      setName(editing.name);
      setProviderType(editing.providerType);
      setBaseUrl(editing.baseUrl ?? "");
      setApiKey("");
      setModels(editing.models);
      setDefaultModel(editing.defaultModel ?? editing.models[0] ?? "");
      setIsDefault(editing.isDefault);
      setIsEnabled(editing.isEnabled);

      // Auto-fetch available models in background when editing a saved provider
      void runRemoteModelFetch({
        silent: true,
        providerType: editing.providerType,
        providerId: editing.id,
        baseUrl: editing.baseUrl ?? "",
        apiKey: "",
        model: editing.defaultModel ?? editing.models[0],
      });
    } else {
      const initialCap = defaultCapability ?? "IMAGE";
      const initialType: AiProviderType =
        initialCap === "CHAT" ? "OPENAI_COMPAT" : "GEMINI";
      const firstTpl = TEMPLATES_BY_CAPABILITY[initialCap][0];
      setCapability(initialCap);
      setRemoteFilter(defaultRemoteFilterFor(initialCap));
      setProviderType(firstTpl?.providerType ?? initialType);
      setName(firstTpl?.name ?? "AI 渠道");
      setBaseUrl(
        firstTpl?.baseUrl ??
          (initialType === "GEMINI"
            ? "https://generativelanguage.googleapis.com"
            : "https://api.openai.com/v1")
      );
      setApiKey("");
      const preset = defaultPresetFor(
        initialCap,
        firstTpl?.providerType ?? initialType
      );
      setModels(firstTpl?.models ?? preset.models);
      setDefaultModel(firstTpl?.defaultModel ?? preset.defaultModel);
      setIsDefault(false);
      setIsEnabled(true);
    }
  }, [open, editing, defaultCapability, runRemoteModelFetch]);

  const templates = TEMPLATES_BY_CAPABILITY[capability];

  const handleCapabilityChange = (nextCap: AiProviderCapability) => {
    setCapability(nextCap);
    setRemoteFilter(defaultRemoteFilterFor(nextCap));
    if (!isEdit) {
      const firstTpl = TEMPLATES_BY_CAPABILITY[nextCap][0];
      if (firstTpl) {
        setProviderType(firstTpl.providerType);
        setName(firstTpl.name);
        setBaseUrl(firstTpl.baseUrl);
        setModels(firstTpl.models);
        setDefaultModel(firstTpl.defaultModel);
      } else {
        const preset = defaultPresetFor(nextCap, providerType);
        setModels(preset.models);
        setDefaultModel(preset.defaultModel);
      }
      setTestResult(null);
      setRemoteModels([]);
    }
  };

  const applyTemplate = (tplId: string) => {
    const tpl = templates.find((t) => t.id === tplId);
    if (!tpl) return;
    setProviderType(tpl.providerType);
    if (!isEdit) setName(tpl.name);
    setBaseUrl(tpl.baseUrl);
    setModels(tpl.models);
    setDefaultModel(tpl.defaultModel);
    setTestResult(null);
    setRemoteModels([]);
  };

  const addModel = (raw: string) => {
    const clean = raw.trim();
    if (!clean) return;
    if (!models.includes(clean)) {
      const next = [...models, clean];
      setModels(next);
      if (!defaultModel) setDefaultModel(clean);
    }
    setModelInput("");
  };

  const removeModel = (target: string) => {
    const next = models.filter((m) => m !== target);
    setModels(next);
    if (defaultModel === target) {
      setDefaultModel(next[0] ?? "");
    }
  };

  const toggleRemoteModel = (id: string) => {
    if (models.includes(id)) {
      removeModel(id);
    } else {
      const next = [...models, id];
      setModels(next);
      if (!defaultModel) setDefaultModel(id);
    }
  };

  const handleTest = async () => {
    if (!isEdit && !apiKey.trim()) {
      toast.error("请先填写 API Key 再测试连通性");
      return;
    }
    setTesting(true);
    await runRemoteModelFetch({
      silent: false,
      providerType,
      providerId: editing?.id,
      baseUrl,
      apiKey,
      model: defaultModel || models[0],
    });
    setTesting(false);
  };

  const handleFetchModels = async () => {
    if (!isEdit && !apiKey.trim()) {
      toast.error("请先填写 API Key 再拉取可用模型");
      return;
    }
    await runRemoteModelFetch({
      silent: false,
      providerType,
      providerId: editing?.id,
      baseUrl,
      apiKey,
      model: defaultModel || models[0],
    });
  };

  const filteredRemoteModels = React.useMemo(() => {
    const q = remoteSearch.trim().toLowerCase();
    return remoteModels.filter((id) => {
      if (q && !id.toLowerCase().includes(q)) return false;
      if (remoteFilter === "image" && !isImageModelId(id)) return false;
      if (remoteFilter === "chat" && isImageModelId(id)) return false;
      if (remoteFilter === "unselected" && models.includes(id)) return false;
      return true;
    });
  }, [remoteModels, remoteSearch, remoteFilter, models]);

  const invalidPresetModels = React.useMemo(() => {
    if (remoteModels.length === 0) return [];
    const remoteSet = new Set(remoteModels);
    return models.filter((m) => !remoteSet.has(m));
  }, [models, remoteModels]);

  const selectAllFiltered = () => {
    if (filteredRemoteModels.length === 0) return;
    const merged = Array.from(new Set([...models, ...filteredRemoteModels])).slice(0, 200);
    setModels(merged);
    if (!defaultModel && merged[0]) setDefaultModel(merged[0]);
    toast.success(`已勾选 ${filteredRemoteModels.length} 个筛选模型`);
  };

  const removeInvalidPresets = () => {
    if (invalidPresetModels.length === 0) return;
    const remoteSet = new Set(remoteModels);
    const next = models.filter((m) => remoteSet.has(m));
    setModels(next);
    if (!next.includes(defaultModel)) {
      setDefaultModel(next[0] ?? "");
    }
    toast.success(`已清理 ${invalidPresetModels.length} 个远端不存在的预设模型`);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error("请填写渠道名称");
      return;
    }
    if (!isEdit && !apiKey.trim()) {
      toast.error("请填写 API Key");
      return;
    }
    if (models.length === 0) {
      toast.error("请先点击「自动拉取可用模型」勾选或手动添加至少 1 个模型");
      return;
    }

    setSaving(true);
    try {
      if (isEdit && editing) {
        const payload: UpdateAiProviderRequest = {
          name: name.trim(),
          capability,
          baseUrl: baseUrl.trim() || null,
          ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
          models,
          defaultModel: defaultModel || models[0] || null,
          isDefault,
          isEnabled,
        };
        await api(`${apiBase}/${encodeURIComponent(editing.id)}`, {
          method: "PATCH",
          json: payload,
        });
        toast.success("AI 渠道已更新");
      } else {
        const payload: CreateAiProviderRequest = {
          name: name.trim(),
          providerType,
          capability,
          baseUrl: baseUrl.trim() || null,
          apiKey: apiKey.trim(),
          models,
          defaultModel: defaultModel || models[0] || null,
          isDefault,
          isEnabled,
        };
        await api(apiBase, {
          method: "POST",
          json: payload,
        });
        toast.success("AI 渠道已添加");
      }
      onSaved();
      onOpenChange(false);
    } catch (err) {
      toast.error(errorMessage(err, isEdit ? "更新失败" : "创建失败"));
    } finally {
      setSaving(false);
    }
  };

  const suggestions =
    providerType === "GEMINI"
      ? capability === "IMAGE"
        ? GEMINI_IMAGE_SUGGESTIONS
        : capability === "CHAT"
          ? GEMINI_CHAT_SUGGESTIONS
          : GEMINI_SUGGESTIONS
      : capability === "IMAGE"
        ? OPENAI_IMAGE_SUGGESTIONS
        : capability === "CHAT"
          ? OPENAI_CHAT_SUGGESTIONS
          : OPENAI_SUGGESTIONS;

  return (
    <Dialog open={open} onOpenChange={(o) => !saving && onOpenChange(o)}>
      <DialogContent size="xl">
        <DialogHeader>
          <DialogTitle>
            {isEdit
              ? `编辑${scope === "GLOBAL" ? "全局" : "个人"} AI 渠道`
              : `添加${scope === "GLOBAL" ? "全局" : "个人"} AI 渠道`}
          </DialogTitle>
          <DialogDescription>
            可将生图 API 与对话/润色 API 分开配置，也支持单个中转站同时兼用；支持自动拉取远端模型清单并按需勾选。
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <DialogBody className="flex flex-col gap-4">
            <Field
              label="渠道用途"
              hint="生图与对话润色各自维护独立默认渠道；兼用渠道可同时用于两者"
            >
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    {
                      value: "IMAGE",
                      title: "仅生图 API",
                      desc: "用于工作台生成与改图",
                    },
                    {
                      value: "CHAT",
                      title: "仅对话 / 润色 API",
                      desc: "用于润色、互译与反推",
                    },
                    {
                      value: "BOTH",
                      title: "生图 + 对话兼用",
                      desc: "同一密钥/中转站通用",
                    },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => handleCapabilityChange(opt.value)}
                    className={cn(
                      "rounded-xl border px-3 py-2 text-left transition-colors",
                      capability === opt.value
                        ? "border-amber/50 bg-amber/10 text-ivory"
                        : "border-white/[0.08] bg-white/[0.02] text-muted hover:border-white/[0.18] hover:text-ivory"
                    )}
                  >
                    <div
                      className={cn(
                        "text-xs font-semibold",
                        capability === opt.value ? "text-amber" : "text-ivory"
                      )}
                    >
                      {opt.title}
                    </div>
                    <div className="mt-0.5 text-[11px] text-muted">
                      {opt.desc}
                    </div>
                  </button>
                ))}
              </div>
            </Field>

            {!isEdit && (
              <div>
                <div className="mb-2 text-[12px] font-medium text-muted">
                  快速填充模板
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {templates.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => applyTemplate(tpl.id)}
                      className={cn(
                        "rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors",
                        providerType === tpl.providerType &&
                          baseUrl === tpl.baseUrl
                          ? "border-amber/40 bg-amber/10 text-amber"
                          : "border-white/[0.08] bg-white/[0.03] text-muted hover:text-ivory"
                      )}
                    >
                      {tpl.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="渠道名称" required htmlFor="ai-name">
                <Input
                  id="ai-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="例如：主站 Gemini / NewAPI 中转站"
                  maxLength={80}
                  required
                />
              </Field>

              <Field label="协议类型">
                <Select
                  value={providerType}
                  onValueChange={(v) => {
                    const next = v as AiProviderType;
                    setProviderType(next);
                    if (!isEdit) {
                      setBaseUrl(
                        next === "GEMINI"
                          ? "https://generativelanguage.googleapis.com"
                          : "https://api.openai.com/v1"
                      );
                      const preset = defaultPresetFor(capability, next);
                      setModels(preset.models);
                      setDefaultModel(preset.defaultModel);
                    }
                  }}
                  disabled={isEdit}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="GEMINI">Google Gemini / Imagen</SelectItem>
                    <SelectItem value="OPENAI_COMPAT">
                      OpenAI / 兼容中转站
                    </SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field
                label="Base URL"
                htmlFor="ai-base-url"
                hint={
                  providerType === "GEMINI"
                    ? "默认 https://generativelanguage.googleapis.com"
                    : "默认 https://api.openai.com/v1（NewAPI 填至 /v1）"
                }
              >
                <Input
                  id="ai-base-url"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  placeholder={
                    providerType === "GEMINI"
                      ? "https://generativelanguage.googleapis.com"
                      : "https://api.openai.com/v1"
                  }
                  className="font-mono text-[13px]"
                />
              </Field>

              <Field
                label="API Key"
                required={!isEdit}
                htmlFor="ai-api-key"
                hint={
                  isEdit
                    ? `已保存：${editing?.apiKeyMasked}，留空保持不变`
                    : "AES-256-GCM 加密存储"
                }
              >
                <Input
                  id="ai-api-key"
                  type="password"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder={isEdit ? "留空保持原密钥不变…" : "输入 API Key…"}
                  autoComplete="off"
                  className="font-mono text-[13px]"
                />
              </Field>
            </div>

            {/* Test & Fetch Action Bar */}
            <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-muted">
                  {fetchingModels
                    ? "正在向接口拉取可用模型清单…"
                    : "填写 Base URL 与 Key 后，点击右侧按钮自动检测并拉取可用模型"}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    loading={testing}
                    onClick={handleTest}
                  >
                    <PlugZap className="size-3.5" />
                    测试连通性
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="accent"
                    loading={fetchingModels && !testing}
                    onClick={handleFetchModels}
                  >
                    <Download className="size-3.5" />
                    自动拉取可用模型
                  </Button>
                </div>
              </div>

              {testResult && (
                <div
                  className={cn(
                    "mt-3 flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs",
                    testResult.ok
                      ? "border-emerald-400/25 bg-emerald-400/[0.06] text-emerald-200"
                      : "border-red-400/25 bg-red-400/[0.06] text-red-200"
                  )}
                >
                  <span className="flex items-center gap-1.5 font-medium">
                    {testResult.ok ? (
                      <CheckCircle2 className="size-3.5 text-emerald-300" />
                    ) : (
                      <XCircle className="size-3.5 text-red-300" />
                    )}
                    {testResult.message}
                  </span>
                  <span className="font-mono text-[11px] opacity-80">
                    {testResult.latencyMs}ms
                  </span>
                </div>
              )}
            </div>

            {/* Interactive Remote Model Picker */}
            {remoteModels.length > 0 && (
              <div className="rounded-xl border border-amber/25 bg-amber/[0.03] p-3.5">
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Sparkles className="size-4 text-amber" />
                    <span className="text-xs font-semibold text-ivory">
                      远端可用模型选择器（点击勾选/取消添加）
                    </span>
                    <Badge variant="amber" size="sm" className="tabular-nums">
                      共 {remoteModels.length} 个
                    </Badge>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {invalidPresetModels.length > 0 && (
                      <Button
                        type="button"
                        size="sm"
                        variant="danger"
                        className="h-7 px-2 text-[11px]"
                        onClick={removeInvalidPresets}
                      >
                        <Trash2 className="size-3" />
                        清理无效预设 ({invalidPresetModels.length})
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="h-7 px-2 text-[11px]"
                      onClick={selectAllFiltered}
                    >
                      全选当前筛选 ({filteredRemoteModels.length})
                    </Button>
                  </div>
                </div>

                <div className="mb-2.5 flex flex-wrap items-center gap-2">
                  <div className="relative min-w-44 flex-1">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted" />
                    <Input
                      value={remoteSearch}
                      onChange={(e) => setRemoteSearch(e.target.value)}
                      placeholder="搜索模型名称，如 banana / gpt-image / seedream…"
                      className="h-8 pl-8 text-xs"
                    />
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {(
                      [
                        ["all", "全部"],
                        ["image", "生图模型"],
                        ["chat", "对话/视觉"],
                        ["unselected", "未添加"],
                      ] as const
                    ).map(([k, label]) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setRemoteFilter(k)}
                        className={cn(
                          "rounded-md border px-2 py-1 text-[11px] transition-colors",
                          remoteFilter === k
                            ? "border-amber/50 bg-amber/15 text-amber"
                            : "border-white/[0.08] bg-white/[0.03] text-muted hover:text-ivory"
                        )}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid max-h-48 grid-cols-1 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
                  {filteredRemoteModels.length === 0 ? (
                    <div className="col-span-full py-6 text-center text-xs text-muted">
                      没有匹配的远端模型
                    </div>
                  ) : (
                    filteredRemoteModels.map((id) => {
                      const checked = models.includes(id);
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => toggleRemoteModel(id)}
                          className={cn(
                            "flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left font-mono text-[11.5px] transition-all",
                            checked
                              ? "border-amber/50 bg-amber/15 text-ivory"
                              : "border-white/[0.07] bg-black/25 text-muted hover:border-white/[0.18] hover:text-ivory"
                          )}
                        >
                          <span
                            className={cn(
                              "flex size-3.5 shrink-0 items-center justify-center rounded border",
                              checked
                                ? "border-amber bg-amber text-canvas"
                                : "border-white/25"
                            )}
                          >
                            {checked && <Check className="size-2.5 stroke-[3]" />}
                          </span>
                          <span className="truncate">{id}</span>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {/* Selected Models */}
            <Field
              label={`已添加模型清单 (${models.length})`}
              hint="支持勾选远端模型或手动输入模型 ID 回车添加"
            >
              <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-2">
                {fetchingModels && remoteModels.length === 0 && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-amber">
                    <Loader2 className="size-3 animate-spin" />
                    拉取远端模型中…
                  </span>
                )}
                {models.map((m) => (
                  <Badge
                    key={m}
                    variant={m === defaultModel ? "amber" : "default"}
                    className="gap-1 pr-1.5 font-mono text-[11px]"
                  >
                    <Cpu className="size-3" />
                    {m}
                    <button
                      type="button"
                      onClick={() => removeModel(m)}
                      className="ml-0.5 rounded-full p-0.5 hover:bg-white/10"
                      aria-label={`移除模型 ${m}`}
                    >
                      <X className="size-2.5" />
                    </button>
                  </Badge>
                ))}
                <input
                  value={modelInput}
                  onChange={(e) => setModelInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === ",") {
                      e.preventDefault();
                      addModel(modelInput);
                    }
                  }}
                  placeholder={
                    models.length === 0
                      ? "请上方拉取勾选模型，或手动输入模型 ID 回车…"
                      : "继续手动添加模型 ID…"
                  }
                  className="min-w-44 flex-1 bg-transparent font-mono text-xs text-ivory placeholder:text-subtle outline-none"
                />
                {modelInput.trim() && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-6 px-2 text-xs"
                    onClick={() => addModel(modelInput)}
                  >
                    <Plus className="size-3" />
                    添加
                  </Button>
                )}
                {models.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setModels([]);
                      setDefaultModel("");
                    }}
                    className="ml-auto text-[11px] text-subtle hover:text-red-300"
                  >
                    清空
                  </button>
                )}
              </div>

              {remoteModels.length === 0 && (
                <div className="flex flex-wrap items-center gap-1 pt-1">
                  <span className="text-[11px] text-subtle">参考预设：</span>
                  {suggestions
                    .filter((s) => !models.includes(s))
                    .map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => addModel(s)}
                        className="rounded-full border border-white/[0.06] bg-white/[0.02] px-2 py-0.5 font-mono text-[10.5px] text-muted transition-colors hover:border-amber/40 hover:text-ivory"
                      >
                        + {s}
                      </button>
                    ))}
                </div>
              )}
            </Field>

            {models.length > 0 && (
              <Field
                label={
                  capability === "CHAT"
                    ? "默认对话模型"
                    : capability === "IMAGE"
                      ? "默认生图模型"
                      : "默认模型"
                }
              >
                <Select
                  value={defaultModel || models[0]}
                  onValueChange={setDefaultModel}
                >
                  <SelectTrigger className="font-mono text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {models.map((m) => (
                      <SelectItem key={m} value={m} className="font-mono text-xs">
                        {m}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-white/[0.02] px-3.5 py-2.5">
                <div>
                  <div className="text-xs font-medium text-ivory">
                    {capability === "CHAT"
                      ? "设为默认对话渠道"
                      : capability === "IMAGE"
                        ? "设为默认生图渠道"
                        : "设为默认兼用渠道"}
                  </div>
                  <div className="text-[11px] text-muted">
                    {capability === "CHAT"
                      ? "提示词润色、互译与反推优先选用"
                      : capability === "IMAGE"
                        ? "工作台生图与改图优先选用"
                        : "同类型下优先选用"}
                  </div>
                </div>
                <Switch
                  checked={isDefault}
                  onCheckedChange={(v) => {
                    setIsDefault(v);
                    if (v) setIsEnabled(true);
                  }}
                />
              </div>
              <div className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-white/[0.02] px-3.5 py-2.5">
                <div>
                  <div className="text-xs font-medium text-ivory">启用状态</div>
                  <div className="text-[11px] text-muted">停用后不在可选列表中显示</div>
                </div>
                <Switch
                  checked={isEnabled}
                  disabled={isDefault}
                  onCheckedChange={setIsEnabled}
                />
              </div>
            </div>
          </DialogBody>

          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => onOpenChange(false)}
              disabled={saving}
            >
              取消
            </Button>
            <Button type="submit" variant="primary" loading={saving}>
              {isEdit ? "保存修改" : "添加渠道"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
