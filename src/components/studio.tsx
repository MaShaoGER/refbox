"use client";

import * as React from "react";
import Link from "next/link";
import { Lock, ShieldAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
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
  eyebrow,
  title,
  stats,
  actions,
  className,
}: {
  number: string;
  eyebrow: string;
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
      <div className="relative flex items-baseline justify-between border-b border-line bg-g2 px-6 py-5 lg:block lg:border-b-0 lg:border-r lg:py-8">
        <ResizeHandle
          axis="x"
          edge="right"
          onDelta={leftWidth.adjustBy}
          onReset={leftWidth.reset}
          className="hidden lg:block"
        />
        <span className="swiss-mono block">Section</span>
        <span className="block font-bold leading-none tracking-[-0.04em] text-accent text-4xl lg:mt-2 lg:text-[72px]">
          {number}
        </span>
      </div>
      <div className="flex flex-col justify-between gap-6 bg-g0 p-6 lg:flex-row lg:items-end lg:p-8">
        <div className="min-w-0">
          <span className="swiss-mono block">{eyebrow}</span>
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
                <b className="mt-0.5 block text-2xl font-bold tracking-[-0.02em] tabular-nums text-fg sm:text-[28px]">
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
          <p className="swiss-mono mb-2">
            {eyebrow}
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
      description={description ?? "该区域仅对管理员开放。如需权限，请联系站点管理员。"}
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
