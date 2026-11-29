"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ChevronDown,
  Compass,
  FolderHeart,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  Plus,
  Shield,
  Sparkles,
  UserRound,
  Wand2,
  X,
} from "lucide-react";
import * as Tooltip from "@radix-ui/react-tooltip";
import { cn } from "@/lib/utils";
import { useAuth } from "@/components/auth-provider";
import { Brand } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { openCreateReference } from "@/components/gallery/events";

export function UserAvatar({
  name,
  className,
}: {
  name: string;
  className?: string;
}) {
  const initial = (name || "?").trim().charAt(0).toUpperCase();
  return (
    <span
      className={cn(
        "inline-flex size-8 shrink-0 items-center justify-center rounded-full border border-white/[0.1] bg-gradient-to-br from-amber/30 to-white/[0.04] text-[13px] font-semibold text-ivory",
        className
      )}
    >
      {initial}
    </span>
  );
}

function WorkbenchPreview({ mobile }: { mobile?: boolean }) {
  const inner = (
    <span
      className={cn(
        "inline-flex cursor-default items-center gap-1.5 rounded-lg px-3 py-2 text-sm text-muted/80 transition-colors hover:text-ivory/80",
        mobile && "w-full"
      )}
    >
      <Wand2 className="size-4" />
      生图工作台
      <Badge variant="amber" size="sm" className="ml-0.5">
        Phase 3
      </Badge>
    </span>
  );
  if (mobile) return inner;
  return (
    <Tooltip.Provider delayDuration={120}>
      <Tooltip.Root>
        <Tooltip.Trigger asChild>
          <button type="button" aria-disabled className="outline-none">
            {inner}
          </button>
        </Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Content
            sideOffset={10}
            className="z-[70] w-72 rounded-xl border border-white/[0.08] bg-surface-2/95 p-4 text-left shadow-[0_24px_60px_-12px_rgba(0,0,0,0.85)] backdrop-blur-xl data-[state=delayed-open]:animate-popover-in"
          >
            <div className="mb-1.5 flex items-center gap-2 text-sm font-medium text-ivory">
              <Sparkles className="size-4 text-amber" />
              三槽位生图工作台 · 即将上线
            </div>
            <p className="text-xs leading-relaxed text-muted">
              从参考库选取「人物 + 姿势 + 服装」组合生图，支持 Gemini / Imagen 与 OpenAI
              兼容渠道、前后对比滑块与自然语言改图。
            </p>
            <Tooltip.Arrow className="fill-surface-2" />
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>
    </Tooltip.Provider>
  );
}

