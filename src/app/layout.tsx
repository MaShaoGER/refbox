import type { Metadata, Viewport } from "next";
import { Toaster } from "sonner";
import { AuthProvider } from "@/components/auth-provider";
import { CategoryCatalogProvider } from "@/components/category-catalog";
import { Navbar } from "@/components/navbar";
import { GlobalReferenceEditor } from "@/components/gallery/global-reference-editor";
import "./globals.css";

export const metadata: Metadata = {
  title: "RefBox · AI 参考库与视觉生成工作台",
  description:
    "RefBox — 面向 AI 视觉创作的结构化参考库：姿势、服装、人物、场景与中英双语提示词，一键复制复用。",
};

export const viewport: Viewport = {
  themeColor: "#09090B",
  colorScheme: "dark",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN" className="dark" suppressHydrationWarning>
      <body className="min-h-dvh bg-canvas text-ivory antialiased">
        <AuthProvider>
          <CategoryCatalogProvider>
            <div className="studio-grain relative flex min-h-dvh flex-col">
              <Navbar />
              <main className="flex flex-1 flex-col">{children}</main>
            </div>
            <GlobalReferenceEditor />
          </CategoryCatalogProvider>
        </AuthProvider>
        <Toaster
          theme="dark"
          position="bottom-center"
          richColors
          closeButton
          toastOptions={{
            style: {
              background: "#17171B",
              border: "1px solid rgba(255,255,255,0.08)",
              color: "#F5F0E6",
            },
          }}
        />
      </body>
    </html>
  );
}
