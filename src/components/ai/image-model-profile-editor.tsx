"use client";

import * as React from "react";
import { AlertCircle, Check, Download, RotateCcw, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { imageModelOverridesSchema, imageModelProfileSchema } from "@/lib/ai/image-model-profile-schema";
import { getImageModelPreset } from "@/lib/ai/image-model-profiles";
import type { ImageModelOverrides, ImageModelProfile } from "@/types/api";

export type ImageModelProfileDrafts = Record<string, ImageModelProfile | null>;

const GENERIC_BASE_PROFILE: ImageModelProfile = {
  sizes: [{ resolution: "1K", aspectRatio: "1:1", size: "1024x1024" }],
  defaultResolution: "1K",
  defaultAspectRatio: "1:1",
  qualities: [],
  maxReferences: 1,
  referenceMode: "edit",
  sendResolutionAndRatio: false,
  maxN: 1,
  defaultN: 1,
};

export function profileDraftsFromOverrides(overrides?: ImageModelOverrides): ImageModelProfileDrafts {
  return { ...(overrides ?? {}) };
}

export function parseProfileDrafts(drafts: ImageModelProfileDrafts, models: string[]): ImageModelOverrides {
  const entries = models
    .filter((model) => Object.hasOwn(drafts, model))
    .map((model) => [model, drafts[model]] as const);
  const parsed = imageModelOverridesSchema.safeParse(Object.fromEntries(entries));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error(`「${String(issue.path.join(".") || "模型")}」参数配置有误：${issue.message}`);
  }
  return parsed.data;
}

function validateImportedProfileJson(raw: string, modelId: string): {
  profile?: ImageModelProfile;
  errors: string[];
} {
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(raw);
  } catch (err) {
    return {
      errors: [`JSON 语法解析失败：${err instanceof Error ? err.message : "格式无效"}`],
    };
  }

  let candidate: unknown = parsedJson;
  if (parsedJson && typeof parsedJson === "object" && !Array.isArray(parsedJson)) {
    const record = parsedJson as Record<string, unknown>;
    if ("profile" in record && record.profile && typeof record.profile === "object") {
      candidate = record.profile;
    } else if (modelId in record && record[modelId] && typeof record[modelId] === "object") {
      candidate = record[modelId];
    } else if (!("sizes" in record) && Object.keys(record).length === 1) {
      const onlyValue = Object.values(record)[0];
      if (onlyValue && typeof onlyValue === "object") {
        candidate = onlyValue;
      }
    }
  }

  const res = imageModelProfileSchema.safeParse(candidate);
  if (!res.success) {
    return {
      errors: res.error.issues.slice(0, 8).map((issue) => {
        const path = issue.path.length > 0 ? issue.path.join(".") : "root";
        return `${path}: ${issue.message}`;
      }),
    };
  }
  return { profile: res.data, errors: [] };
}

