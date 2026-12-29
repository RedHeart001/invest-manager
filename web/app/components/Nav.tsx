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

// 顶部一级导航。一级路由按前缀点亮；`/product/**` **不再**并入「搜索」——
// 产品页有四个入口、分属三个一级（见 `lib/provenance.ts` 的说明），前缀派生的"父级"
// 只能对其中一个说实话。产品页点亮哪一项由**来路**（`?from=`）决定，
// 没有来路时退回本会话上一次的来路，两者都没有就不点亮。
//
// 2026-11-01（R18）：新增「自选」一级＋第五个产品页入口。`key` 必须能在
// `FROM_KEYS`／`FROM_LABEL` 里找到，否则 `lib/provenance.test.ts` 会红。
// 产品收口为个人基金研究后，一级导航只保留基金工作台、基金库、智能助手与个人档案。
// 来路白名单与旧产品页的返回逻辑保持不变（历史路由仍可达），只收口一级入口。
const ITEMS: { key: FromKey; href: string; label: string; match: string }[] = [
  { key: "home", href: "/", label: "基金工作台", match: "/" },
  { key: "search", href: "/search?type=fund", label: "基金库", match: "/search" },
  { key: "chat", href: "/chat", label: "智能助手", match: "/chat" },
];

export default function Nav() {
  const pathname = usePathname();
  const params = useSearchParams();
  const onProduct = pathname.startsWith("/product");
  const urlFrom = onProduct ? parseFrom(params.get("from")) : null;
  const [storedFrom, setStoredFrom] = useState<FromKey | null>(null);

  // 路由轨迹（#56 第二轮，见 `lib/provenance.ts`）：Nav 是布局级组件、每条路由都经过这里，
  // 所以由它记"上一页是谁"。详情页点「返回」时据此判断这一页是不是**本文档内**从另一页推进来的；
  // 整页加载（地址栏粘贴／新标签）时模块状态自动归零＝轨迹为空＝不许 back()。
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

  const isActive = (item: (typeof ITEMS)[number]) => {
    if (onProduct) return item.key === activeKey;
    if (item.match === "/") return pathname === "/" || pathname.startsWith("/funds/");
    return pathname.startsWith(item.match);
  };

  return (
    <nav className="mx-auto flex max-w-5xl items-center gap-6 px-6 py-3">
      <Link href="/" className="font-semibold tracking-tight">
        Invest Manager
      </Link>
      <div className="flex items-center gap-5">
        {ITEMS.map((item) => {
          const active = isActive(item);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={`-mb-px border-b-2 pb-1 text-sm transition ${
                active
                  ? "border-zinc-900 font-medium text-zinc-900"
                  : "border-transparent text-zinc-500 hover:text-zinc-900"
              }`}
            >
              {item.label}
            </Link>
          );
        })}
        <Link
          href="/settings/profile"
          aria-current={pathname.startsWith("/settings/profile") ? "page" : undefined}
          className={`-mb-px border-b-2 pb-1 text-sm transition ${
            pathname.startsWith("/settings/profile")
              ? "border-zinc-900 font-medium text-zinc-900"
              : "border-transparent text-zinc-500 hover:text-zinc-900"
          }`}
        >
          个人档案
        </Link>
      </div>
    </nav>
  );
}
