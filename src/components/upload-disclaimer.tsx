"use client";

import { ShieldAlert } from "lucide-react";
import { cn } from "@/lib/utils";

export function UploadDisclaimer({
  compact = false,
  className,
}: {
  compact?: boolean;
  className?: string;
}) {
  return (
    <div
      role="note"
      className={cn(
        "flex items-start gap-2 border border-line bg-g0/80 px-3 py-2 text-[11px] leading-relaxed text-muted",
        className
      )}
    >
      <ShieldAlert className="mt-0.5 size-3.5 shrink-0 text-accent" aria-hidden />
      <span>
        {compact
          ? "免责提示：请确保素材来源合法，建议勿擅自上传他人人像，相关版权与肖像权责任由上传者自负。"
          : "免责声明：请确保您对上传或收录的图片拥有合法使用权；建议勿擅自上传他人人像或受版权保护的素材，因内容侵权或肖像权引发的责任由上传者自行承担。"}
      </span>
    </div>
  );
}
