"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

import { ResultListSkeleton } from "@/app/components/Skeleton";
import { getCachedSearch, getLastSearch, setCachedSearch } from "@/lib/search-cache";
import { priceDecimals, priceWithCurrency } from "@/lib/currency";
import type { StaleNote } from "@/lib/freshness";
import { beijingStamp } from "@/lib/time";
import { TYPE_LABEL } from "@/lib/type-label";
import type { SearchResult } from "@/lib/search";

type Result = SearchResult;

// 智能搜索只面向基金：取数、缓存与点击都固定基金类型。
const FUND_TYPE = "fund";
const FUND_SEARCH_API = "/api/funds/search";

function onlyFunds(items: Result[]): Result[] {
  return items.filter((item) => item.type === FUND_TYPE);
}

// R18（2026-11-01）：类名表抽到 `lib/type-label.ts` 单一来源。
// 此前本文件与产品详情页各硬写一份逐字相同的表，两处无任何交叉约束。

// 各种成因各说各的话（CR9-57；W4 起扩到六档，与 `lib/freshness.ts` 的 `StaleNote["kind"]` 一一对应）。
// `pending` 刻意不写"未更新"——它不是陈旧；也刻意不写"正在刷新"——刷新腿可能整晚没跑，
// 那会变成第二种谎。它只说用户自己核对得到的两件事：名单什么时候换的、这一列现在是空的。
//
// 三档新成因（W4，方案 §9 的四态模型）每一句都必须答出方案点名的那几件事：
//  · `failed`⇒ 这是**历史状态**、**数据时间**、**失败原因**，以及有没有安排补试；
//  · `degraded` ⇒ 当日数据是**新的**，只是来源降级（与 `failed` 用不同颜色/不同措辞，
//    否则"新的但降级"和"旧的仍可用"会混成一句）；
//  · `unavailable` ⇒ 从未取得过有效数据，不许编一个日子出来。
const STALE_PHRASE: Record<StaleNote["kind"], (label: string, n: StaleNote) => string> = {
  // CR9-57 修订（主人 10-04＝"再柔和点"）：去掉"主数据/快照/未更新"这类系统腔，
  // 但三条约束原样保留——pending 不说"陈旧"、不承诺"正在刷新"、只锚用户能核对的事实。
  list: (label, n) => `${label}名单有些日子没换了（上次 ${n.since.slice(5)}）`,
  snapshot: (label, n) => `${label}价格有些日子没刷新了（上次 ${n.since.slice(5)}）`,
  pending: (label, n) => `${label}的价格暂时还没有（名单 ${n.since.slice(5)} 换过，要等下一轮刷新）`,
  // W4：今日失败但库里还有数据 ⇒ 说清"现在看到的是什么年份的数据"。
  failed: (label, n) => {
    const since = n.since ? `截至 ${n.since.slice(5)} 的最近可用名单` : "此前取得的最近可用名单";
    const price = n.dataAt ? `、价格快照 ${n.dataAt.slice(5)}` : "";
    const why = n.reason ? `：${n.reason}` : "";
    const retry = n.retry ? `；${n.retry}` : "";
    return `${label}今日更新失败，当前展示${since}${price}（非今日数据）${why}${retry}`;
  },
  degraded: (label, n) =>
    `${label}今日已更新，但来源降级${n.reason ? `：${n.reason}` : ""}（数据是当日的，不是历史数据）`,
  unavailable: (label, n) => {
    const why = n.reason ? `：${n.reason}` : "";
    const retry = n.retry ? `；${n.retry}` : "";
    return `${label}暂无数据（今日获取失败${why}）${retry}`;
  },
};

// 排序选项：值 = sort:order；relevance 仅查询模式可选
const SORT_OPTIONS = [
  { value: "changePct:desc", label: "涨幅从高到低", browse: true, query: true },
  { value: "changePct:asc", label: "涨幅从低到高", browse: true, query: true },
  { value: "name:asc", label: "按名称", browse: true, query: true },
  { value: "code:asc", label: "按代码", browse: true, query: false },
  { value: "relevance", label: "按贴合度", browse: false, query: true },
] as const;

