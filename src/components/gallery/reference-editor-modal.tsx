"use client";

import * as React from "react";
import { ImagePlus, Loader2, Sparkles, Upload, X } from "lucide-react";
import { toast } from "sonner";
import type {
  MediaUploadResponse,
  PromptCategory,
  PromptItemDTO,
  TagDTO,
  Visibility,
} from "@/types/api";
import { PROMPT_CATEGORIES, VISIBILITIES } from "@/types/api";
import { cn } from "@/lib/utils";
import { api, errorMessage } from "@/hooks/api";
import { useAuth } from "@/components/auth-provider";
import { CATEGORY_META, VISIBILITY_META } from "@/components/labels";
import { Button } from "@/components/ui/button";
import { Input, Field } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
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

const ASPECT_PRESETS = ["1:1", "3:4", "4:5", "2:3", "9:16", "4:3", "16:9"];

export function ReferenceEditorModal({
  open,
  onOpenChange,
  editing,
  suggestedTags,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing: PromptItemDTO | null;
  suggestedTags: TagDTO[];
  onSaved: (item: PromptItemDTO, mode: "create" | "edit") => void;
}) {
  const { site, isAdmin } = useAuth();
  const isEdit = Boolean(editing);

  const [title, setTitle] = React.useState("");
  const [category, setCategory] = React.useState<PromptCategory>("POSE");
  const [visibility, setVisibility] = React.useState<Visibility>("PUBLIC");
  const [promptZh, setPromptZh] = React.useState("");
  const [promptEn, setPromptEn] = React.useState("");
  const [negativePrompt, setNegativePrompt] = React.useState("");
  const [modelHint, setModelHint] = React.useState("");
  const [aspectRatio, setAspectRatio] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [isFeatured, setIsFeatured] = React.useState(false);

  const [tags, setTags] = React.useState<string[]>([]);
  const [tagInput, setTagInput] = React.useState("");

  const [coverMediaId, setCoverMediaId] = React.useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = React.useState<string | null>(null);
  const [uploading, setUploading] = React.useState(false);
  const [dragging, setDragging] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const fileRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (!open) return;
    if (editing) {
      setTitle(editing.title);
      setCategory(editing.category);
      setVisibility(editing.visibility);
      setPromptZh(editing.promptZh);
      setPromptEn(editing.promptEn);
      setNegativePrompt(editing.negativePrompt);
      setModelHint(editing.modelHint ?? "");
      setAspectRatio(editing.aspectRatio ?? "");
      setNotes(editing.notes);
      setIsFeatured(editing.isFeatured);
      setTags(editing.tags.map((t) => t.name));
      setCoverMediaId(editing.coverMediaId);
      setPreviewUrl(
        editing.coverMedia?.thumbUrl ||
          (editing.coverMediaId ? `/api/media/${editing.coverMediaId}?variant=thumb` : null)
      );
    } else {
      setTitle("");
      setCategory("POSE");
      setVisibility(site?.defaultVisibility ?? "PUBLIC");
      setPromptZh("");
      setPromptEn("");
      setNegativePrompt("");
      setModelHint("");
      setAspectRatio("3:4");
      setNotes("");
      setIsFeatured(false);
      setTags([]);
      setCoverMediaId(null);
      setPreviewUrl(null);
    }
    setTagInput("");
  }, [open, editing, site?.defaultVisibility]);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("请选择 PNG / JPEG / WebP / GIF 图片文件");
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      toast.error("图片不能超过 15 MB");
      return;
    }
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("visibility", visibility);
      const res = await api<MediaUploadResponse>("/api/media/upload", {
        method: "POST",
        body: fd,
      });
      setCoverMediaId(res.asset.id);
      setPreviewUrl(res.asset.thumbUrl);
      if (res.asset.width && res.asset.height && !aspectRatio) {
        const g = (a: number, b: number): number => (b === 0 ? a : g(b, a % b));
        const d = g(res.asset.width, res.asset.height);
        const w = Math.round(res.asset.width / d);
        const h = Math.round(res.asset.height / d);
        if (w <= 21 && h <= 21) setAspectRatio(`${w}:${h}`);
      }
      toast.success("参考图上传成功");
    } catch (err) {
      toast.error(errorMessage(err, "图片上传失败"));
    } finally {
      setUploading(false);
    }
  };

  const addTag = (raw: string) => {
    const clean = raw.trim().replace(/^#/, "");
    if (!clean) return;
    if (tags.length >= 20) {
      toast.message("最多添加 20 个标签");
      return;
    }
    if (!tags.some((t) => t.toLowerCase() === clean.toLowerCase())) {
      setTags((prev) => [...prev, clean]);
    }
    setTagInput("");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      toast.error("请填写参考标题");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        title: title.trim(),
        category,
        visibility,
        promptZh: promptZh.trim(),
        promptEn: promptEn.trim(),
        negativePrompt: negativePrompt.trim(),
        notes: notes.trim(),
        modelHint: modelHint.trim() || null,
        aspectRatio: aspectRatio.trim() || null,
        coverMediaId,
        tags,
        ...(isAdmin ? { isFeatured } : {}),
      };
      const res = isEdit && editing
        ? await api<{ item: PromptItemDTO }>(`/api/prompts/${editing.id}`, {
            method: "PATCH",
            json: payload,
          })
        : await api<{ item: PromptItemDTO }>("/api/prompts", {
            method: "POST",
            json: payload,
          });
      toast.success(isEdit ? "已保存修改" : "参考已发布");
      onSaved(res.item, isEdit ? "edit" : "create");
      onOpenChange(false);
    } catch (err) {
      toast.error(errorMessage(err, isEdit ? "保存失败" : "创建失败"));
    } finally {
      setSaving(false);
    }
  };

  const availableSuggestions = suggestedTags
    .filter((t) => !tags.some((cur) => cur.toLowerCase() === t.name.toLowerCase()))
    .slice(0, 8);

  return (
    <Dialog open={open} onOpenChange={(o) => !saving && onOpenChange(o)}>
      <DialogContent size="xl">
        <DialogHeader>
          <DialogTitle>{isEdit ? "编辑参考卡片" : "新建视觉参考"}</DialogTitle>
          <DialogDescription>
            上传参考图并整理中英双语提示词，方便随时检索、复制或组合生图。
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <DialogBody className="grid grid-cols-1 gap-6 md:grid-cols-[240px_1fr]">
            {/* Image Dropzone */}
            <div className="flex flex-col gap-3">
              <span className="text-[13px] font-medium text-ivory/85">参考图片</span>
              <div
                role="button"
                tabIndex={0}
                onClick={() => fileRef.current?.click()}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    fileRef.current?.click();
                  }
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  void handleFile(e.dataTransfer.files?.[0]);
                }}
                className={cn(
                  "group relative flex aspect-[3/4] w-full flex-col items-center justify-center overflow-hidden rounded-2xl border border-dashed text-center transition-colors",
                  dragging
                    ? "border-amber bg-amber/10"
                    : "border-white/[0.14] bg-white/[0.02] hover:border-white/[0.25] hover:bg-white/[0.04]"
                )}
              >
                {previewUrl ? (
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={previewUrl} alt="预览" className="size-full object-cover" />
                    <div className="absolute inset-0 flex items-center justify-center bg-black/55 opacity-0 transition-opacity group-hover:opacity-100">
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-ivory px-3 py-1.5 text-xs font-medium text-canvas">
                        <Upload className="size-3.5" />
                        更换图片
                      </span>
                    </div>
                  </>
                ) : (
                  <div className="flex flex-col items-center gap-2 px-4">
                    <div className="flex size-11 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.04] text-amber">
                      {uploading ? (
                        <Loader2 className="size-5 animate-spin" />
                      ) : (
                        <ImagePlus className="size-5" />
                      )}
                    </div>
                    <p className="text-xs font-medium text-ivory/85">
                      {uploading ? "正在上传并生成缩略图…" : "拖拽或点击上传参考图"}
                    </p>
                    <p className="text-[11px] text-muted">PNG / JPEG / WebP / GIF · 最大 15MB</p>
                  </div>
                )}
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="hidden"
                  onChange={(e) => {
                    void handleFile(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
              </div>

              {previewUrl && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 text-xs text-muted"
                  onClick={() => {
                    setCoverMediaId(null);
                    setPreviewUrl(null);
                  }}
                >
                  <X className="size-3.5" />
                  移除封面图
                </Button>
              )}

              {isAdmin && (
                <div className="flex items-center justify-between rounded-xl border border-white/[0.08] bg-white/[0.02] px-3.5 py-3">
                  <div className="flex items-center gap-2">
                    <Sparkles className="size-4 text-amber" />
                    <span className="text-xs font-medium text-ivory">设为精选</span>
                  </div>
                  <Switch checked={isFeatured} onCheckedChange={setIsFeatured} />
                </div>
              )}
            </div>

            {/* Form fields */}
            <div className="flex flex-col gap-4">
              <Field label="标题" required htmlFor="ref-title">
                <Input
                  id="ref-title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="例如：侧身回眸 · 暖调胶片棚拍"
                  maxLength={120}
                  required
                />
              </Field>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="分类">
                  <Select value={category} onValueChange={(v) => setCategory(v as PromptCategory)}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PROMPT_CATEGORIES.map((c) => (
                        <SelectItem key={c} value={c}>
                          {CATEGORY_META[c].zh} ({CATEGORY_META[c].en})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>

                <Field label="可见性">
                  <Select value={visibility} onValueChange={(v) => setVisibility(v as Visibility)}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {VISIBILITIES.map((v) => (
                        <SelectItem key={v} value={v}>
                          {VISIBILITY_META[v].label} · {VISIBILITY_META[v].desc}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              </div>

              <Field label="中文提示词" htmlFor="ref-zh">
                <Textarea
                  id="ref-zh"
                  rows={3}
                  value={promptZh}
                  onChange={(e) => setPromptZh(e.target.value)}
                  placeholder="描述姿势、光影、服装材质、镜头感等中文提示词…"
                  className="font-mono text-[13px]"
                />
              </Field>

              <Field label="English Prompt" htmlFor="ref-en">
                <Textarea
                  id="ref-en"
                  rows={3}
                  value={promptEn}
                  onChange={(e) => setPromptEn(e.target.value)}
                  placeholder="Editorial portrait, over-the-shoulder pose, warm studio rim lighting..."
                  className="font-mono text-[13px]"
                />
              </Field>

              <Field label="负面提示词 Negative Prompt" htmlFor="ref-neg">
                <Textarea
                  id="ref-neg"
                  rows={2}
                  value={negativePrompt}
                  onChange={(e) => setNegativePrompt(e.target.value)}
                  placeholder="lowres, bad anatomy, extra fingers, watermark..."
                  className="min-h-14 font-mono text-[12.5px]"
                />
              </Field>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="推荐模型" htmlFor="ref-model">
                  <Input
                    id="ref-model"
                    value={modelHint}
                    onChange={(e) => setModelHint(e.target.value)}
                    placeholder="如 Flux.1 / Gemini 2.5 / GPT-Image"
                  />
                </Field>
                <Field label="画面比例" htmlFor="ref-ratio">
                  <div className="flex flex-col gap-1.5">
                    <Input
                      id="ref-ratio"
                      value={aspectRatio}
                      onChange={(e) => setAspectRatio(e.target.value)}
                      placeholder="如 3:4"
                    />
                    <div className="flex flex-wrap gap-1">
                      {ASPECT_PRESETS.map((r) => (
                        <button
                          key={r}
                          type="button"
                          onClick={() => setAspectRatio(r)}
                          className={cn(
                            "rounded px-1.5 py-0.5 font-mono text-[10.5px] transition-colors",
                            aspectRatio === r
                              ? "bg-amber/20 text-amber"
                              : "bg-white/[0.04] text-muted hover:text-ivory"
                          )}
                        >
                          {r}
                        </button>
                      ))}
                    </div>
                  </div>
                </Field>
              </div>

              {/* Tags */}
              <Field label="标签" hint="输入后按 Enter 或逗号添加">
                <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-2 focus-within:border-amber/50 focus-within:ring-2 focus-within:ring-amber/15">
                  {tags.map((t) => (
                    <span
                      key={t}
                      className="inline-flex items-center gap-1 rounded-full border border-white/[0.1] bg-white/[0.06] px-2.5 py-0.5 text-xs text-ivory"
                    >
                      #{t}
                      <button
                        type="button"
                        onClick={() => setTags((prev) => prev.filter((x) => x !== t))}
                        className="text-muted hover:text-ivory"
                        aria-label={`移除标签 ${t}`}
                      >
                        <X className="size-3" />
                      </button>
                    </span>
                  ))}
                  <input
                    value={tagInput}
                    onChange={(e) => setTagInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === ",") {
                        e.preventDefault();
                        addTag(tagInput);
                      } else if (e.key === "Backspace" && !tagInput && tags.length > 0) {
                        setTags((prev) => prev.slice(0, -1));
                      }
                    }}
                    placeholder={tags.length === 0 ? "添加标签，如 棚拍、复古、逆光" : "继续添加…"}
                    className="min-w-24 flex-1 bg-transparent text-sm text-ivory placeholder:text-subtle outline-none"
                  />
                </div>
                {availableSuggestions.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1 pt-1">
                    <span className="text-[11px] text-subtle">常用：</span>
                    {availableSuggestions.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => addTag(t.name)}
                        className="rounded-full border border-white/[0.06] bg-white/[0.02] px-2 py-0.5 text-[11px] text-muted transition-colors hover:border-white/[0.14] hover:text-ivory"
                      >
                        + {t.name}
                      </button>
                    ))}
                  </div>
                )}
              </Field>

              <Field label="创作笔记" htmlFor="ref-notes">
                <Textarea
                  id="ref-notes"
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="补充布光建议、机位参数或穿搭搭配思路…"
                  className="min-h-14"
                />
              </Field>
            </div>
          </DialogBody>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={saving}>
              取消
            </Button>
            <Button type="submit" variant="primary" loading={saving} disabled={uploading}>
              {isEdit ? "保存修改" : "发布参考"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
