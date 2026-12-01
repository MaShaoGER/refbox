"use client";

import * as React from "react";
import { ImageOff, RotateCcw } from "lucide-react";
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
    <div className={cn("relative size-full overflow-hidden rounded-none", className)} aria-busy={state === "loading"}>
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
            "size-full object-contain transition-opacity duration-200 ease-[var(--ease-out-expo)]",
            state === "loaded" ? "opacity-100" : "opacity-0",
            imageClassName
          )}
        />
      )}
      {state === "loading" && (
        <div role="status" className="pointer-events-none absolute inset-0 overflow-hidden bg-g1 swiss-hatch">
          <div className="absolute inset-0 bg-[linear-gradient(105deg,transparent_20%,rgba(255,255,255,0.06)_45%,rgba(255,255,255,0.12)_50%,rgba(255,255,255,0.06)_55%,transparent_80%)] animate-shimmer-sweep" />
          <div className="absolute inset-x-0 top-0 h-[2px] bg-accent/55 animate-shimmer-sweep" />
          <span className="sr-only">正在加载图片</span>
        </div>
      )}
      {state === "failed" && (
        <div className={cn("absolute inset-0 flex flex-col items-center justify-center gap-2 bg-g0 p-2 text-center text-xs text-muted", errorClassName)}>
          <ImageOff aria-hidden="true" className="size-4 shrink-0" />
          {compact ? <span className="sr-only">图片加载失败</span> : <span>图片加载失败</span>}
          {retry && (
            <button
              type="button"
              aria-label={`重试加载${alt || "图片"}`}
              className="pointer-events-auto inline-flex items-center gap-1 rounded-none border border-line bg-g2 px-2 py-1 font-mono text-[11px] uppercase text-fg hover:bg-g3"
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
