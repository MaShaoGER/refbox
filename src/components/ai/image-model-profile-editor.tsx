import * as React from "react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { imageModelOverridesSchema } from "@/lib/ai/image-model-profile-schema";
import { getImageModelPreset } from "@/lib/ai/image-model-profiles";
import type { ImageModelOverrides, ImageModelProfile } from "@/types/api";

type ProfileDraft = Omit<ImageModelProfile, "sizes" | "qualities" | "maxReferences"> & {
  sizes: string;
  qualities: string;
  maxReferences: string;
};

export type ImageModelProfileDrafts = Record<string, ProfileDraft | null>;

export function profileDraftsFromOverrides(overrides?: ImageModelOverrides): ImageModelProfileDrafts {
  return Object.fromEntries(Object.entries(overrides ?? {}).map(([model, profile]) =>
    [model, profile ? toDraft(profile) : null]
  ));
}

function toDraft(profile: ImageModelProfile): ProfileDraft {
  return {
    ...profile,
    maxReferences: String(profile.maxReferences),
    qualities: profile.qualities.join(", "),
    sizes: profile.sizes.map(({ resolution, aspectRatio, size }) =>
      `${resolution} ${aspectRatio} ${size}`
    ).join("\n"),
  };
}

export function parseProfileDrafts(drafts: ImageModelProfileDrafts, models: string[]): ImageModelOverrides {
  const entries = models.filter((model) => Object.hasOwn(drafts, model)).map((model) => {
    const draft = drafts[model];
    if (!draft) return [model, null] as const;
    const sizes = draft.sizes.split("\n").map((line) => line.trim()).filter(Boolean).map((line) => {
      const [resolution, aspectRatio, size, extra] = line.split(/\s+/);
      if (!resolution || !aspectRatio || !size || extra) {
        throw new Error(`「${model}」的尺寸表每行应填写分辨率、比例和像素尺寸`);
      }
      return { resolution, aspectRatio, size };
    });
    return [model, {
      ...draft,
      defaultQuality: draft.defaultQuality?.trim() || undefined,
      maxReferences: draft.maxReferences.trim() ? Number(draft.maxReferences) : NaN,
      qualities: draft.qualities.split(/[,，]/).map((value) => value.trim()).filter(Boolean),
      sizes,
    }] as const;
  });
  const parsed = imageModelOverridesSchema.safeParse(Object.fromEntries(entries));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error(`「${String(issue.path[0] ?? "模型")}」参数配置有误：${issue.message}`);
  }
  return parsed.data;
}

const EMPTY_PROFILE: ImageModelProfile = {
  sizes: [{ resolution: "1K", aspectRatio: "1:1", size: "1024x1024" }],
  defaultResolution: "1K",
  defaultAspectRatio: "1:1",
  qualities: [],
  maxReferences: 1,
  referenceMode: "edit",
  sendResolutionAndRatio: false,
};

