"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import {
  observePath,
  parseFrom,
  readStoredFrom,
  routeKey,
  storeFrom,
  type FromKey,
} from "@/lib/provenance";

type NavItem = { key: FromKey | null; href: string; label: string; match: string };

// 一级导航按独立路由前缀点亮；/funds/* 是多个入口共用的详情页，不强行高亮某一项。
// /product/** 是历史兼容页，仍由 ?from= 来路决定高亮。
const ITEMS: NavItem[] = [
  { key: "home", href: "/", label: "首页", match: "/" },
  { key: null, href: "/hotspots", label: "近期热点", match: "/hotspots" },
  { key: "watchlist", href: "/watchlist", label: "自选基金", match: "/watchlist" },
  { key: null, href: "/evaluations", label: "评估记录", match: "/evaluations" },
  { key: "search", href: "/search", label: "基金库", match: "/search" },
  { key: "chat", href: "/chat", label: "智能助手", match: "/chat" },
  { key: null, href: "/settings/profile", label: "个人档案", match: "/settings/profile" },
];

function isRouteActive(pathname: string, match: string): boolean {
  if (match === "/") return pathname === "/";
  return pathname === match || pathname.startsWith(`${match}/`);
}

export default function Nav() {
  const pathname = usePathname();
  const params = useSearchParams();
  const onProduct = pathname.startsWith("/product");
  const urlFrom = onProduct ? parseFrom(params.get("from")) : null;
  const [storedFrom, setStoredFrom] = useState<FromKey | null>(null);

  useEffect(() => {
    observePath(routeKey(pathname, params));
  }, [pathname, params]);

  useEffect(() => {
    if (!onProduct) return;
    if (urlFrom) {
      storeFrom(urlFrom);
      setStoredFrom(urlFrom);
      return;
    }
    setStoredFrom(readStoredFrom());
  }, [onProduct, urlFrom]);

  const activeKey = onProduct ? urlFrom ?? storedFrom : null;
  const isActive = (item: NavItem) => {
    if (onProduct) return item.key !== null && item.key === activeKey;
    return isRouteActive(pathname, item.match);
  };

  return (
    <nav aria-label="主导航" className="mx-auto flex h-16 max-w-[1280px] items-center gap-3 px-4 sm:gap-5 sm:px-6">
      <Link href="/" className="flex shrink-0 items-center gap-2.5" aria-label="Invest Manager 首页">
        <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-brand to-rose text-xs font-bold text-white shadow-sm">
          IM
        </span>
        <span className="hidden text-[17px] font-bold tracking-tight text-ink sm:inline">Invest Manager</span>
      </Link>
      <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto whitespace-nowrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:gap-1">
        {ITEMS.map((item) => {
          const active = isActive(item);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={`shrink-0 rounded-full px-2.5 py-1.5 text-[13px] transition-colors sm:px-3 sm:text-sm ${
                active
                  ? "bg-brand-soft font-semibold text-brand"
                  : "font-medium text-muted hover:bg-page hover:text-brand"
              }`}
            >
              {item.label}
            </Link>
          );
        })}
      </div>
      <form action="/search" method="get" role="search" className="hidden shrink-0 items-center xl:flex">
        <label className="flex h-9 w-56 items-center gap-2 rounded-full border border-line bg-page px-3 focus-within:border-brand focus-within:bg-white">
          <span className="sr-only">搜索基金</span>
          <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4 shrink-0 fill-none stroke-muted stroke-2">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input name="q" type="search" maxLength={40} placeholder="搜索基金代码 / 名称" className="min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-muted/60" />
        </label>
        <button type="submit" className="sr-only">搜索</button>
      </form>
    </nav>
  );
}