const PAGE_SIZE = 20;

// 默认排序按模式区分：查询是“找产品”，贴合度优先；浏览是“看市场”，涨幅优先。
// URL 里的显式排序优先，但只接受当前模式允许的值。
const DEFAULT_BROWSE_SORT = "changePct:desc";
const DEFAULT_QUERY_SORT = "relevance";

function normalizedSort(value: string | null, browseMode: boolean): string {
  if (value && SORT_OPTIONS.some((o) => o.value === value && (browseMode ? o.browse : o.query))) {
    return value;
  }
  return browseMode ? DEFAULT_BROWSE_SORT : DEFAULT_QUERY_SORT;
}

// 页码规范化：负数/小数/非数字一律落到 >=1 的整数。
function normalizePage(raw: string | null): number {
  const n = Math.floor(Number(raw ?? "1"));
  return Math.max(1, Number.isFinite(n) ? n : 1);
}

export default function SearchClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [q, setQ] = useState(searchParams.get("q") ?? "");
  // 代码审查修复：从 URL 还原排序与页码（browse 模式会 router.replace 出这些参数，
  // 分享链接 / 刷新进入时此前硬编码回 changePct:desc / 第 1 页）
  const [sortParam, setSortParam] = useState<string | null>(searchParams.get("sort"));
  const [page, setPage] = useState<number>(() => normalizePage(searchParams.get("page")));

  const [results, setResults] = useState<Result[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searched, setSearched] = useState(false);

  // 浏览模式元信息（R14）
  const [browseTotal, setBrowseTotal] = useState(0);
  const [browsePages, setBrowsePages] = useState(1);
  // #22(b)／#25：陈旧说明——后端只在"早于昨日"时给，正常态这里是空数组（不出字）
  const [stale, setStale] = useState<StaleNote[]>([]);
  const [staleMore, setStaleMore] = useState(0);
  // #22(b) 乙：这一屏的**出处**（这批数最近一次落快照是什么时候、覆盖多少行）——
  // 它与上面那句"有些日子没刷新了"答的不是同一个问题，所以正常态也出字；
  // `null`＝这一类在库里没有行（hk 那一形），没有分母就不说话。
  const [snapshot, setSnapshot] = useState<{ asOf: string | null; covered: number; total: number } | null>(null);

  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const restoredRef = useRef(false);

  const query = q.trim();
  const browseMode = query === "";
  // 下拉框的 value 始终是当前模式下的有效排序；URL 非法值在下次同步 URL 时纠正。
  const sortSel = normalizedSort(sortParam, browseMode);

  // 挂载后（避开 hydration）：URL 无查询参数时恢复上次搜索现场，
  // 使"返回上一级"不会丢失搜索条件与结果
  useEffect(() => {
    if (restoredRef.current) return;
    restoredRef.current = true;
    if (!searchParams.get("q")) {
      const last = getLastSearch();
      if (last) {
        setQ(last.q);
        // URL 显式排序优先；只有 URL 没带 sort 时才恢复上次选择。
        if (!searchParams.get("sort") && last.sort) setSortParam(last.sort);
      }
    }
  }, [searchParams]);

  // 深链页码保留：这里不再挂载即 setPage(1)；排序在事件里主动回第 1 页。

  useEffect(() => {
    // ---------- 浏览模式（R14）：无关键词 → 全部基金列表 ----------
    if (browseMode) {
      const [sort, order] = sortSel.split(":");
      const controller = new AbortController();
      abortRef.current = controller;
      const isCurrent = () => !controller.signal.aborted && abortRef.current === controller;
      let redirecting = false;
      setLoading(true);
      setError(null);
      setSearched(true);
      fetch(
        `${FUND_SEARCH_API}?browse-sort=${sort}&order=${order}&page=${page}&pageSize=${PAGE_SIZE}`,
        { signal: controller.signal },
      )
        .then(async (res) => {
          const body = await res.json();
          if (!isCurrent()) return;
          if (!res.ok) throw new Error(body.error ?? res.statusText);
          const rawPages = Number(body.pages ?? 1);
          const totalPages = Number.isFinite(rawPages) && rawPages >= 1 ? Math.floor(rawPages) : 0;
          // 越界页码（或 pages<=0）：修正到有效页并重新请求，空列表不当作“无数据”。
          const targetPage = totalPages > 0 ? Math.min(page, totalPages) : 1;
          if (targetPage !== page) {
            redirecting = true;
            setPage(targetPage);
            router.replace(`/search?sort=${sortSel}&page=${targetPage}`);
            return;
          }
          setResults(onlyFunds((body.items ?? []) as Result[]));
          setBrowseTotal(body.total ?? 0);
          setBrowsePages(totalPages);
          setStale(Array.isArray(body.stale) ? (body.stale as StaleNote[]) : []);
          setStaleMore(Number(body.staleMore) || 0);
          setSnapshot(body.snapshot ?? null);
          router.replace(
            `/search?sort=${sortSel}&page=${page}`,
          );
        })
        .catch((e: Error) => {
          if (e.name !== "AbortError" && isCurrent()) setError(e.message);
        })
        .finally(() => {
          // 代码审查修复：仅当仍是最新请求时才收尾 loading，
          // 否则旧请求的 finally 会关掉新请求的骨架屏；越界重定向期间保持骨架。
          if (!redirecting && isCurrent()) setLoading(false);
        });
      return () => {
        controller.abort();
        if (abortRef.current === controller) abortRef.current = null;
      };
    }

    // ---------- 查询模式（P1 逻辑 + 可选排序） ----------
    if (!query) {
      setResults([]);
      setSearched(false);
      setError(null);
      return;
    }

    // 命中缓存：立即还原上次结果（返回上一级时不再空屏）
    const cachedRaw = getCachedSearch(query, FUND_TYPE, sortSel);
    const cachedFunds = cachedRaw ? onlyFunds(cachedRaw.results) : [];
    // 旧版本缓存可能带其他资产条目；只要混有非基金就按未命中重新取数。
    const cached = cachedRaw && cachedFunds.length === cachedRaw.results.length ? cachedRaw : null;
    if (cached) {
      setResults(cachedFunds);
      setSearched(true);
      setError(null);
      setLoading(false);
      if (cached.fresh) {
        return;
      }
    } else {
      setLoading(true);
    }

    // 防抖外创建 controller：旧请求被 cleanup abort 后的拒绝微任务仍会跑
    // finally，只有归属当前请求的响应/错误/收尾才能落地。
    const controller = new AbortController();
    abortRef.current = controller;
    const isCurrent = () => !controller.signal.aborted && abortRef.current === controller;
    setError(null);

    const timer = setTimeout(
      () => {
        const sortParam =
          sortSel === "changePct:desc"
            ? "&sort=changePct&order=desc"
            : sortSel === "changePct:asc"
              ? "&sort=changePct&order=asc"
              : sortSel === "name:asc"
                ? "&sort=name"
                : "";
        fetch(
          `${FUND_SEARCH_API}?q=${encodeURIComponent(query)}&limit=30${sortParam}`,
          { signal: controller.signal },
        )
          .then(async (res) => {
            const body = await res.json();
            if (!isCurrent()) return;
            if (!res.ok) throw new Error(body.error ?? res.statusText);
            const next = onlyFunds((body.results ?? []) as Result[]);
            setResults(next);
            setSearched(true);
            setCachedSearch(query, FUND_TYPE, sortSel, next);
            // 同步 URL，便于分享/刷新/返回时保留查询与排序
            router.replace(
              `/search?q=${encodeURIComponent(query)}&sort=${encodeURIComponent(sortSel)}`,
            );
          })
          .catch((e: Error) => {
            if (e.name !== "AbortError" && isCurrent()) setError(e.message);
          })
          .finally(() => {
            // 代码审查修复：仅当仍是最新请求时才收尾 loading，
            // 否则旧请求的 finally 会关掉新请求的骨架屏
            if (isCurrent()) setLoading(false);
          });
      },
      cached ? 0 : 250,
    );
    return () => {
      clearTimeout(timer);
      // CR4（P3）：清理时同步 abort 在途请求——此前只 clearTimeout，已发出的旧
      // fetch 要等下一个 timer 触发才被 abort，窗口内旧响应会瞬态 setResults。
      controller.abort();
      if (abortRef.current === controller) abortRef.current = null;
    };
  }, [q, sortSel, page, browseMode, query, router]);

  function openFund(r: Result) {
    if (r.type !== FUND_TYPE) return;
    const key = r.code;
    if (pendingKey) return; // 防重复点击
    setPendingKey(key);
    fetch("/api/search/click", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: query || `browse:${FUND_TYPE}`, type: FUND_TYPE, code: r.code }),
      keepalive: true,
    }).catch(() => {});
    // 智能搜索的结果只进入基金研究页，不再经过通用产品详情页。
    router.push(`/funds/${encodeURIComponent(r.code)}`);
    // 兜底：导航异常时 2s 后恢复可点击
    setTimeout(() => setPendingKey(null), 2000);
  }

  const sortOptions = SORT_OPTIONS.filter((o) =>
    browseMode ? o.browse : o.query,
  );

  return (
    <div>
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="搜索基金名称 / 代码 / 拼音 / 首字母，如：易方达蓝筹、005827、yfdlc；留空可浏览全部基金"
        className="w-full rounded-lg border border-line bg-white px-4 py-3 text-sm outline-none focus:border-brand"
      />

      <div className="mt-4 flex items-center justify-between">
        <p className="text-xs text-muted/80" data-testid="result-meta">
          {browseMode
            ? searched && !loading
              ? `共 ${browseTotal} 条`
              : ""
            : searched && !loading
              ? `${results.length} 条结果`
              : ""}
        </p>
        <label className="flex items-center gap-2 text-xs text-muted">
          排序
          <select
            value={sortSel}
            onChange={(e) => {
              setSortParam(e.target.value);
              setPage(1);
            }}
            className="rounded border border-line bg-white px-2 py-1 text-xs"
          >
            {sortOptions.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* #22(b)／#25 陈旧可见性 ＋ CR9-57 价格缺口 ＋ W4 四态（文案见 `STALE_PHRASE`，
          主人 10-03 定"上屏＋人性化"、10-04 再定"柔和一档"）：后端只在有问题时给说明 ⇒
          **正常态这一段整体不渲染**，因为那时这句话零信息量。设计语言沿用 CR8-1「产出说明」：
          小字、一批最多两条、按成因分类。
          W4：`failed`／`unavailable` 用更醒目的色——它们是"现在看到的是历史数据"，
          与"有些日子没换"不是同一档；`degraded` 仍用柔和的 amber（数据是当日的）。 */}
      {browseMode && stale.length > 0 && (
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1" data-testid="stale-notes">
          {stale.map((n) => (
            <span
              key={`${n.type}:${n.kind}`}
              className={`text-[11px] ${
                n.kind === "failed" || n.kind === "unavailable"
                  ? "font-medium text-red-700"
                  : "text-amber-700"
              }`}
              data-stale-kind={n.kind}
            >
              {STALE_PHRASE[n.kind](TYPE_LABEL[n.type] ?? n.type, n)}
            </span>
          ))}
          {/* 超过展示上限的：说"还有几条"，不静默丢掉（R16「看不见的降级」同族）。
              措辞刻意不说"未更新"——三种成因里 `pending` 不是陈旧，混着报会把人引向错的解释。 */}
          {staleMore > 0 && (
            <span className="text-[11px] text-amber-700">还有 {staleMore} 条提醒没显示</span>
          )}
        </div>
      )}

      {/* #22(b) 乙＝这批数的**出处**（主人 10-16 定档乙）。与上面那句的分工：那句答"旧不旧"、
          只在有问题时出；这句答"截至什么时候、覆盖多少条"，正常态也出——10-16 的实测形态就是
          库里全是昨天的快照而屏上一句出处都没有。`null`＝该类在库里没有行（hk）＝没有分母，不说话。 */}
      {browseMode && snapshot && (
        <div className="mt-1 text-[11px] text-muted" data-testid="snapshot-asof">
          这批数据的快照截至{" "}
          {snapshot.asOf ? beijingStamp(new Date(snapshot.asOf)).slice(5) : "还没有过一次"}
          （覆盖 {snapshot.covered.toLocaleString()}／{snapshot.total.toLocaleString()} 条）
        </div>
      )}

      <div className="mt-3">
        {loading && <ResultListSkeleton rows={6} />}
        {error && <p className="text-sm text-red-500">{error}</p>}

        {/* 越界页在重取期间保持 loading；当前页确实为空（含 pages=0/1 与查询无结果）才提示无数据。 */}
        {!loading && !error && searched && results.length === 0 && (
          <p className="text-sm text-muted/80">
            {browseMode ? (
              "暂无可浏览的基金数据（可能未同步或数据源不可达）。"
            ) : (
              <>
                没有匹配的基金。数据是否已同步？可先执行
                <code className="mx-1 rounded bg-page px-1.5 py-0.5">
                  curl -X POST http://localhost:3000/api/sync
                </code>
              </>
            )}
          </p>
        )}

        {!loading && results.length > 0 && (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-white">
          {results.map((r) => (
            <li key={r.code}>
              <button
                onClick={() => openFund(r)}
                className="flex w-full items-center justify-between gap-4 px-4 py-3 text-left hover:bg-page"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate font-medium">{r.name}</span>
                    <span className="shrink-0 text-xs text-muted/80">{r.code}</span>
                    <span className="shrink-0 rounded bg-page px-1.5 py-0.5 text-[11px] text-muted">
                      {TYPE_LABEL[r.type] ?? r.type}
                      {r.exchange ? ` · ${r.exchange}` : ""}
                    </span>
                  </div>
                  {r.tags.length > 0 && (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {r.tags.slice(0, 3).map((t) => (
                        <span
                          key={t}
                          className="rounded bg-brand-soft px-1.5 py-0.5 text-[11px] text-brand"
                        >
                          {t}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <div className="shrink-0 text-right">
                  {pendingKey === r.code ? (
                    <span className="text-xs text-brand">打开中…</span>
                  ) : r.price != null ? (
                    <>
                      <div className="tabular-nums">
                        {/* CR7-4/B2c：非 CNY 品种带币种单位 */}
                        {priceWithCurrency(r.price.toFixed(priceDecimals(r.type)), r.currency)}
                      </div>
                      {r.changePct != null && (
                        <div
                          className={`text-xs tabular-nums ${
                            r.changePct >= 0 ? "text-red-600" : "text-green-600"
                          }`}
                        >
                          {r.changePct >= 0 ? "+" : ""}
                          {r.changePct.toFixed(2)}%
                        </div>
                      )}
                    </>
                  ) : (
                    <span className="text-xs text-muted/60">--</span>
                  )}
                </div>
              </button>
            </li>
          ))}
        </ul>
        )}

        {/* 浏览模式分页（R14） */}
        {browseMode && !loading && browsePages > 1 && (
          <div className="mt-4 flex items-center justify-center gap-4 text-sm">
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1}
              className="rounded border border-line px-3 py-1 text-xs disabled:opacity-40 hover:bg-page"
            >
              上一页
            </button>
            <span className="text-xs text-muted">
              第 {page} / {browsePages} 页 · 共 {browseTotal} 条
            </span>
            <button
              onClick={() => setPage((p) => Math.min(browsePages, p + 1))}
              disabled={page >= browsePages}
              className="rounded border border-line px-3 py-1 text-xs disabled:opacity-40 hover:bg-page"
            >
              下一页
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
