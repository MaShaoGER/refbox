"use client";

import * as React from "react";
import { LoadingImage } from "@/components/ui/loading-image";
import { ImagePlus, Library, Loader2, Upload, X } from "lucide-react";
import { toast } from "sonner";
import type { MediaAssetDTO, MediaUploadResponse } from "@/types/api";
import { api, errorMessage } from "@/hooks/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { UploadDisclaimer } from "@/components/upload-disclaimer";

export interface WorkbenchSlotValue {
  media: MediaAssetDTO;
  label: string;
  promptId?: string;
  promptText?: string;
}

export function WorkbenchSlotCard({
  title,
  subtitle,
  accentClass = "text-accent",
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
        "flex flex-col overflow-hidden rounded-none border bg-g1 transition-[border-color,background-color] duration-150 ease-[var(--ease-press)]",
        dragging
          ? "border-accent bg-g2"
          : value
            ? "border-accent"
            : "border-line"
      )}
    >
      <div className="flex items-center justify-between gap-2 border-b border-line bg-g0 px-3 py-2">
        <div className="min-w-0">
          <div className={cn("font-interface text-xs uppercase tracking-[0.045em] font-bold", accentClass)}>{title}</div>
          <div className="truncate text-[11px] text-muted">{subtitle}</div>
        </div>
        {value && (
          <button
            type="button"
            onClick={onClear}
            title={`清空${title}`}
            className="inline-flex size-6 shrink-0 items-center justify-center rounded-none text-muted transition-colors hover:bg-g2 hover:text-fg"
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>

      <UploadDisclaimer
        compact
        className="border-x-0 border-t-0 px-2.5 py-1.5 text-[10px]"
      />

      <div
        className={cn(
          "relative flex w-full items-center justify-center overflow-hidden bg-g0",
          compact ? "aspect-[4/3]" : "aspect-[3/4]",
          !value && "swiss-empty-hatch"
        )}
      >
        {value ? (
          <div key={value.media.id} className="animate-fade-in absolute inset-0">
            <LoadingImage
              src={value.media.thumbUrl}
              alt={value.label}
              imageClassName="object-cover"
              className="absolute inset-0"
              compact
            />
            <div className="absolute inset-x-0 bottom-0 border-t border-line bg-g0 px-2.5 py-1.5">
              <div className="truncate text-[11px] font-medium text-fg">
                {value.label}
              </div>
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-1.5 px-3 py-4 text-center">
            <div className="flex size-9 items-center justify-center border border-line bg-g1 text-muted">
              {uploading ? (
                <Loader2 className="size-4 animate-spin text-accent" />
              ) : (
                <ImagePlus className="size-4" />
              )}
            </div>
            <span className="font-mono text-[11px] text-muted">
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

      <div className="grid grid-cols-2 gap-0 border-t border-line">
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="h-8 border-0 border-r border-line text-xs"
          onClick={onOpenPicker}
        >
          <Library className="size-3.5" />
          参考库
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-8 text-xs"
          loading={uploading}
          onClick={() => fileRef.current?.click()}
        >
          {!uploading && <Upload className="size-3.5" />}
          上传
        </Button>
      </div>
    </div>
  );
}
