"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { motion } from "motion/react";
import { getSectionMeta } from "@/components/section-theme";
import { EASE_EXIT, EASE_INDUSTRIAL } from "@/lib/motion";
import { cn } from "@/lib/utils";

export interface FullScreenLoaderProps {
  label?: string;
  fullHeight?: boolean;
  className?: string;
}

export function FullScreenLoader({
  label = "LOADING...",
  fullHeight = false,
  className,
}: FullScreenLoaderProps) {
  const pathname = usePathname();
  const section = getSectionMeta(pathname);

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.99 }}
      animate={{
        opacity: 1,
        scale: 1,
        transition: { duration: 0.2, ease: EASE_INDUSTRIAL },
      }}
      exit={{
        opacity: 0,
        transition: { duration: 0.14, ease: EASE_EXIT },
      }}
      className={cn(
        "relative flex w-full flex-col items-center justify-center overflow-hidden bg-g0 px-4 py-12",
        fullHeight ? "min-h-dvh" : "min-h-[68vh]",
        className
      )}
    >
      {/* Crosshair axis lines */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-line/40"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-line/40"
      />

      {/* Vertical accent scanline sweep */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        <motion.div
          className="absolute inset-x-0 top-0 h-16"
          initial={{ y: "-100%" }}
          animate={{ y: ["-100%", "650%"] }}
          transition={{
            duration: 2.6,
            ease: "linear",
            repeat: Infinity,
          }}
        >
          <div className="h-full w-full bg-gradient-to-t from-accent/10 via-accent/4 to-transparent" />
          <div className="h-px w-full bg-accent/60" />
        </motion.div>
      </div>

      {/* Centered precision frame */}
      <div className="relative z-10 w-full max-w-[280px] border border-line bg-g1/90 p-5">
        {/* 4 corner brackets */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-1.5 left-1.5 size-2 border-t border-l border-accent"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-1.5 right-1.5 size-2 border-t border-r border-accent"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-1.5 left-1.5 size-2 border-b border-l border-accent"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute right-1.5 bottom-1.5 size-2 border-r border-b border-accent"
        />

        {/* Reticle box */}
        <div className="relative mx-auto flex size-12 items-center justify-center border border-line bg-g0">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-1 top-1/2 h-px -translate-y-1/2 bg-line/60"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-1 left-1/2 w-px -translate-x-1/2 bg-line/60"
          />

          <motion.div
            aria-hidden="true"
            className="size-6 border border-accent/80"
            animate={{
              rotate: [0, 90, 90, 180, 180, 270, 270, 360],
              scale: [0.85, 1, 0.88, 1, 0.88, 1, 0.88, 0.85],
            }}
            transition={{
              duration: 4.2,
              ease: EASE_INDUSTRIAL,
              repeat: Infinity,
            }}
          />

          <motion.span
            aria-hidden="true"
            className="absolute size-2 bg-accent"
            animate={{ opacity: [1, 0.3, 1] }}
            transition={{
              duration: 1.2,
              ease: EASE_INDUSTRIAL,
              repeat: Infinity,
            }}
          />
        </div>

        {/* Readout */}
        <div className="mt-4 flex flex-col items-center gap-1.5 text-center">
          <div className="font-interface text-[11px] tracking-[0.12em] text-accent uppercase">
            {section.code} // REFBOX
          </div>
          <span className="swiss-mono text-fg">{label}</span>
        </div>

        {/* Scanning progress track */}
        <div className="mt-3 h-0.5 w-full overflow-hidden bg-g3">
          <motion.div
            className="h-full w-1/2 origin-left bg-accent"
            animate={{
              x: ["-100%", "200%"],
            }}
            transition={{
              duration: 1.4,
              ease: EASE_INDUSTRIAL,
              repeat: Infinity,
            }}
          />
        </div>
      </div>
    </motion.div>
  );
}
