import * as React from "react";
import Link from "next/link";
import { Lock, ShieldAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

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
    <div className={cn("flex flex-1 items-center justify-center px-4 py-20", className)}>
      <div className="animate-slide-up relative w-full max-w-md overflow-hidden rounded-3xl border border-white/[0.08] bg-surface/80 p-8 text-center shadow-[0_40px_120px_-40px_rgba(0,0,0,0.9)] backdrop-blur">
        <div className="pointer-events-none absolute inset-x-0 -top-24 mx-auto h-48 w-48 rounded-full bg-amber/10 blur-3xl" />
        <div className="animate-float-soft relative mx-auto mb-5 flex size-12 items-center justify-center rounded-2xl border border-white/[0.08] bg-white/[0.04] text-amber [&_svg]:size-5">
          {icon ?? <Lock />}
        </div>
        {eyebrow && (
          <p className="relative mb-2 text-[11px] font-medium tracking-[0.22em] text-muted uppercase">
            {eyebrow}
          </p>
        )}
        <h2 className="relative text-xl font-semibold tracking-tight text-ivory">{title}</h2>
        {description && (
          <p className="relative mt-2.5 text-sm leading-relaxed text-muted">{description}</p>
        )}
        {actions && (
          <div className="relative mt-7 flex flex-wrap items-center justify-center gap-2.5">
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
          <Button asChild variant="ghost">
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
    <div className={cn("animate-slide-up flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between", className)}>
      <div className="min-w-0">
        {eyebrow && (
          <p className="mb-1.5 text-[11px] font-medium tracking-[0.22em] text-amber/90 uppercase">
            {eyebrow}
          </p>
        )}
        <h1 className="text-2xl font-semibold tracking-tight text-ivory sm:text-[28px]">{title}</h1>
        {description && <p className="mt-1.5 text-sm text-muted">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
