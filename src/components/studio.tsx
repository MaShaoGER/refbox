"use client";

import * as React from "react";
import Link from "next/link";
import { Lock, ShieldAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { SectionDotField, type SectionDotFeedback } from "@/components/section-dot-field";
import {
  ResizeHandle,
  usePersistedOptionalSize,
  usePersistedSize,
} from "@/components/ui/resizable-panel";

export interface SectionHeroStat {
  label: string;
  value: string | number;
}

const STAT_BG = ["bg-g1", "bg-g2", "bg-g3", "bg-g4"] as const;

export function SectionHero({
  number,
  numberDisplay,
  numberClassName,
  dotsActive,
  dotFeedback,
  eyebrow,
  eyebrowZh,
  decoration,
  title,
  stats,
  actions,
  className,
}: {
  number: string;
  numberDisplay?: React.ReactNode;
  numberClassName?: string;
  dotsActive?: boolean;
  dotFeedback?: SectionDotFeedback;
  eyebrow: string;
  eyebrowZh: string;
  decoration?: React.ReactNode;
  title: React.ReactNode;
  stats?: SectionHeroStat[];
  actions?: React.ReactNode;
  className?: string;
}) {
  const leftWidth = usePersistedSize(`refbox.heroLeftW.${number}`, 240, 160, 420);
  const heroHeight = usePersistedOptionalSize(`refbox.heroH.${number}`, 120, 360);
  const sectionRef = React.useRef<HTMLElement | null>(null);

  return (
    <section
      ref={sectionRef}
      className={cn(
        "relative grid grid-cols-1 border-b border-line lg:grid-cols-[var(--hero-left-w,240px)_1fr]",
        className
      )}
      style={
        {
          "--hero-left-w": `${leftWidth.size}px`,
          ...(heroHeight.size !== null ? { minHeight: `${heroHeight.size}px` } : {}),
        } as React.CSSProperties
      }
    >
      <div className={cn(
        "section-dot-surface relative flex items-baseline justify-between border-b border-line bg-g2 px-6 py-5 lg:block lg:border-b-0 lg:border-r lg:py-8",
        numberClassName,
      )}>
        <SectionDotField active={dotsActive} feedback={dotFeedback} />
        <ResizeHandle
          axis="x"
          edge="right"
          onDelta={leftWidth.adjustBy}
          onReset={leftWidth.reset}
          className="hidden lg:block"
        />
        <span className="swiss-mono block">Section</span>
        {numberDisplay ?? (
          <span className="section-index-number block lg:mt-2">{number}</span>
        )}
      </div>
      <div className="relative flex flex-col justify-between gap-6 bg-g0 p-6 lg:flex-row lg:items-end lg:p-8">
        {decoration}
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="refbox-display text-base tracking-[0.005em] text-fg">{eyebrow}</span>
            <span className="font-sans text-xs text-muted">／ {eyebrowZh}</span>
          </div>
          <h1 className="mt-2.5 text-3xl font-bold leading-[1.05] tracking-[-0.03em] text-fg sm:text-[44px]">
            {title}
          </h1>
        </div>
        {stats && stats.length > 0 && (
          <div className="grid grid-cols-2 border border-line sm:flex sm:shrink-0">
            {stats.slice(0, 4).map((stat, idx) => (
              <div
                key={stat.label}
                className={cn(
                  "px-5 py-3 sm:px-7",
                  idx > 0 && "border-t border-line sm:border-t-0 sm:border-l",
                  idx % 2 === 1 && "border-l border-line",
                  STAT_BG[Math.min(idx, STAT_BG.length - 1)]
                )}
              >
                <span className="swiss-mono block">{stat.label}</span>
                <b className="mt-0.5 block font-mono text-2xl font-normal tracking-[-0.02em] tabular-nums text-fg sm:text-[28px]">
                  {stat.value}
                </b>
              </div>
            ))}
          </div>
        )}
        {actions && <div className="flex shrink-0 flex-wrap items-center gap-3">{actions}</div>}
      </div>
      <ResizeHandle
        axis="y"
        edge="bottom"
        onDelta={(d) =>
          heroHeight.adjustBy(
            d,
            sectionRef.current?.getBoundingClientRect().height ?? 168
          )
        }
        onReset={heroHeight.reset}
        className="hidden lg:block"
      />
    </section>
  );
}

/** Centered studio card used for gates (login required / 403 / empty states). */
export function StudioGate({
  icon,
  eyebrow,
  title,
  description,
  actions,
  className,
}: {
  icon?: React.ReactNode;
  eyebrow?: string;
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-1 items-center justify-center px-4 py-16", className)}>
      <div className="animate-fade-in w-full max-w-md border border-line bg-g1 p-8 text-center">
        <div className="mx-auto mb-5 flex size-12 items-center justify-center border border-line bg-g2 text-accent [&_svg]:size-5">
          {icon ?? <Lock />}
        </div>
        {eyebrow && (
          <p className="section-dot-surface relative mx-auto mb-2 w-fit">
            <SectionDotField />
            <span className="swiss-mono">{eyebrow}</span>
          </p>
        )}
        <h2 className="text-xl font-bold tracking-tight text-fg">{title}</h2>
        {description && (
          <p className="mt-2.5 text-sm leading-relaxed text-muted">{description}</p>
        )}
        {actions && (
          <div className="mt-7 flex flex-wrap items-center justify-center gap-2.5">
            {actions}
          </div>
        )}
      </div>
    </div>
  );
}

export function LoginRequiredGate({
  title = "请先登录",
  description = "登录后即可访问此页面。",
  next,
}: {
  title?: string;
  description?: string;
  next?: string;
}) {
  const href = next ? `/login?next=${encodeURIComponent(next)}` : "/login";
  return (
    <StudioGate
      eyebrow="Members Only"
      title={title}
      description={description}
      actions={
        <>
          <Button asChild variant="primary">
            <Link href={href}>登录账号</Link>
          </Button>
          <Button asChild variant="secondary">
            <Link href="/">返回画廊</Link>
          </Button>
        </>
      }
    />
  );
}

export function ForbiddenGate({ description }: { description?: string }) {
  return (
    <StudioGate
      icon={<ShieldAlert />}
      eyebrow="403 · Forbidden"
      title="无权访问"
      description={description ?? "仅管理员可访问。"}
      actions={
        <Button asChild variant="secondary">
          <Link href="/">返回画廊</Link>
        </Button>
      }
    />
  );
}

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  className,
}: {
  eyebrow?: string;
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("animate-fade-in flex flex-col gap-4 border-b border-line pb-5 sm:flex-row sm:items-end sm:justify-between", className)}>
      <div className="min-w-0">
        {eyebrow && (
          <p className="swiss-mono mb-1.5 text-accent">
            {eyebrow}
          </p>
        )}
        <h1 className="text-2xl font-bold tracking-tight text-fg sm:text-[28px]">{title}</h1>
        {description && <p className="mt-1.5 text-sm text-muted">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
