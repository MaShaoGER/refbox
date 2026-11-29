import * as React from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";

export function BrandMark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "relative inline-flex size-8 items-center justify-center overflow-hidden rounded-[10px] border border-white/[0.1] bg-gradient-to-br from-ivory to-[#d9cdb6] text-canvas shadow-[0_6px_20px_-8px_rgba(229,169,82,0.6)] transition-transform duration-300 ease-out group-hover:-rotate-3 group-hover:scale-105 group-active:scale-95",
        className
      )}
      aria-hidden
    >
      <svg viewBox="0 0 24 24" className="size-[18px]" fill="none">
        <rect x="3.5" y="3.5" width="7" height="10" rx="1.6" stroke="currentColor" strokeWidth="1.8" />
        <rect x="13.5" y="3.5" width="7" height="6" rx="1.6" stroke="currentColor" strokeWidth="1.8" />
        <rect x="13.5" y="12.5" width="7" height="8" rx="1.6" fill="#E5A952" stroke="currentColor" strokeWidth="1.8" />
        <rect x="3.5" y="16.5" width="7" height="4" rx="1.4" stroke="currentColor" strokeWidth="1.8" />
      </svg>
    </span>
  );
}

export function Brand({ name, className }: { name: string; className?: string }) {
  return (
    <Link href="/" className={cn("group flex items-center gap-2.5", className)}>
      <BrandMark />
      <span className="max-w-[10rem] truncate text-[15px] font-semibold tracking-tight text-ivory transition-colors group-hover:text-white">
        {name}
      </span>
    </Link>
  );
}
