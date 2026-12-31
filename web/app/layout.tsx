import type { Metadata } from "next";
import { Suspense } from "react";
import "./globals.css";

import Nav from "./components/Nav";

export const metadata: Metadata = {
  title: "Invest Manager",
  description: "个人基金研究与决策辅助",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="zh-CN">
      <body className="flex min-h-dvh flex-col bg-page text-ink antialiased">
        <header className="sticky top-0 z-40 shrink-0 border-b border-line bg-white/95 shadow-[0_2px_8px_rgba(24,25,28,0.04)] backdrop-blur">
          <Suspense fallback={<div className="h-[64px]" />}>
            <Nav />
          </Suspense>
        </header>
        <div className="flex min-h-0 flex-1 flex-col">{children}</div>
        <footer className="shrink-0 border-t border-line bg-white">
          <div className="mx-auto flex max-w-[1280px] flex-col gap-1 px-4 py-5 text-xs leading-5 text-muted sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <span>Invest Manager · 个人基金研究与决策辅助</span>
            <span>数据来自公开来源，可能延迟；仅供研究参考，不构成投资建议，不自动交易。</span>
          </div>
        </footer>
      </body>
    </html>
  );
}
