"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft, Check, Library, Save, Sparkles, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { FullScreenLoader, useAuth } from "@/components/auth-provider";
import { useCategoryCatalog } from "@/components/category-catalog";
import { emitPromptSaved } from "@/components/gallery/events";
import { LoginRequiredGate, PageHeader } from "@/components/studio";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input, fieldBase } from "@/components/ui/input";
import { LoadingImage } from "@/components/ui/loading-image";
import { Textarea } from "@/components/ui/textarea";
import { VISIBILITY_META } from "@/components/labels";
import { api, errorMessage } from "@/hooks/api";
import { cn } from "@/lib/utils";
import {
  VISIBILITIES,
  type AiAssistResponse,
  type GenerateImageResponse,
  type GenerationJobDTO,
  type MediaAssetDTO,
  type PromptItemDTO,
  type Visibility,
} from "@/types/api";
import { ReferencePickerModal } from "./reference-picker-modal";

const initialDraft = {
  title: "",
  category: "FULL",
  promptZh: "",
  promptEn: "",
  negativePrompt: "",
  tags: "",
};

type Draft = typeof initialDraft;
type SelectedReference = { asset: MediaAssetDTO; promptId: string | null };

export function MaterialStudio() {
  const { user, loading } = useAuth();
  if (loading) return <FullScreenLoader label="加载素材生成面板…" />;
  if (!user) return <LoginRequiredGate title="请登录后生成素材" next="/workbench/materials" />;
  return <MaterialForm key={user.id} />;
}

