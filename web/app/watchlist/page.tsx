import { prisma } from "@/lib/prisma";
import { listFundPositions } from "@/lib/fund-positions";
import type { FundPositionView } from "@/lib/fund-portfolio";
import { buildFundWatchlist, type FundWatchRow } from "@/lib/fund-watchlist";
import { fetchQuotesByType, type QuoteLike } from "@/lib/quote-enrich";
import FundWatchlistClient from "./FundWatchlistClient";

// 自选基金：关注与手动持仓按基金代码合并展示；读取与操作互相独立。
export const dynamic = "force-dynamic";

export default async function WatchlistPage() {
  let watches: FundWatchRow[] = [];
  let watchError: string | null = null;
  let positions: FundPositionView[] = [];
  let positionsError: string | null = null;
  const [watchResult, positionResult] = await Promise.allSettled([
    prisma.watchlist.findMany({
      where: { type: "fund" },
      orderBy: { createdAt: "desc" },
      select: { code: true, name: true, createdAt: true },
    }),
    listFundPositions(),
  ]);
  if (watchResult.status === "fulfilled") watches = watchResult.value;
  else watchError = watchResult.reason instanceof Error ? watchResult.reason.message : "未知错误";
  if (positionResult.status === "fulfilled") positions = positionResult.value;
  else positionsError = positionResult.reason instanceof Error ? positionResult.reason.message : "未知错误";

  const codes = [...new Set([...watches.map((w) => w.code), ...positions.map((p) => p.code)])];
  const names = new Map<string, string>();
  if (codes.length > 0) {
    try {
      const products = await prisma.product.findMany({
        where: { type: "fund", code: { in: codes } },
        select: { code: true, name: true },
      });
      for (const p of products) if (p.name) names.set(p.code, p.name);
    } catch {
      // 名称只是辅助展示；产品表读取失败时回退到关注名或基金代码，不遮挡自选事实。
    }
  }
  let quotes = new Map<string, QuoteLike>();
  if (codes.length > 0) {
    try {
      quotes = await fetchQuotesByType(codes.map((code) => ({ type: "fund", code })));
    } catch {
      quotes = new Map();
    }
  }
  const items = buildFundWatchlist({ watches, positions, names, quotes });
  const quotesAllMissing = codes.length > 0 && [...quotes.values()].every((q) => q.price == null);
  const totalText = watchError || positionsError ? "部分数据可能未加载" : `共 ${items.length} 只基金`;

  return (
    <main className="ui-page py-6 sm:py-8">
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold tracking-[0.16em] text-brand">我的基金</p>
          <h1 className="ui-title mt-1">自选基金</h1>
          <p className="ui-subtitle mt-1.5 max-w-3xl">关注与手动持仓合并在一处核对：两类事实各自独立，取消关注不会删除持仓，删除持仓也不会取消关注。</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="ui-chip">{totalText}</span>
          <a href="/search" className="ui-btn ui-btn-secondary ui-btn-sm">添加基金</a>
        </div>
      </header>
      <FundWatchlistClient
        initialItems={items}
        watchError={watchError}
        positionsError={positionsError}
        quotesAllMissing={quotesAllMissing}
      />
    </main>
  );
}
