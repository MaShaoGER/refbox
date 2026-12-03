import type { Metadata, Viewport } from "next";
import { Toaster } from "sonner";
import { AuthProvider } from "@/components/auth-provider";
import { CategoryCatalogProvider } from "@/components/category-catalog";
import { MotionProvider } from "@/components/motion-provider";
import { NsfwProvider } from "@/components/nsfw-provider";
import { SectionThemeProvider } from "@/components/section-theme";
import { Navbar } from "@/components/navbar";
import { GlobalReferenceEditor } from "@/components/gallery/global-reference-editor";
import "./globals.css";

export const metadata: Metadata = {
  title: "RefBox · AI 参考库与视觉生成工作台",
  description:
    "RefBox — 面向 AI 视觉创作的结构化参考库：姿势、服装、人物、场景与中英双语提示词，一键复制复用。",
  applicationName: "RefBox",
  appleWebApp: {
    capable: true,
    title: "RefBox",
    statusBarStyle: "black-translucent",
  },
};

export const viewport: Viewport = {
  themeColor: "#0E0F10",
  colorScheme: "dark",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN" className="dark" suppressHydrationWarning>
      <body className="min-h-dvh bg-g0 text-fg antialiased">
        <MotionProvider>
          <AuthProvider>
            <CategoryCatalogProvider>
              <NsfwProvider>
                <SectionThemeProvider>
                  <Navbar />
                  <main className="flex flex-1 flex-col">{children}</main>
                </SectionThemeProvider>
                <GlobalReferenceEditor />
              </NsfwProvider>
            </CategoryCatalogProvider>
          </AuthProvider>
        </MotionProvider>
        <Toaster
          theme="dark"
          position="bottom-center"
          richColors
          closeButton
          toastOptions={{
            style: {
              background: "#1A1C1D",
              border: "1px solid #2A2C2E",
              color: "#ECEBE8",
              borderRadius: "0px",
              boxShadow: "none",
            },
          }}
        />
      </body>
    </html>
  );
}