export function Navbar() {
  const { user, site, isAdmin, loading, logout } = useAuth();
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const siteName = site?.siteName ?? "RefBox";
  const allowRegister = site ? site.registrationMode !== "ADMIN_ONLY" : false;

  React.useEffect(() => setMobileOpen(false), [pathname]);

  if (pathname === "/setup") {
    return (
      <header className="sticky top-0 z-40 h-16 border-b border-white/[0.06] bg-canvas/70 backdrop-blur-xl">
        <div className="mx-auto flex h-full max-w-[1600px] items-center px-4 sm:px-6">
          <Brand name={siteName} />
        </div>
      </header>
    );
  }

  const links = [
    { href: "/", label: "探索画廊", icon: Compass, active: pathname === "/" },
    ...(isAdmin
      ? [
          {
            href: "/admin",
            label: "管理后台",
            icon: LayoutDashboard,
            active: pathname?.startsWith("/admin") ?? false,
          },
        ]
      : []),
  ];

  return (
    <header className="sticky top-0 z-40 h-16 border-b border-white/[0.06] bg-canvas/70 backdrop-blur-xl supports-[backdrop-filter]:bg-canvas/55">
      <div className="mx-auto flex h-full max-w-[1600px] items-center gap-3 px-4 sm:px-6">
        <Brand name={siteName} />

        <nav className="ml-6 hidden items-center gap-0.5 md:flex">
          <Link
            href="/"
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm transition-colors",
              pathname === "/" ? "text-ivory" : "text-muted hover:text-ivory"
            )}
          >
            <Compass className="size-4" />
            探索画廊
          </Link>
          <WorkbenchPreview />
          {isAdmin && (
            <Link
              href="/admin"
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm transition-colors",
                pathname?.startsWith("/admin") ? "text-ivory" : "text-muted hover:text-ivory"
              )}
            >
              <LayoutDashboard className="size-4" />
              管理后台
            </Link>
          )}
        </nav>

        <div className="ml-auto flex items-center gap-2">
          {loading ? (
            <div className="h-8 w-28 animate-pulse rounded-lg bg-white/[0.05]" />
          ) : user ? (
            <>
              <Button
                variant="primary"
                size="sm"
                className="hidden h-8 sm:inline-flex"
                onClick={() => openCreateReference()}
              >
                <Plus />
                新建参考
              </Button>
              <Button
                variant="primary"
                size="icon-sm"
                className="sm:hidden"
                aria-label="新建参考"
                onClick={() => openCreateReference()}
              >
                <Plus />
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button className="group flex items-center gap-1.5 rounded-full p-0.5 pr-2 outline-none transition-colors hover:bg-white/[0.06] focus-visible:ring-2 focus-visible:ring-amber/40">
                    <UserAvatar name={user.displayName || user.username} />
                    <ChevronDown className="hidden size-3.5 text-muted transition-transform duration-200 group-data-[state=open]:rotate-180 sm:block" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent className="w-60">
                  <DropdownMenuLabel className="flex items-center gap-3 py-2.5">
                    <UserAvatar name={user.displayName || user.username} className="size-9" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-medium text-ivory">
                          {user.displayName || user.username}
                        </span>
                        {isAdmin && (
                          <Badge variant="amber" size="sm">
                            ADMIN
                          </Badge>
                        )}
                      </div>
                      <div className="truncate text-xs text-muted">@{user.username}</div>
                    </div>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem asChild>
                    <Link href="/profile">
                      <UserRound />
                      个人资料
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link href="/?mine=1">
                      <FolderHeart />
                      我的参考
                    </Link>
                  </DropdownMenuItem>
                  {isAdmin && (
                    <DropdownMenuItem asChild>
                      <Link href="/admin">
                        <Shield />
                        管理后台
                      </Link>
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem danger onSelect={() => void logout()}>
                    <LogOut />
                    退出登录
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          ) : (
            <>
              <Button asChild variant="ghost" size="sm" className="h-8">
                <Link href="/login">
                  <LogIn />
                  登录
                </Link>
              </Button>
              {allowRegister && (
                <Button asChild variant="primary" size="sm" className="hidden h-8 sm:inline-flex">
                  <Link href="/register">注册</Link>
                </Button>
              )}
            </>
          )}
          <Button
            variant="ghost"
            size="icon-sm"
            className="md:hidden"
            aria-label="菜单"
            onClick={() => setMobileOpen((v) => !v)}
          >
            {mobileOpen ? <X /> : <Menu />}
          </Button>
        </div>
      </div>

      {mobileOpen && (
        <div className="animate-popover-in border-b border-white/[0.06] bg-canvas/95 px-4 pb-4 pt-2 backdrop-blur-xl md:hidden">
          <nav className="flex flex-col gap-0.5">
            {links.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                className={cn(
                  "flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm",
                  l.active ? "bg-white/[0.06] text-ivory" : "text-muted"
                )}
              >
                <l.icon className="size-4" />
                {l.label}
              </Link>
            ))}
            <WorkbenchPreview mobile />
            {!user && allowRegister && (
              <Link href="/register" className="flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm text-muted">
                <UserRound className="size-4" />
                注册账号
              </Link>
            )}
          </nav>
        </div>
      )}
    </header>
  );
}
