"use client";

import * as React from "react";
import { usePathname } from "next/navigation";

export interface SectionMeta {
  code: "01" | "02" | "03" | "04" | "05";
  accent: string;
}

export function getSectionMeta(pathname: string | null): SectionMeta {
  if (!pathname || pathname === "/") {
    return { code: "01", accent: "#FF4D00" };
  }
  if (pathname === "/workbench") {
    return { code: "02", accent: "#FFC400" };
  }
  if (pathname.startsWith("/workbench/materials")) {
    return { code: "03", accent: "#00B8A9" };
  }
  if (pathname.startsWith("/workbench/history")) {
    return { code: "04", accent: "#3D7BFF" };
  }
  if (pathname.startsWith("/workbench")) {
    return { code: "02", accent: "#FFC400" };
  }
  return { code: "05", accent: "#ECEBE8" };
}

export function SectionThemeProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { code, accent } = getSectionMeta(pathname);

  React.useLayoutEffect(() => {
    document.documentElement.style.setProperty("--accent", accent);
  }, [accent]);

  return (
    <div
      data-section={code}
      style={{ "--accent": accent } as React.CSSProperties}
      className="relative flex min-h-dvh flex-col bg-g0 text-fg"
    >
      {children}
    </div>
  );
}