export function ImageModelProfileEditor({
  baseUrl, models, drafts, onChange,
}: {
  baseUrl: string;
  models: string[];
  drafts: ImageModelProfileDrafts;
  onChange: (drafts: ImageModelProfileDrafts) => void;
}) {
  const [selection, setSelection] = React.useState("");
  const uid = React.useId();
  const modelId = models.includes(selection) ? selection : models[0];
  if (!modelId) return null;

  const preset = getImageModelPreset(baseUrl.trim(), modelId);
  const hasOverride = Object.hasOwn(drafts, modelId);
  const draft = hasOverride ? drafts[modelId] : undefined;
  const update = (changes: Partial<ProfileDraft>) => {
    if (draft) onChange({ ...drafts, [modelId]: { ...draft, ...changes } });
  };
  const restorePreset = () => {
    const remaining = { ...drafts };
    delete remaining[modelId];
    onChange(remaining);
  };

  return (
    <section className="space-y-3 border border-line bg-g0 p-3" aria-label="生图模型参数">
      <h3 className="text-sm font-medium text-fg">生图模型参数</h3>
      <Field label="配置模型" htmlFor={`${uid}-model`}>
        <Select value={modelId} onValueChange={setSelection}>
          <SelectTrigger id={`${uid}-model`}><SelectValue /></SelectTrigger>
          <SelectContent>
            {models.map((model) => <SelectItem key={model} value={model}>{model}</SelectItem>)}
          </SelectContent>
        </Select>
      </Field>
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-auto text-xs text-muted">
          {draft ? "自定义配置" : preset && !hasOverride ? "PopGo 预设" : "通用生图配置"}
        </span>
        {!draft && (
          <Button type="button" size="sm" variant="outline"
            onClick={() => onChange({ ...drafts, [modelId]: toDraft(preset ?? EMPTY_PROFILE) })}>
            自定义参数
          </Button>
        )}
        {hasOverride && (
          <Button type="button" size="sm" variant="ghost" onClick={restorePreset}>
            {preset ? "恢复 PopGo 预设" : "恢复通用配置"}
          </Button>
        )}
        {preset && draft === undefined && (
          <Button type="button" size="sm" variant="ghost"
            onClick={() => onChange({ ...drafts, [modelId]: null })}>
            使用通用配置
          </Button>
        )}
      </div>
      {preset && !hasOverride && (
        <p className="text-xs text-muted">
          默认 {preset.defaultResolution} · {preset.defaultAspectRatio} · {preset.defaultQuality}，供应商最多支持 {preset.maxReferences} 张参考图。
        </p>
      )}
      {draft && (
        <>
          <Field label="尺寸表" htmlFor={`${uid}-sizes`} hint="每行依次填写分辨率、比例和像素尺寸，用空格分隔，例如 2K 3:4 1728x2304。">
            <Textarea id={`${uid}-sizes`} rows={5} className="font-mono"
              value={draft.sizes} onChange={(event) => update({ sizes: event.target.value })} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="默认分辨率" htmlFor={`${uid}-resolution`}>
              <Input id={`${uid}-resolution`} value={draft.defaultResolution}
                onChange={(event) => update({ defaultResolution: event.target.value })} />
            </Field>
            <Field label="默认比例" htmlFor={`${uid}-ratio`}>
              <Input id={`${uid}-ratio`} value={draft.defaultAspectRatio}
                onChange={(event) => update({ defaultAspectRatio: event.target.value })} />
            </Field>
            <Field label="可选质量" htmlFor={`${uid}-qualities`} hint="供应商取值，用逗号分隔。">
              <Input id={`${uid}-qualities`} value={draft.qualities}
                onChange={(event) => update({ qualities: event.target.value })} />
            </Field>
            <Field label="默认质量" htmlFor={`${uid}-quality`} hint="可留空，使用供应商默认值。">
              <Input id={`${uid}-quality`} value={draft.defaultQuality ?? ""}
                onChange={(event) => update({ defaultQuality: event.target.value })} />
            </Field>
            <Field label="参考图上限" htmlFor={`${uid}-limit`} hint="填 0 表示仅支持文生图。">
              <Input id={`${uid}-limit`} type="number" min={0} max={16}
                value={draft.maxReferences} onChange={(event) => update({ maxReferences: event.target.value })} />
            </Field>
            <Field label="参考图提交方式" htmlFor={`${uid}-mode`}>
              <Select value={draft.referenceMode} onValueChange={(value: ImageModelProfile["referenceMode"]) =>
                update({ referenceMode: value })
              }>
                <SelectTrigger id={`${uid}-mode`}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="edit">编辑接口 · 文件表单</SelectItem>
                  <SelectItem value="generation">生成接口 · JSON</SelectItem>
                </SelectContent>
              </Select>
            </Field>
          </div>
          <div className="flex items-center justify-between gap-3 text-xs text-muted">
            <label htmlFor={`${uid}-extra`}>同时发送 resolution 和 aspect_ratio</label>
            <Switch id={`${uid}-extra`} checked={draft.sendResolutionAndRatio}
              onCheckedChange={(checked) => update({ sendResolutionAndRatio: checked })} />
          </div>
        </>
      )}
    </section>
  );
}
