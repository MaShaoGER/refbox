"use client";

import * as React from "react";
import { ImageOff, Loader2, RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";

type LoadingImageProps = {
  src: string;
  alt: string;
  className?: string;
  imageClassName?: string;
  loading?: "eager" | "lazy";
  retry?: boolean;
  compact?: boolean;
  errorClassName?: string;
};

export function LoadingImage(props: LoadingImageProps) {
  return <ImageRequest key={props.src} {...props} />;
}

function ImageRequest({
  src,
  alt,
  className,
  imageClassName,
  loading,
  retry = true,
  compact = false,
  errorClassName,
}: LoadingImageProps) {
  const [state, setState] = React.useState<"loading" | "loaded" | "failed">("loading");
  const [attempt, setAttempt] = React.useState(0);
  const requestUrl = attempt && src.startsWith("/api/media/")
    ? `${src}${src.includes("?") ? "&" : "?"}_imageRetry=${attempt}`
    : src;

  return (
    <div className={cn("relative size-full overflow-hidden", className)} aria-busy={state === "loading"}>
      {state !== "failed" && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={attempt}
          src={requestUrl}
          alt={alt}
          loading={loading}
          decoding="async"
          draggable={false}
          onLoad={() => setState("loaded")}
          onError={() => setState("failed")}
          className={cn(
            "size-full object-contain transition-opacity duration-300 motion-reduce:transition-none",
            state === "loaded" ? "opacity-100" : "opacity-0",
            imageClassName
          )}
        />
      )}
      {state === "loading" && (
        <div role="status" className="pointer-events-none absolute inset-0 grid place-items-center overflow-hidden bg-white/[0.04]">
          <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/8 to-transparent bg-[length:200%_100%] motion-safe:animate-shimmer" />
          {!compact && <Loader2 className="size-5 text-muted motion-safe:animate-spin" />}
          <span className="sr-only">正在加载图片</span>
        </div>
      )}
      {state === "failed" && (
        <div className={cn("absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/20 p-2 text-center text-xs text-muted", errorClassName)}>
          <ImageOff aria-hidden="true" className="size-4 shrink-0" />
          {compact ? <span className="sr-only">图片加载失败</span> : <span>图片加载失败</span>}
          {retry && (
            <button
              type="button"
              aria-label={`重试加载${alt || "图片"}`}
              className="pointer-events-auto inline-flex items-center gap-1 rounded-md bg-white/10 px-2 py-1 text-ivory hover:bg-white/20"
              onClick={() => {
                setAttempt((current) => current + 1);
                setState("loading");
              }}
            >
              <RotateCcw className="size-3" /> 重试
            </button>
          )}
        </div>
      )}
    </div>
  );
}
