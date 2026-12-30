"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import type { FundWatchItem } from "@/lib/fund-watchlist";
import FundPositionPanel from "../components/FundPositionPanel";

type Props = {
  initialItems: FundWatchItem[];
  watchError?: string | null;
  positionsError?: string | null;
  quotesAllMissing?: boolean;
};

function fundPrice(price: number | null): string {
  return price != null && Number.isFinite(price) ? price.toFixed(4) : "--";
}

async function failureOf(res: Response, fallback: string): Promise<string> {
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  return body.error ?? `${fallback}（HTTP ${res.status}）`;
}

export default function FundWatchlistClient({ initialItems, watchError, positionsError, quotesAllMissing }: Props) {
  const router = useRouter();
  const [items, setItems] = useState(initialItems);
  const [pending, setPending] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => setItems(initialItems), [initialItems]);

  const markError = (code: string, message: string | null) => {
    setErrors((prev) => {
      const next = { ...prev };
      if (message) next[code] = message;
      else delete next[code];
      return next;
    });
  };

  const removeWatch = async (code: string) => {
    if (pending) return;
    setPending(code + ":watch");
    markError(code, null);
    try {
      const res = await fetch(`/api/watchlist?type=fund&code=${encodeURIComponent(code)}`, { method: "DELETE" });
      if (!res.ok) throw new Error(await failureOf(res, "取消关注失败"));
      setItems((prev) => prev.flatMap((it) => {
        if (it.code !== code) return [it];
        if (!it.position) return [];
        return [{ ...it, watched: false }];
      }));
      router.refresh();
    } catch (e) {
      markError(code, "取消关注失败：" + (e instanceof Error ? e.message : "未知错误") + "（关注关系仍保留）");
    } finally {
      setPending(null);
    }
  };

  const removePosition = async (code: string) => {
    if (pending) return;
    if (!window.confirm(`删除 ${code} 的手动持仓记录？`)) return;
    setPending(code + ":position");
    markError(code, null);
    try {
      const res = await fetch(`/api/funds/positions?code=${encodeURIComponent(code)}`, { method: "DELETE" });
      if (!res.ok) throw new Error(await failureOf(res, "删除持仓失败"));
      setItems((prev) => prev.flatMap((it) => {
        if (it.code !== code) return [it];
        if (!it.watched) return [];
        return [{ ...it, position: null }];
      }));
      router.refresh();
    } catch (e) {
      markError(code, "删除持仓失败：" + (e instanceof Error ? e.message : "未知错误") + "（持仓记录仍保留）");
    } finally {
      setPending(null);
    }
  };

  const positionItems = items.flatMap((it) => (it.position ? [it.position] : []));

  return (
    <div className="space-y-5">
      {watchError && (
        <p role="alert" className="ui-alert ui-alert-error">自选关注读取失败：{watchError}。列表可能缺少已关注基金，不代表没有关注任何基金；可刷新重试。</p>
      )}
      {positionsError && (
        <p role="alert" className="ui-alert ui-alert-error">持仓读取失败：{positionsError}。列表可能缺少手动持仓，不代表没有持仓；可刷新重试。</p>
      )}
      {quotesAllMissing && (
        <p role="status" className="ui-alert ui-alert-warn">行情暂时取不到（数据服务未启动、响应超时或上游无数据），价格列显示 --；基金本身仍在列表中。</p>
      )}

      {!watchError && !positionsError && items.length === 0 && (
        <div className="ui-card px-6 py-12 text-center">
          <p className="text-base font-medium text-ink">还没有自选基金</p>
          <p className="mt-2 text-sm text-muted">在基金详情页点“加自选”关注，或在下方登记已确认的手动持仓。空列表不代表你确认了零持仓。</p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <Link href="/search" className="ui-btn ui-btn-primary">去基金库看看</Link>
            <Link href="/evaluations" className="ui-btn ui-btn-secondary">查看评估记录</Link>
          </div>
        </div>
      )}

      {items.length > 0 && (
        <ul className="space-y-3">
          {items.map((it) => {
            const busyWatch = pending === it.code + ":watch";
            const busyPosition = pending === it.code + ":position";
            return (
              <li key={it.code} className="ui-card p-4 sm:p-5">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link href={`/funds/${it.code}`} className="text-base font-semibold text-ink hover:text-brand">
                        {it.name}
                      </Link>
                      <span className="text-sm tabular-nums text-muted">{it.code}</span>
                      {it.watched && <span className="ui-chip ui-chip-brand">关注</span>}
                      {it.position && <span className="ui-chip ui-chip-rose">持仓</span>}
                    </div>
                    {it.position && (
                      <p className="mt-1.5 text-sm text-muted">
                        持有 {it.position.shares} 份
                        {" · "}平均成本 {it.position.avgCost == null ? "未填" : it.position.avgCost}
                        {it.position.note ? ` · ${it.position.note}` : ""}
                      </p>
                    )}
                    {errors[it.code] && <p role="alert" className="mt-2 text-sm text-red-700">{errors[it.code]}</p>}
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-3 sm:justify-end">
                    <div className="min-w-[88px] text-right tabular-nums">
                      <div className="text-base font-semibold text-ink" aria-label={`${it.name}净值`}>{fundPrice(it.price)}</div>
                      {it.changePct != null && (
                        <div className={"text-xs font-medium " + (it.changePct >= 0 ? "text-red-600" : "text-green-600")}>
                          {(it.changePct >= 0 ? "+" : "") + it.changePct.toFixed(2) + "%"}
                        </div>
                      )}
                      <div className="text-[11px] text-muted">{it.quoted ? "净值（可能有延迟）" : "行情缺失"}</div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {it.watched && (
                        <button
                          type="button"
                          onClick={() => void removeWatch(it.code)}
                          disabled={pending !== null}
                          aria-label={`取消关注 ${it.code}`}
                          className="ui-btn ui-btn-secondary ui-btn-sm disabled:opacity-50"
                        >
                          {busyWatch ? "处理中…" : "取消关注"}
                        </button>
                      )}
                      {it.position && (
                        <button
                          type="button"
                          onClick={() => void removePosition(it.code)}
                          disabled={pending !== null}
                          aria-label={`删除持仓 ${it.code}`}
                          className="ui-btn ui-btn-ghost ui-btn-sm text-red-700 disabled:opacity-50"
                        >
                          {busyPosition ? "删除中…" : "删除持仓"}
                        </button>
                      )}
                      <Link href={`/funds/${it.code}`} className="ui-btn ui-btn-primary ui-btn-sm">查看评估</Link>
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <details className="ui-card overflow-hidden" open={items.length === 0 && !watchError && !positionsError ? true : undefined}>
        <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 px-5 py-4">
          <span>
            <span className="text-base font-semibold text-ink">记录手动持仓</span>
            <span className="mt-1 block text-sm text-muted">只记录你确认过的份额与平均成本；不连接交易账户、不自动同步，也不会自动交易。</span>
          </span>
          <span className="text-sm text-brand">展开 / 收起</span>
        </summary>
        <div className="border-t border-line p-4 sm:p-5">
          <FundPositionPanel initialItems={positionItems} />
        </div>
      </details>
    </div>
  );
}