function downloadProfileJson(modelId: string, profile: ImageModelProfile) {
  const safeName = modelId.replace(/[^a-zA-Z0-9._-]+/g, "_");
  const blob = new Blob([JSON.stringify({ modelId, profile }, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `refbox-model-${safeName}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export function ImageModelProfileEditor({
  baseUrl,
  models,
  drafts,
  onChange,
}: {
  baseUrl: string;
  models: string[];
  drafts: ImageModelProfileDrafts;
  onChange: (drafts: ImageModelProfileDrafts) => void;
}) {
  const [selection, setSelection] = React.useState("");
  const [jsonInput, setJsonInput] = React.useState("");
  const [previewProfile, setPreviewProfile] = React.useState<ImageModelProfile | null>(null);
  const [validationErrors, setValidationErrors] = React.useState<string[]>([]);
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const uid = React.useId();

  const modelId = models.includes(selection) ? selection : models[0];

  React.useEffect(() => {
    setJsonInput("");
    setPreviewProfile(null);
    setValidationErrors([]);
  }, [modelId]);

  if (!modelId) return null;

  const preset = getImageModelPreset(baseUrl.trim(), modelId);
  const hasOverride = Object.hasOwn(drafts, modelId);
  const currentOverride = hasOverride ? drafts[modelId] : undefined;
  const activeProfile: ImageModelProfile =
    currentOverride ?? (hasOverride ? GENERIC_BASE_PROFILE : preset ?? GENERIC_BASE_PROFILE);

  const restorePreset = () => {
    const remaining = { ...drafts };
    delete remaining[modelId];
    onChange(remaining);
    setPreviewProfile(null);
    setValidationErrors([]);
  };

  const handleValidateText = (text: string) => {
    setJsonInput(text);
    if (!text.trim()) {
      setPreviewProfile(null);
      setValidationErrors([]);
      return;
    }
    const result = validateImportedProfileJson(text, modelId);
    if (result.profile) {
      setPreviewProfile(result.profile);
      setValidationErrors([]);
    } else {
      setPreviewProfile(null);
      setValidationErrors(result.errors);
    }
  };

  const handleFileUpload = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    handleValidateText(text);
  };

  const confirmApplyPreview = () => {
    if (!previewProfile) return;
    onChange({ ...drafts, [modelId]: previewProfile });
    setPreviewProfile(null);
    setJsonInput("");
    setValidationErrors([]);
  };

  const displayProfile = previewProfile ?? activeProfile;
  const resolutions = Array.from(new Set(displayProfile.sizes.map((s) => s.resolution)));
  const ratios = Array.from(new Set(displayProfile.sizes.map((s) => s.aspectRatio)));

  return (
    <section className="space-y-3 border border-line bg-g0 p-3" aria-label="生图模型参数">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium text-fg">生图模型参数（JSON 配置）</h3>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => downloadProfileJson(modelId, activeProfile)}
          >
            <Download className="size-3.5" />
            导出当前 JSON
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload className="size-3.5" />
            导入 JSON
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              void handleFileUpload(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </div>
      </div>

      <Field label="配置模型" htmlFor={`${uid}-model`}>
        <Select value={modelId} onValueChange={setSelection}>
          <SelectTrigger id={`${uid}-model`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {models.map((model) => (
              <SelectItem key={model} value={model}>
                {model}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="mr-auto text-muted">
          当前生效：
          {currentOverride
            ? "自定义 JSON 配置"
            : preset && !hasOverride
              ? "PopGo 内置预设"
              : "通用生图配置"}
        </span>
        {hasOverride && (
          <Button type="button" size="sm" variant="ghost" onClick={restorePreset}>
            <RotateCcw className="size-3.5" />
            {preset ? "恢复内置预设" : "恢复通用配置"}
          </Button>
        )}
        {preset && currentOverride === undefined && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => onChange({ ...drafts, [modelId]: null })}
          >
            切换为通用配置
          </Button>
        )}
      </div>

      {/* Active or Preview Summary */}
      <div className="space-y-1.5 border border-line bg-g1 p-2.5 text-xs">
        <div className="font-medium text-fg">
          {previewProfile ? "待确认的导入配置预览" : "当前模型能力摘要"}
        </div>
        <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-muted">
          <span>尺寸组合：{displayProfile.sizes.length} 项（{resolutions.join("/")}）</span>
          <span>画幅数：{ratios.length} 种</span>
          <span>
            默认：{displayProfile.defaultResolution} · {displayProfile.defaultAspectRatio}
            {displayProfile.defaultQuality ? ` · ${displayProfile.defaultQuality}` : ""}
          </span>
          <span>
            参考图：{displayProfile.maxReferences} 张（{displayProfile.referenceMode}）
          </span>
          <span>
            请求数量 n：1–{displayProfile.maxN ?? 1}（默认 {displayProfile.defaultN ?? 1}
            {displayProfile.outputsPerRequest ? `，单次出 ${displayProfile.outputsPerRequest} 张` : ""}）
          </span>
          <span>
            工作台高级参数：
            {(displayProfile.extraParams ?? []).filter((p) => p.visibleInWorkbench !== false).length} 项
          </span>
        </div>
        {displayProfile.extraParams && displayProfile.extraParams.length > 0 && (
          <div className="flex flex-wrap gap-1 pt-1 font-mono text-[11px] text-subtle">
            {displayProfile.extraParams.map((p) => (
              <span key={p.key} className="border border-line bg-g0 px-1.5 py-0.5">
                {p.key} ({p.type})
              </span>
            ))}
          </div>
        )}
      </div>

      {/* JSON paste/edit area */}
      <Field
        label="粘贴或校验 RefBox 模型配置 JSON"
        htmlFor={`${uid}-json`}
        hint="支持上传导出的 { modelId, profile } 或纯 profile JSON；校验通过并确认后才替换当前配置。"
      >
        <Textarea
          id={`${uid}-json`}
          rows={5}
          className="font-mono text-xs"
          placeholder='可将“导出当前 JSON”的内容微调后粘贴到此处，或点击右上角“导入 JSON”上传文件'
          value={jsonInput}
          onChange={(e) => handleValidateText(e.target.value)}
        />
      </Field>

      {validationErrors.length > 0 && (
        <div className="space-y-1 border border-red-400/30 bg-red-400/[0.06] p-2.5 text-xs text-red-200">
          <div className="flex items-center gap-1.5 font-medium">
            <AlertCircle className="size-3.5 shrink-0 text-red-300" />
            校验未通过，将继续沿用当前生效配置：
          </div>
          <ul className="list-inside list-disc space-y-0.5 font-mono text-[11px]">
            {validationErrors.map((err, i) => (
              <li key={i}>{err}</li>
            ))}
          </ul>
        </div>
      )}

      {previewProfile && validationErrors.length === 0 && (
        <div className="flex items-center justify-between gap-2 border border-accent/40 bg-accent/10 px-3 py-2 text-xs">
          <span className="text-fg">JSON 校验通过，请确认是否替换当前模型配置。</span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                setPreviewProfile(null);
                setJsonInput("");
              }}
            >
              取消
            </Button>
            <Button type="button" size="sm" variant="primary" onClick={confirmApplyPreview}>
              <Check className="size-3.5" />
              确认替换配置
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