function MaterialForm() {
  const { categories, meta } = useCategoryCatalog();
  const [idea, setIdea] = React.useState("");
  const [reference, setReference] = React.useState<SelectedReference | null>(null);
  const [draft, setDraft] = React.useState<Draft>(initialDraft);
  const [visibility, setVisibility] = React.useState<Visibility>("PRIVATE");
  const [ratio, setRatio] = React.useState("");
  const [job, setJob] = React.useState<GenerationJobDTO | null>(null);
  const [saved, setSaved] = React.useState<PromptItemDTO | null>(null);
  const [pickerOpen, setPickerOpen] = React.useState(false);
  const [busy, setBusy] = React.useState<"upload" | "prepare" | "generate" | "save" | null>(null);
  const [error, setError] = React.useState("");
  const fileInput = React.useRef<HTMLInputElement>(null);
  const seedPrompt = draft.promptEn.trim() || draft.promptZh.trim();

  const updateDraft = (key: keyof Draft, value: string) => {
    setDraft((current) => ({ ...current, [key]: value }));
    if (key === "promptZh" || key === "promptEn" || key === "negativePrompt") {
      setJob(null);
      setSaved(null);
    }
  };
  const changeReference = (next: SelectedReference | null) => {
    setReference(next);
    setJob(null);
    setSaved(null);
  };

  const run = async (task: NonNullable<typeof busy>, action: () => Promise<void>) => {
    setBusy(task);
    setError("");
    try {
      await action();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const upload = (file: File) => void run("upload", async () => {
    const body = new FormData();
    body.set("file", file);
    body.set("visibility", "PRIVATE");
    const { asset } = await api<{ asset: MediaAssetDTO }>("/api/media/upload", { method: "POST", body });
    changeReference({ asset, promptId: null });
  });

  const prepare = () => void run("prepare", async () => {
    const result = await api<AiAssistResponse>("/api/ai/assist", {
      method: "POST",
      json: { action: "prepare", prompt: idea, mediaId: reference?.asset.id },
    });
    if (!result.promptZh || !result.promptEn) {
      throw new Error("AI 没有返回完整的中英提示词，请重试或手动补全");
    }
    setDraft({
      title: result.title || idea.trim().slice(0, 80) || "参考图生成素材",
      category: result.category ?? "FULL",
      promptZh: result.promptZh.slice(0, 10000),
      promptEn: result.promptEn.slice(0, 10000),
      negativePrompt: (result.negativePrompt ?? "").slice(0, 5000),
      tags: (result.tags ?? []).join("、"),
    });
    setJob(null);
    setSaved(null);
  });

  const generate = () => void run("generate", async () => {
    setJob(null);
    setSaved(null);
    const { job } = await api<GenerateImageResponse>("/api/ai/generate", {
      method: "POST",
      json: {
        prompt: seedPrompt,
        negativePrompt: draft.negativePrompt.trim(),
        aspectRatio: ratio || null,
        mode: reference ? "COMPOSE" : "TEXT2IMG",
        references: reference ? [{
          mediaId: reference.asset.id,
          promptId: reference.promptId,
          roleKey: "custom",
          roleLabel: "视觉参考",
        }] : [],
      },
    });
    setJob(job);
  });

  const save = () => void run("save", async () => {
    if (!job?.outputMedia || saved) return;
    const tags = [...new Set(draft.tags.split(/[,，、\n]/).map((tag) => tag.trim().replace(/^#+/, "")).filter(Boolean))];
    if (tags.length > 20) throw new Error("一条素材最多添加 20 个标签");
    const response = await api<{ item: PromptItemDTO }>("/api/prompts", {
      method: "POST",
      json: {
        title: draft.title.trim(), category: draft.category, visibility,
        promptZh: draft.promptZh, promptEn: draft.promptEn, negativePrompt: draft.negativePrompt,
        modelHint: job.modelId, aspectRatio: job.aspectRatio, coverMediaId: job.outputMedia.id,
        sourceType: "GENERATED", generationJobId: job.id, deduplicateGeneration: true, tags,
      },
    });
    setSaved(response.item);
    emitPromptSaved({ item: response.item, mode: "create" });
    toast.success("素材已入库");
  });

  const selectClass = cn(fieldBase, "h-10 px-3");
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6 sm:px-6 lg:py-8">
      <PageHeader title="素材生成与入库" description="用描述和参考图整理双语提示词，生成预览并保存到参考库。"
        actions={<Button asChild variant="secondary" size="sm"><Link href="/workbench"><ArrowLeft /> 生图工作台</Link></Button>} />

      {error && <p role="alert" className="rounded-lg border border-red-400/20 bg-red-400/5 px-4 py-3 text-sm text-red-200">{error}</p>}

      <div className="grid min-w-0 gap-4 lg:grid-cols-[1.15fr_0.85fr]">
        <div className="space-y-4">
          <Card className="space-y-4 p-4 sm:p-5">
            <Field label="画面描述" htmlFor="material-idea">
              <Textarea id="material-idea" rows={3} maxLength={10000} disabled={Boolean(busy)}
                placeholder="描述你想制作的画面，或从参考图开始"
                value={idea} onChange={(e) => setIdea(e.target.value)} />
            </Field>
            <div className="flex flex-wrap items-center gap-2">
              <input ref={fileInput} hidden type="file" accept="image/*" onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) upload(file);
              }} />
              <Button size="sm" onClick={() => fileInput.current?.click()} loading={busy === "upload"} disabled={Boolean(busy)}><Upload /> 上传参考图</Button>
              <Button size="sm" onClick={() => setPickerOpen(true)} disabled={Boolean(busy)}><Library /> 从参考库选取</Button>
              {reference && <Button size="icon-sm" variant="ghost" aria-label="移除参考图" disabled={Boolean(busy)} onClick={() => changeReference(null)}><X /></Button>}
            </div>
            {reference && (
              <LoadingImage src={reference.asset.thumbUrl} alt="素材参考图"
                className="h-36 w-full rounded-lg bg-black/20" />
            )}
            <Button variant="primary" onClick={prepare} loading={busy === "prepare"}
              disabled={Boolean(busy) || (!idea.trim() && !reference)}>
              <Sparkles /> AI 整理提示词
            </Button>
          </Card>

          <Card className="space-y-3 p-4 sm:p-5">
            <h2 className="text-sm font-semibold">生成参数</h2>
            <Field label="中文提示词" htmlFor="material-zh">
              <Textarea id="material-zh" rows={3} maxLength={10000} disabled={Boolean(busy)}
                value={draft.promptZh} onChange={(e) => updateDraft("promptZh", e.target.value)} />
            </Field>
            <Field label="英文提示词" htmlFor="material-en">
              <Textarea id="material-en" rows={3} maxLength={10000} disabled={Boolean(busy)}
                value={draft.promptEn} onChange={(e) => updateDraft("promptEn", e.target.value)} />
            </Field>
            <Field label="负向提示词" htmlFor="material-negative">
              <Textarea id="material-negative" rows={2} maxLength={5000} disabled={Boolean(busy)}
                value={draft.negativePrompt} onChange={(e) => updateDraft("negativePrompt", e.target.value)} />
            </Field>
            <div className="flex flex-wrap items-end gap-3">
              <Field label="画面比例" htmlFor="material-ratio">
                <select id="material-ratio" className={selectClass} disabled={Boolean(busy)} value={ratio}
                  onChange={(e) => { setRatio(e.target.value); setJob(null); setSaved(null); }}>
                  <option value="">模型默认</option>
                  {["1:1", "3:4", "4:3", "16:9", "9:16"].map((value) => <option key={value}>{value}</option>)}
                </select>
              </Field>
              <Button variant="primary" onClick={generate} loading={busy === "generate"} disabled={Boolean(busy) || !seedPrompt}>
                <Sparkles /> 生成预览
              </Button>
            </div>
          </Card>
        </div>

        <Card className="flex min-w-0 flex-col gap-4 self-start p-4 sm:p-5">
          <h2 className="text-sm font-semibold">预览与入库</h2>
          <div className="grid h-[min(48dvh,460px)] min-h-44 place-items-center rounded-xl bg-black/30">
            {job?.outputMedia ? <LoadingImage src={job.outputMedia.url} alt="生成的素材预览" className="rounded-xl" /> : (
              <p role="status" className="text-sm text-muted">{busy === "generate" ? "AI 正在生图…" : "生成后在这里查看预览"}</p>
            )}
          </div>
          <Field label="素材名称" htmlFor="material-title">
            <Input id="material-title" maxLength={120} disabled={Boolean(busy) || Boolean(saved)}
              value={draft.title} onChange={(e) => updateDraft("title", e.target.value)} />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="分类" htmlFor="material-category">
              <select id="material-category" className={selectClass} value={draft.category} disabled={Boolean(busy) || Boolean(saved)}
                onChange={(e) => updateDraft("category", e.target.value)}>
                {!categories.some(({ key }) => key === draft.category) && <option value={draft.category}>{meta(draft.category).zh}</option>}
                {categories.map(({ key, label }) => <option key={key} value={key}>{label}</option>)}
              </select>
            </Field>
            <Field label="可见性" htmlFor="material-visibility">
              <select id="material-visibility" className={selectClass} value={visibility} disabled={Boolean(busy) || Boolean(saved)}
                onChange={(e) => setVisibility(e.target.value as Visibility)}>
                {VISIBILITIES.map((value) => <option key={value} value={value}>{VISIBILITY_META[value].label}</option>)}
              </select>
            </Field>
          </div>
          <Field label="标签" htmlFor="material-tags" hint="用逗号、顿号或换行分隔。">
            <Textarea id="material-tags" rows={2} disabled={Boolean(busy) || Boolean(saved)}
              value={draft.tags} onChange={(e) => updateDraft("tags", e.target.value)} />
          </Field>
          <Button variant="primary" onClick={save} loading={busy === "save"}
            disabled={Boolean(busy) || Boolean(saved) || !job?.outputMedia || !draft.title.trim()}>
            {saved ? <><Check /> 已保存入库</> : <><Save /> 保存入库</>}
          </Button>
          {saved && <Button asChild variant="ghost"><Link href="/?mine=1">查看我的参考</Link></Button>}
        </Card>
      </div>

      <ReferencePickerModal open={pickerOpen} onOpenChange={setPickerOpen} defaultCategory="ALL"
        slotLabel="素材参考图" onSelect={(item) => {
          if (!item.coverMedia) {
            toast.error("这条参考没有封面图，请选择有图片的素材");
            return;
          }
          changeReference({ asset: item.coverMedia, promptId: item.id });
          setPickerOpen(false);
        }} />
    </div>
  );
}
