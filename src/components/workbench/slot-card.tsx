"use client";

import * as React from "react";
import { LoadingImage } from "@/components/ui/loading-image";
import { ImagePlus, Library, Loader2, Upload, X } from "lucide-react";
import { toast } from "sonner";
import type { MediaAssetDTO, MediaUploadResponse } from "@/types/api";
import { api, errorMessage } from "@/hooks/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

export interface WorkbenchSlotValue {
  media: MediaAssetDTO;
  label: string;
  promptId?: string;
  promptText?: string;
}

export function WorkbenchSlotCard({
  title,
  subtitle,
  accentClass = "text-amber",
  value,
  onClear,
  onOpenPicker,
  onUploaded,
  compact = false,
}: {
  title: string;
  subtitle: string;
  accentClass?: string;
  value: WorkbenchSlotValue | null;
  onClear: () => void;
  onOpenPicker: () => void;
  onUploaded: (asset: MediaAssetDTO, fileName: string) => void;
  compact?: boolean;
}) {
  const fileRef = React.useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = React.useState(false);
  const [dragging, setDragging] = React.useState(false);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("请选择 PNG / JPEG / WebP / GIF 图片文件");
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      toast.error("图片大小不能超过 15 MB");
      return;
    }
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("visibility", "PRIVATE");
      const res = await api<MediaUploadResponse>("/api/media/upload", {
        method: "POST",
        body: fd,
      });
      onUploaded(res.asset, file.name);
      toast.success(`已上传至「${title}」`);
    } catch (err) {
      toast.error(errorMessage(err, "上传参考图失败"));
    } finally {
      setUploading(false);
    }
  };

  return (
    <div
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
        "flex flex-col overflow-hidden rounded-2xl border bg-surface/80 transition-colors",
        dragging
          ? "border-amber bg-amber/[0.06]"
          : value
            ? "border-amber/35"
            : "border-white/[0.08]"
      )}
    >
      <div className="flex items-center justify-between gap-2 border-b border-white/[0.06] px-3 py-2">
        <div className="min-w-0">
          <div className={cn("text-xs font-semibold", accentClass)}>{title}</div>
          <div className="truncate text-[10.5px] text-muted">{subtitle}</div>
        </div>
        {value && (
          <button
            type="button"
            onClick={onClear}
            title={`清空${title}`}
            className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted transition-colors hover:bg-white/[0.08] hover:text-ivory"
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>

      <div
        className={cn(
          "relative flex w-full items-center justify-center overflow-hidden bg-black/30",
          compact ? "aspect-[4/3]" : "aspect-[3/4]"
        )}
      >
        {value ? (
          <>
            <LoadingImage
              src={value.media.thumbUrl}
              alt={value.label}
              imageClassName="object-cover"
              className="absolute inset-0"
              compact
            />
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent px-2.5 pb-2 pt-6">
              <div className="truncate text-[11px] font-medium text-ivory">
                {value.label}
              </div>
            </div>
          </>
        ) : (
          <div className="flex flex-col items-center gap-1.5 px-3 py-4 text-center">
            <div className="flex size-9 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.03] text-muted">
              {uploading ? (
                <Loader2 className="size-4 animate-spin text-amber" />
              ) : (
                <ImagePlus className="size-4" />
              )}
            </div>
            <span className="text-[11px] text-muted">
              {uploading ? "正在上传…" : "拖拽图片到此处"}
            </span>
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

      <div className="grid grid-cols-2 gap-1.5 border-t border-white/[0.06] p-2">
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="h-7 px-2 text-[11px]"
          onClick={onOpenPicker}
        >
          <Library className="size-3" />
          参考库
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-7 px-2 text-[11px]"
          disabled={uploading}
          onClick={() => fileRef.current?.click()}
        >
          <Upload className="size-3" />
          上传
        </Button>
      </div>
    </div>
  );
}
