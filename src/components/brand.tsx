import * as React from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import packageInfo from "../../package.json";

const versionLabel = `v${packageInfo.version.replace(/\.0$/, "")}`;

export function BrandMark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-block size-3 shrink-0 bg-accent",
        className
      )}
      aria-hidden
    />
  );
}

export function Brand({ name, className }: { name: string; className?: string }) {
  return (
    <Link href="/" className={cn("group flex items-center gap-2.5", className)}>
      <BrandMark />
      <span className="refbox-display max-w-[10rem] truncate text-xl tracking-[0.005em] uppercase text-fg">
        {name}
      </span>
      <span className="swiss-mono ml-0.5 text-muted">{versionLabel}</span>
    </Link>
  );
}
