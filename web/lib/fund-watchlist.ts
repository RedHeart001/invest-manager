// 自选基金视图：把「关注（Watchlist type=fund）」与「手动持仓（FundPosition）」按基金代码合并。
// 两类事实独立：关注只代表关注，持仓只代表你手工确认的份额；任一为空不推断另一项。

import type { FundPositionView } from "./fund-portfolio";
import type { QuoteLike } from "./quote-enrich";

export type FundWatchRow = { code: string; name: string; createdAt: string | Date };

export type FundWatchItem = {
  code: string;
  name: string;
  watched: boolean;
  position: FundPositionView | null;
  price: number | null;
  changePct: number | null;
  currency: string | null;
  /** 行情里是否有有效价格；false 时只显示 --，不显示成 0。 */
  quoted: boolean;
};

function timeOf(value: string | Date | null | undefined): number {
  if (!value) return 0;
  const t = new Date(value).getTime();
  return Number.isNaN(t) ? 0 : t;
}

export function buildFundWatchlist(input: {
  watches: FundWatchRow[];
  positions: FundPositionView[];
  names?: Map<string, string>;
  quotes?: Map<string, QuoteLike>;
}): FundWatchItem[] {
  const byCode = new Map<string, { watched?: FundWatchRow; position?: FundPositionView }>();
  for (const w of input.watches) {
    if (!w.code) continue;
    const cur = byCode.get(w.code) ?? {};
    cur.watched = w;
    byCode.set(w.code, cur);
  }
  for (const p of input.positions) {
    if (!p.code) continue;
    const cur = byCode.get(p.code) ?? {};
    cur.position = p;
    byCode.set(p.code, cur);
  }
  const items = [...byCode.entries()].map(([code, pair]) => {
    const name = (pair.watched?.name ?? "").trim()
      || (input.names?.get(code) ?? "").trim()
      || code;
    const q = input.quotes?.get("fund:" + code);
    return {
      code,
      name,
      watched: Boolean(pair.watched),
      position: pair.position ?? null,
      price: q?.price ?? null,
      changePct: q?.changePct ?? null,
      currency: q?.currency ?? null,
      quoted: q?.price != null && Number.isFinite(q.price),
      _sortAt: Math.max(timeOf(pair.watched?.createdAt), timeOf(pair.position?.updatedAt)),
    };
  });
  items.sort((a, b) => b._sortAt - a._sortAt || a.code.localeCompare(b.code));
  return items.map(({ _sortAt: _drop, ...item }) => item);
}
