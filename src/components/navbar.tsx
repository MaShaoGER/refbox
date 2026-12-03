"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BookOpen,
  Bookmark,
  ChevronDown,
  ExternalLink,
  Eye,
  EyeOff,
  FolderHeart,
  Layers,
  LogIn,
  LogOut,
  Menu,
  Plus,
  Shield,
  UserRound,
  X,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { DURATION, EASE_EXIT, EASE_INDUSTRIAL, SPRING_TACTILE } from "@/lib/motion";
import { useAuth } from "@/components/auth-provider";
import { useNsfw } from "@/components/nsfw-provider";
import { Brand } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ResizeHandle, usePersistedSize } from "@/components/ui/resizable-panel";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { openCreateReference } from "@/components/gallery/events";

const DOCS_URL = "https://refbox-docs.mashao.top/";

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
        "inline-flex size-7 shrink-0 items-center justify-center rounded-none bg-fg text-[12px] font-bold text-black",
        className
      )}
    >
      {initial}
    </span>
  );
}

export function Navbar() {
  const { user, site, isAdmin, loading, logout } = useAuth();
  const { showNsfw, setShowNsfw } = useNsfw();
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const brandWidth = usePersistedSize("refbox.navBrandW", 240, 160, 380);
  const siteName = site?.siteName ?? "RefBox";
  const allowRegister = site ? site.registrationMode !== "ADMIN_ONLY" : false;

  const handleToggleNsfw = () => {
    const next = !showNsfw;
    setShowNsfw(next);
    toast.message(
      next ? "已开启 NSFW 内容显示" : "已隐藏 NSFW 内容、提示词与相关标签"
    );
  };

  React.useEffect(() => setMobileOpen(false), [pathname]);

  if (pathname === "/setup") {
    return (
      <header className="sticky top-0 z-40 h-14 border-b border-line bg-g0/82 backdrop-blur-md supports-[backdrop-filter]:bg-g0/80 motion-reduce:backdrop-blur-none motion-reduce:bg-g0">
        <div className="flex h-full items-center px-6">
          <Brand name={siteName} />
        </div>
      </header>
    );
  }

  const links = [
    {
      href: "/",
      code: "01",
      label: "探索",
      color: "#FF4D00",
      active: pathname === "/",
    },
    {
      href: "/workbench",
      code: "02",
      label: "工作台",
      color: "#FFC400",
      active:
        pathname === "/workbench" ||
        Boolean(pathname?.startsWith("/workbench/batch")),
    },
    {
      href: "/workbench/materials",
      code: "03",
      label: "素材",
      color: "#00B8A9",
      active: pathname?.startsWith("/workbench/materials") ?? false,
    },
    {
      href: "/workbench/history",
      code: "04",
      label: "历史",
      color: "#3D7BFF",
      active: pathname?.startsWith("/workbench/history") ?? false,
    },
    ...(isAdmin
      ? [
          {
            href: "/admin",
            code: "05",
            label: "管理",
            color: "#ECEBE8",
            active: pathname?.startsWith("/admin") ?? false,
          },
        ]
      : []),
  ];

  return (
    <header className="sticky top-0 z-40 h-14 border-b border-line bg-g0/82 backdrop-blur-md supports-[backdrop-filter]:bg-g0/80 motion-reduce:backdrop-blur-none motion-reduce:bg-g0">
      <div
        className="flex h-full items-center justify-between md:grid md:grid-cols-[var(--nav-brand-w,240px)_1fr_auto]"
        style={
          {
            "--nav-brand-w": `${brandWidth.size}px`,
          } as React.CSSProperties
        }
      >
        <div className="relative flex h-full items-center px-4 sm:px-6 md:border-r md:border-line">
          <ResizeHandle
            axis="x"
            edge="right"
            onDelta={brandWidth.adjustBy}
            onReset={brandWidth.reset}
            className="hidden md:block"
          />
          <Brand name={siteName} />
        </div>

        <nav className="hidden h-full items-center md:flex" aria-label="主导航">
          {links.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "relative flex h-full items-center gap-2 border-r border-line px-5 text-[13px] transition-colors",
                item.active ? "text-fg font-medium" : "text-muted hover:bg-g1 hover:text-fg"
              )}
            >
              <span
                className="font-interface text-xs tracking-[0.045em]"
                style={{ color: item.active ? item.color : "#5A5C5F" }}
              >
                {item.code}
              </span>
              <span>{item.label}</span>
              {item.active && (
                <motion.span
                  layoutId="nav-active-bar"
                  transition={SPRING_TACTILE}
                  animate={{ backgroundColor: item.color }}
                  className="absolute inset-x-0 -bottom-px h-[3px]"
                />
              )}
            </Link>
          ))}
          <a
            href={DOCS_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="relative flex h-full items-center gap-2 border-r border-line px-5 text-[13px] text-muted transition-colors hover:bg-g1 hover:text-fg"
          >
            <BookOpen className="size-3.5 text-muted" aria-hidden />
            <span>使用文档</span>
            <ExternalLink className="size-3 opacity-60" aria-hidden />
          </a>
        </nav>

        <div className="flex h-full items-center gap-2 px-4 sm:px-6 md:border-l md:border-line">
          <button
            type="button"
            onClick={handleToggleNsfw}
            aria-pressed={showNsfw}
            title={showNsfw ? "点击隐藏 NSFW 内容与相关标签" : "点击显示 NSFW 内容"}
            className={cn(
              "hidden h-8 items-center gap-1.5 rounded-none border px-2.5 font-interface text-xs uppercase tracking-[0.045em] transition-[color,background-color,border-color] duration-150 ease-[var(--ease-press)] sm:inline-flex",
              showNsfw
                ? "border-danger/70 bg-danger/10 text-danger hover:bg-danger/15"
                : "border-line bg-g1 text-muted hover:text-fg"
            )}
          >
            {showNsfw ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
            NSFW
          </button>
          {loading ? (
            <div className="h-7 w-24 bg-g2" />
          ) : user ? (
            <>
              <Button
                variant="primary"
                size="sm"
                className="hidden h-8 px-3 sm:inline-flex"
                onClick={() => openCreateReference()}
              >
                <Plus />
                新建参考
              </Button>
              <Button
                variant="primary"
                size="icon-sm"
                className="size-8 sm:hidden"
                aria-label="新建参考"
                onClick={() => openCreateReference()}
              >
                <Plus />
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button className="group flex items-center gap-2 rounded-none px-1.5 py-1 outline-none transition-colors hover:bg-g2 focus-visible:outline-1 focus-visible:outline-accent">
                    <span className={cn("hidden text-xs uppercase tracking-[0.045em] text-muted sm:inline", isAdmin ? "font-interface" : "font-mono")}>
                      {isAdmin ? "ADMIN" : user.username}
                    </span>
                    <UserAvatar name={user.displayName || user.username} />
                    <ChevronDown className="hidden size-3.5 text-muted transition-transform duration-150 group-data-[state=open]:rotate-180 sm:block" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent className="w-60">
                  <DropdownMenuLabel className="flex items-center gap-3 py-2.5">
                    <UserAvatar name={user.displayName || user.username} className="size-8" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-medium text-fg">
                          {user.displayName || user.username}
                        </span>
                        {isAdmin && (
                          <Badge variant="accent" size="sm">
                            ADMIN
                          </Badge>
                        )}
                      </div>
                      <div className="truncate font-mono text-[11px] text-muted">@{user.username}</div>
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
                  <DropdownMenuItem asChild>
                    <Link href="/collections">
                      <Bookmark />
                      我的收藏夹
                    </Link>
                  </DropdownMenuItem>
                  {(isAdmin || user.permissions?.batchImport) && (
                    <DropdownMenuItem asChild>
                      <Link href="/workbench/batch">
                        <Layers />
                        批量暂存
                      </Link>
                    </DropdownMenuItem>
                  )}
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
            className="size-8 md:hidden"
            aria-label="菜单"
            onClick={() => setMobileOpen((v) => !v)}
          >
            {mobileOpen ? <X /> : <Menu />}
          </Button>
        </div>
      </div>

      <AnimatePresence initial={false}>
        {mobileOpen && (
          <motion.div
            key="mobile-nav"
            initial={{ opacity: 0, y: -6 }}
            animate={{
              opacity: 1,
              y: 0,
              transition: { duration: DURATION.base, ease: EASE_INDUSTRIAL },
            }}
            exit={{
              opacity: 0,
              y: -4,
              transition: { duration: DURATION.fast, ease: EASE_EXIT },
            }}
            className="border-b border-line bg-g1 md:hidden"
          >
            <nav className="flex flex-col">
              {links.map((l, idx) => (
                <Link
                  key={l.href}
                  href={l.href}
                  className={cn(
                    "flex items-center gap-3 border-t border-line px-4 py-3 text-sm transition-colors",
                    idx === 0 && "border-t-0",
                    l.active ? "bg-g2 text-fg font-medium" : "text-muted hover:bg-g2 hover:text-fg"
                  )}
                >
                  <span
                    className="font-interface text-xs tracking-[0.045em]"
                    style={{ color: l.active ? l.color : "#5A5C5F" }}
                  >
                    {l.code}
                  </span>
                  <span>{l.label}</span>
                </Link>
              ))}
              <a
                href={DOCS_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between border-t border-line px-4 py-3 text-sm text-muted transition-colors hover:bg-g2 hover:text-fg"
              >
                <span className="flex items-center gap-3">
                  <BookOpen className="size-4" aria-hidden />
                  使用文档
                </span>
                <ExternalLink className="size-3.5 opacity-60" aria-hidden />
              </a>
              {user && (
                <Link
                  href="/collections"
                  className="flex items-center gap-3 border-t border-line px-4 py-3 text-sm text-muted transition-colors hover:bg-g2 hover:text-fg"
                >
                  <Bookmark className="size-4" />
                  我的收藏夹
                </Link>
              )}
              {!user && allowRegister && (
                <Link
                  href="/register"
                  className="flex items-center gap-3 border-t border-line px-4 py-3 text-sm text-muted transition-colors hover:bg-g2 hover:text-fg"
                >
                  <UserRound className="size-4" />
                  注册账号
                </Link>
              )}
              <button
                type="button"
                onClick={handleToggleNsfw}
                aria-pressed={showNsfw}
                className={cn(
                  "flex items-center justify-between border-t border-line px-4 py-3 text-sm transition-colors",
                  showNsfw
                    ? "bg-danger/10 text-danger"
                    : "text-muted hover:bg-g2 hover:text-fg"
                )}
              >
                <span className="flex items-center gap-3">
                  {showNsfw ? <Eye className="size-4" /> : <EyeOff className="size-4" />}
                  NSFW 内容显示
                </span>
                <span className="font-interface text-xs uppercase">
                  {showNsfw ? "ON" : "OFF"}
                </span>
              </button>
            </nav>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}
