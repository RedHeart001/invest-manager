import { notFound } from "next/navigation";
import type { EChartsOption } from "echarts";

import EChart from "@/app/components/EChart";
import PageBack from "@/app/components/PageBack";
import WatchButton from "@/app/components/WatchButton";
import ProductCharts from "./ProductCharts";
import RealtimeStrip from "./RealtimeStrip";
import ResearchPanel from "./ResearchPanel";
import { QUOTE_TIMEOUT_MS, dsGet, type Quote } from "@/lib/data-service";
import { priceDecimals, priceWithCurrency } from "@/lib/currency";
import { fetchEvents, narrowByDates, pickEventDates } from "@/lib/events";
import { buildIndustryView, type FundReportResp } from "@/lib/fund-industry";
import { buildHoldingsView, type FundHoldingsResp } from "@/lib/fund-holdings";
import {
  getFreshKlineRange,
  getFreshKlineSnapshot,
  isoAddDays,
  normalizeRange,
  todayIso,
  type Candle,
  type KlineResult,
} from "@/lib/kline";
import { quoteClockText } from "@/lib/market-clock";
import { computePePercentile } from "@/lib/metrics";
import { buildProfile, isExchangeTradedFund, type QuoteEnriched } from "@/lib/profile";
import { prisma } from "@/lib/prisma";
import { parseTags } from "@/lib/score";
// R18（2026-11-01）：类名表抽到 `lib/type-label.ts` 单一来源
// （此前本文件与搜索页各硬写一份逐字相同的表）。
import { TYPE_LABEL } from "@/lib/type-label";

function fmtVolume(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return "--";
  if (Math.abs(v) >= 1e8) return `${(v / 1e8).toFixed(2)} 亿`;
  if (Math.abs(v) >= 1e4) return `${(v / 1e4).toFixed(2)} 万`;
  return v.toFixed(0);
}

function fmtPrice(v: number | null | undefined, decimals: number): string {
  if (v == null || !Number.isFinite(v)) return "--";
  return v.toFixed(decimals);
}

type YieldResp = {
  degraded: boolean;
  note: string | null;
  curve: { date: string; values: Record<string, number> }[];
  source?: string;
};

export default async function ProductPage({
  params,
}: {
  params: Promise<{ type: string; code: string }>;
}) {
  const { type, code } = await params;

  const product = await prisma.product.findUnique({
    where: { type_code: { type, code } },
  });
  if (!product) notFound();
  const tags = parseTags(product.tags);

  // ② 现状区：实时行情（含 P2 扩展字段，失败优雅降级）
  // 代码审查修复（性能）：五路独立取数此前**串行 await**，各 15~45s 超时会在
  // TTFB 上叠加；改为并行发起、各自保留降级处理（R10 语义不变）。
  // #63（2026-10-12）：quote 这一路从写死 15s 改成 `QUOTE_TIMEOUT_MS`（30s），
  // 与 BFF `/api/quote` 及全站 dsGet 口径统一——ds 一条 stock 行情最坏耗时
  // 是 acquire 20s + 多 host 重试，15s 会误掐成「未及时响应」。
  const otcFund = type === "fund" && !isExchangeTradedFund(code);
  const valueDecimals = priceDecimals(type);
  const valueLabel = otcFund ? "单位净值" : "价格";
  const range = normalizeRange(null, null);
  const rangeOk = "start" in range;

  // R20：PE 分位要近 3 年日线。仅 stock（基金/债券无 PE 口径）。
  // P1-1（2026-12-17）：详情页走 fresh 取数——stock 的图表与 PE 共用一次
  // getFreshKlineSnapshot（暖缓存 1 发 3 年宽刷新；冷缓存宽窄并行 2 发）；
  // 非 stock 只有图表腿，走 getFreshKlineRange（单窄窗口）。
  const peRange = type === "stock" ? { start: isoAddDays(todayIso(), -1095), end: todayIso() } : null;

  const chartPromise: Promise<{ kline: KlineResult; peCandles: Candle[] }> = rangeOk
    ? type === "stock" && peRange
      ? getFreshKlineSnapshot(type, code, range.start, range.end, peRange.start, peRange.end)
      : getFreshKlineRange(type, code, range.start, range.end).then((kline) => ({
          kline,
          peCandles: [] as Candle[],
        }))
    : Promise.reject(new Error("非法区间"));

  const [quoteRes, klineRes, eventsRes, holdingsRes, yieldRes, fundReportRes] = await Promise.allSettled([
    dsGet<Quote>("/quote", { type, code }, QUOTE_TIMEOUT_MS),
    chartPromise,
    fetchEvents(type, code),
    otcFund ? dsGet<FundHoldingsResp>("/fund/holdings", { code }, 30_000) : Promise.resolve(null),
    type === "bond"
      ? dsGet<YieldResp>("/bond/yieldcurve", { days: "90" }, 30_000)
      : Promise.resolve(null),
    // #65 刀 B（CR9-98）：行业配置上屏。与持仓同一个条件（只有**场外**基金有这份披露），
    // 且与持仓同一枚 `Promise.allSettled` ⇒ 它超时/失败不会把整页带崩（R10 同口径）。
    // 代价按 10-12 23:2x 那次读码更正过：一条 `/fund/report`＝**2–3 发**（公告 1 发＋行业配置
    // 按年份 1–2 发，provider 侧内存缓存 6h），走的是东财桶（`_em_ak_request`）不是 CR9-97 那枚新闸。
    otcFund ? dsGet<FundReportResp>("/fund/report", { code }, 30_000) : Promise.resolve(null),
  ]);

  let quote: Quote | null = null;
  let quoteError: string | null = null;
  if (quoteRes.status === "fulfilled") {
    quote = quoteRes.value;
  } else {
    quoteError = quoteRes.reason instanceof Error ? quoteRes.reason.message : "行情获取失败";
  }

  let kline: KlineResult | null = null;
  let peHistory: Candle[] = [];
  let klineError: string | null = null;
  if (klineRes.status === "fulfilled") {
    kline = klineRes.value.kline;
    peHistory = klineRes.value.peCandles;
  } else if (rangeOk) {
    klineError = klineRes.reason instanceof Error ? klineRes.reason.message : "K线获取失败";
  }
  const emptyKline: KlineResult = {
    type,
    code,
    interval: "1d",
    valueOnly: false,
    flatOhlc: false,
    source: "--",
    candles: [],
    phases: [],
    cachedDays: 0,
    fetchedDays: 0,
    note: klineError,
  };
  const effectiveKline = kline ?? emptyKline;
  // P3-3：直接复用取数层已算好的 phases，不在页面重复 detectPhases。
  const phases = kline ? kline.phases : [];

  // 事件标注（R11 轻量归因）
  // CR-10：只保留"阶段转折点 + 大波动日"的事件（此前全量按日期返回）。
  // 收窄由下方 pickEventDates+narrowByDates 完成；无 K 线时保持全量（降级路径）。
  const rawEvents =
    eventsRes.status === "fulfilled"
      ? eventsRes.value
      : { byDate: {}, note: eventsRes.reason instanceof Error ? eventsRes.reason.message : "事件获取失败", degraded: true };
  const events: typeof rawEvents =
    effectiveKline.candles.length > 1
      ? {
          ...rawEvents,
          byDate: narrowByDates(
            rawEvents.byDate,
            pickEventDates(
              effectiveKline.candles.map((c) => ({ date: c.date, close: c.close })),
              phases.map((p) => p.endDate),
            ),
          ),
        }
      : rawEvents;

  // ⑤ 明细区按类型槽位
  let holdings: FundHoldingsResp | null = null;
  let holdingsError: string | null = null;
  if (otcFund) {
    if (holdingsRes.status === "fulfilled") {
      holdings = holdingsRes.value;
    } else {
      holdingsError = holdingsRes.reason instanceof Error ? holdingsRes.reason.message : "持仓获取失败";
    }
  }
  // CR10-56：持仓也走三态纯函数——「两年明确答空」与「这一轮取不到」在响应里都是
  // `holdings: []`，只有 degraded/note 能分开；混说一句就会把结构性空态标成 amber「不可用」。
  const holdingsView = buildHoldingsView(holdings, holdingsError);
  let yieldData: YieldResp | null = null;
  if (type === "bond") {
    if (yieldRes.status === "fulfilled" && yieldRes.value) {
      yieldData = yieldRes.value;
    } else {
      yieldData = { degraded: true, note: "收益率曲线获取失败", curve: [] };
    }
  }
  // #65 刀 B：三态由纯函数判（`lib/fund-industry.ts`）——"上游说没披露"与"这一轮取不到"
  // 在 ds 响应里同形（`industry: null`），混说一句就是谎报。
  let fundReport: FundReportResp | null = null;
  let fundReportError: string | null = null;
  if (otcFund) {
    if (fundReportRes.status === "fulfilled" && fundReportRes.value) {
      fundReport = fundReportRes.value;
    } else if (fundReportRes.status === "rejected") {
      fundReportError =
        fundReportRes.reason instanceof Error ? fundReportRes.reason.message : "行业配置获取失败";
    }
  }
  const industry = buildIndustryView(fundReport, fundReportError);

  const profile = buildProfile(
    { type, name: product.name, code, exchange: product.exchange, tags },
    (quote as QuoteEnriched | null) ?? null,
  );

  // R20：PE 分位（近似）。peTtm≤0（亏损）/缺现价/有效 bar<120 ⇒ null ⇒ 槽位与说明都不出现（C4）
  const peView = computePePercentile(quote?.peTtm, quote?.price, peHistory);

  // 指标卡：区间高低（来自初始 3M K线）+ 行情扩展字段
  const closes = effectiveKline.candles;
  const rangeHigh = closes.length ? Math.max(...closes.map((c) => c.high)) : null;
  const rangeLow = closes.length ? Math.min(...closes.map((c) => c.low)) : null;

  const stats: { label: string; value: string }[] = [];
  // CR9-6：指标卡与现价同口径带币种（CNY/缺失时 priceWithCurrency 原样返回，与 09-24 拍板一致）
  const cur = quote?.currency ?? null;
  const priceStat = (label: string, v: number | null | undefined) =>
    stats.push({ label, value: priceWithCurrency(fmtPrice(v as number, valueDecimals), cur) });
  if (quote?.open != null) priceStat("今开", quote.open);
  if (quote?.prevClose != null) priceStat("昨收", quote.prevClose);
  if (quote?.high != null) priceStat("今日最高", quote.high);
  if (quote?.low != null) priceStat("今日最低", quote.low);
  if (rangeHigh != null) priceStat("区间最高(近3月)", rangeHigh);
  if (rangeLow != null) priceStat("区间最低(近3月)", rangeLow);
  if (quote?.volume != null) stats.push({ label: "成交量", value: fmtVolume(quote.volume) });
  if (quote?.turnover != null) stats.push({ label: "换手率", value: `${quote.turnover.toFixed(2)}%` });
  if (quote?.marketCap != null) {
    stats.push({
      label: "总市值",
      value: quote.marketCap >= 1e12 ? `${(quote.marketCap / 1e12).toFixed(2)} 万亿` : `${(quote.marketCap / 1e8).toFixed(0)} 亿`,
    });
  }
  if (quote?.peTtm != null) stats.push({ label: "PE(TTM)", value: quote.peTtm.toFixed(2) });
  if (peView) stats.push({ label: `PE分位(${peView.windowLabel}·近似)`, value: `${peView.percentile}%` });
  if (quote?.pb != null) stats.push({ label: "市净率", value: quote.pb.toFixed(2) });
  if (quote?.marketCapRank != null) stats.push({ label: "市值排名", value: `#${quote.marketCapRank}` });

  // 明细区图表 option（SSR 构建，客户端渲染）
  const pieOption: EChartsOption | null = holdingsView.state === "ok"
    ? {
        tooltip: { trigger: "item", formatter: "{b}: {d}%" },
        legend: {
          orient: "vertical" as const,
          right: 0,
          top: "middle" as const,
          textStyle: { fontSize: 10 },
        },
        series: [
          {
            type: "pie" as const,
            radius: ["32%", "62%"],
            center: ["36%", "50%"],
            data: holdingsView.holdings.map((h) => ({ name: h.name, value: h.weight ?? 0 })),
            label: { show: false },
          },
        ],
      }
    : null;

  const yieldOption: EChartsOption | null = yieldData?.curve?.length
    ? (() => {
        const dates = yieldData.curve.map((c) => c.date);
        const tenors = ["3月", "6月", "1年", "2年", "3年", "5年", "7年", "10年", "30年"].filter(
          (t) => yieldData!.curve.some((c) => c.values[t] != null),
        );
        return {
          tooltip: { trigger: "axis" },
          legend: { top: 0, textStyle: { fontSize: 10 } },
          xAxis: { type: "category" as const, data: dates, axisLabel: { fontSize: 10 } },
          yAxis: { type: "value" as const, axisLabel: { formatter: "{value}%" } },
          series: tenors.map((t) => ({
            name: t,
            type: "line" as const,
            showSymbol: false,
            data: yieldData!.curve.map((c) => c.values[t] ?? null),
          })),
        };
      })()
    : null;

  const tableRows = [...closes].slice(-15).reverse();
  const changePct = quote?.changePct ?? null;
  // #58：时间戳是**那个市场的本地墙上时间**（上游原样透传、`_ts_iso` 只归一形态不换钟），
  // 屏上必须点名是哪个钟——否则一条正确的数会被读成「过期一天」（主人 10-09 报 F 那一格的原话）。
  const quoteClock = quote ? quoteClockText(type, quote.timestamp) : null;

  return (
    <main className="mx-auto max-w-5xl px-6 py-8">
      {/* CR8-5：删面包屑——产品详情页没有固定父级，中间那级「搜索」是硬编码的谎报
          （从首页热点点进来也显示「搜索」）。
          CR8-6：删完它是页内唯一回指缺口，故补「← 返回」（客户端组件；URL 没带 from
          时不假装能回退，直接 push 推导目标——见 lib/provenance.ts 的 planBack）。 */}
      <PageBack />

      {/* ① 身份区 */}
      <section className="mt-4">
        <div className="flex flex-wrap items-baseline gap-3">
          <h1 className="text-2xl font-bold tracking-tight">{product.name}</h1>
          <span className="text-zinc-400">{product.code}</span>
          <span className="rounded bg-zinc-100 px-2 py-0.5 text-xs text-zinc-500">
            {TYPE_LABEL[type] ?? type}
            {product.exchange ? ` · ${product.exchange}` : ""}
          </span>
          {/* G5：自选入口（Watchlist 加权来源） */}
          <span className="ml-auto">
            <WatchButton type={type} code={code} name={product.name} />
          </span>
        </div>
        {tags.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1">
            {tags.map((t) => (
              <span
                key={t}
                className="rounded bg-blue-50 px-2 py-0.5 text-xs text-blue-600"
              >
                {t}
              </span>
            ))}
          </div>
        )}
        <p className="mt-2 text-sm text-zinc-600" data-testid="profile">
          {profile}
        </p>
      </section>

      {/* ② 现状区 */}
      <section className="mt-5 rounded-xl border border-zinc-200 bg-white p-5">
        {quote ? (
          <>
            <div className="flex flex-wrap items-baseline gap-4">
              <span className="text-4xl font-bold tabular-nums">
                {/* CR7-4/B2c：非 CNY 报价带币种单位（HKD→港币 / USD→美元） */}
                {priceWithCurrency(fmtPrice(quote.price, valueDecimals), quote.currency)}
              </span>
              {changePct != null && (
                <span
                  className={`text-base font-medium ${
                    changePct >= 0 ? "text-red-600" : "text-green-600"
                  }`}
                >
                  {changePct >= 0 ? "+" : ""}
                  {changePct.toFixed(2)}%
                </span>
              )}
              <span className="ml-auto text-xs text-zinc-400">
                来源：{quote.source}
                {quoteClock ? ` · ${quoteClock}` : ""}
              </span>
            </div>
            {stats.length > 0 && (
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
                {stats.map((s) => (
                  <div key={s.label} className="rounded-lg bg-zinc-50 px-3 py-2">
                    <p className="text-xs text-zinc-400">{s.label}</p>
                    <p className="mt-0.5 text-sm font-medium tabular-nums text-zinc-800">
                      {s.value}
                    </p>
                  </div>
                ))}
              </div>
            )}
            {peView && (
              <p className="mt-2 text-xs text-zinc-400">
                PE分位为近似口径：假设盈利（TTM）不变，按价格历史分位折算（{peView.from} ~ {peView.to}，实得 {peView.bars} 根日线）；财报季盈利变动时会失真，仅供参考。
              </p>
            )}
          </>
        ) : (
          <p className="text-sm text-zinc-400">
            暂无实时行情{quoteError ? `（${quoteError}）` : ""}
          </p>
        )}
      </section>

      {/* 当日实时行情条（CR9-92＝OPT-3 第一批 1a）：`docs/PLAN.md:170` 要的那一块，
          位置＝第 2、3 区之间（六区→七区见 `:178`）。它自己按规则①决定整块出不出现，
          所以这里没有分支——留个空盒子就等于给"点了看到别的数据"开门。
          ⚠️ 这个文件注释里的 ①–⑥ 是**页内位置标签**，不是 PLAN 的七区编号，别混引。 */}
      <RealtimeStrip
        key={`realtime:${type}:${code}`}
        type={type}
        code={code}
        valueDecimals={valueDecimals}
      />

      {/* ③④ 主图区 + 变化解读区 */}
      {kline ? (
        <ProductCharts
          key={`charts:${type}:${code}`}
          type={type}
          code={code}
          initialKline={effectiveKline}
          initialPhases={phases}
          events={events}
          valueDecimals={valueDecimals}
          valueLabel={valueLabel}
        />
      ) : (
        <section className="mt-6 rounded-xl border border-dashed border-zinc-300 bg-white/50 p-8 text-center">
          <p className="text-sm text-zinc-500">
            图表数据不可用{klineError ? `（${klineError}）` : ""}
          </p>
          <p className="mt-1 text-xs text-zinc-400">
            该品种数据源暂不可达，已按 R12/R13 策略降级展示，不影响其余功能。
          </p>
        </section>
      )}

      {/* ⑤ 明细区（长页全展开，不折叠） */}
      <section className="mt-6 space-y-4">
        <h2 className="text-sm font-medium text-zinc-800">明细数据</h2>

        {tableRows.length > 0 && (
          <div className="rounded-xl border border-zinc-200 bg-white p-4">
            <h3 className="text-xs font-medium text-zinc-500">
              {/* #57 乙：曲线的末点以前只在日期轴上能看出来，页面一个字不说（`DCM` 那一形＝画到六年前）。
                  这里只说"画到哪天为止"——不判断这只还活着没有（那是可投资性，归主人）。
                  末点＝`tableRows[0]`：这份列表来自 `klineDaily.findMany({orderBy:{date:"asc"}})`（lib/kline.ts:369），
                  而 `tableRows` 是它 `slice(-15).reverse()` ⇒ 第一行就是最新的一根，与「最近 N 条」同源同向。 */}
              日线数据（最近 {tableRows.length} 条，画到 {tableRows[0]?.date ?? "-"} / 来源：{effectiveKline.source}
              {/* CR9-6：币种在表头标一次即可，15 行×4 列逐格追加只会变噪声 */}
              {cur && cur !== "CNY" ? ` / 币种：${cur}` : ""}）
            </h3>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full min-w-[520px] text-left text-xs">
                <thead>
                  <tr className="text-zinc-400">
                    <th className="py-1.5 pr-3 font-normal">日期</th>
                    <th className="py-1.5 pr-3 font-normal">开</th>
                    <th className="py-1.5 pr-3 font-normal">高</th>
                    <th className="py-1.5 pr-3 font-normal">低</th>
                    <th className="py-1.5 pr-3 font-normal">收</th>
                    <th className="py-1.5 font-normal">成交量</th>
                  </tr>
                </thead>
                <tbody>
                  {tableRows.map((c) => (
                    <tr key={c.date} className="border-t border-zinc-100 tabular-nums">
                      <td className="py-1.5 pr-3 text-zinc-700">{c.date}</td>
                      <td className="py-1.5 pr-3 text-zinc-600">{fmtPrice(c.open, valueDecimals)}</td>
                      <td className="py-1.5 pr-3 text-zinc-600">{fmtPrice(c.high, valueDecimals)}</td>
                      <td className="py-1.5 pr-3 text-zinc-600">{fmtPrice(c.low, valueDecimals)}</td>
                      <td className="py-1.5 pr-3 font-medium text-zinc-800">{fmtPrice(c.close, valueDecimals)}</td>
                      <td className="py-1.5 text-zinc-500">{fmtVolume(c.volume)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {otcFund && (
          <div className="rounded-xl border border-zinc-200 bg-white p-4">
            <h3 className="text-xs font-medium text-zinc-500">
              资产配置 · 重仓持股
              {holdingsView.state === "ok" && holdingsView.quarter
                ? `（${holdingsView.quarter}）`
                : ""}
              {holdingsView.state === "ok" && holdingsView.source
                ? ` · 来源：${holdingsView.source}`
                : ""}
            </h3>
            {holdingsView.state === "ok" ? (
              <div className="mt-2 grid grid-cols-1 gap-4 lg:grid-cols-2">
                <EChart option={pieOption!} height={260} />
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="text-zinc-400">
                      <th className="py-1.5 pr-3 font-normal">股票</th>
                      <th className="py-1.5 pr-3 font-normal">代码</th>
                      <th className="py-1.5 font-normal">占净值比例</th>
                    </tr>
                  </thead>
                  <tbody>
                    {holdingsView.holdings.map((h) => (
                      <tr key={h.code} className="border-t border-zinc-100 tabular-nums">
                        <td className="py-1.5 pr-3 text-zinc-700">{h.name}</td>
                        <td className="py-1.5 pr-3 text-zinc-500">{h.code}</td>
                        <td className="py-1.5 text-zinc-700">
                          {h.weight != null ? `${h.weight.toFixed(2)}%` : "--"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : holdingsView.state === "empty" ? (
              <p className="mt-2 text-xs text-zinc-500">{holdingsView.text}</p>
            ) : (
              <p className="mt-2 text-xs text-amber-600">持仓数据不可用（{holdingsView.text}）</p>
            )}
          </div>
        )}

        {/* #65 刀 B（CR9-98）：行业配置上屏。措辞沿用 `lib/tools.ts:390-394` 已有的那两句
            （「行业配置截至 X」／「行业配置未披露」），一列宽度与上面的重仓持股表同形。
            三态各自有自己的出口：有数⇒表；上游说没披露⇒一句陈述；这一轮取不到⇒照持仓区
            那一格的写法说"不可用（原因）"——不把后者说成前者。 */}
        {otcFund && (
          <div className="rounded-xl border border-zinc-200 bg-white p-4">
            <h3 className="text-xs font-medium text-zinc-500">
              {industry.state === "ok" && industry.asOf ? `行业配置截至 ${industry.asOf}` : "行业配置"}
              {industry.state === "ok" && industry.source ? ` · 来源：${industry.source}` : ""}
            </h3>
            {industry.state === "ok" ? (
              <table className="mt-2 w-full text-left text-xs">
                <thead>
                  <tr className="text-zinc-400">
                    <th className="py-1.5 pr-3 font-normal">行业类别</th>
                    <th className="py-1.5 font-normal">占净值比例</th>
                  </tr>
                </thead>
                <tbody>
                  {industry.items.map((it) => (
                    <tr key={it.name} className="border-t border-zinc-100 tabular-nums">
                      <td className="py-1.5 pr-3 text-zinc-700">{it.name}</td>
                      <td className="py-1.5 text-zinc-700">
                        {it.weight != null ? `${Number(it.weight).toFixed(2)}%` : "--"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : industry.state === "undisclosed" ? (
              <p className="mt-2 text-xs text-zinc-500">{industry.text}</p>
            ) : (
              <p className="mt-2 text-xs text-amber-600">行业配置不可用（{industry.text}）</p>
            )}
          </div>
        )}

        {type === "bond" && (
          <div className="rounded-xl border border-zinc-200 bg-white p-4">
            <h3 className="text-xs font-medium text-zinc-500">
              国债收益率曲线（近 90 交易日）
              {yieldData?.source ? ` · 来源：${yieldData.source}` : ""}
            </h3>
            {yieldOption ? (
              <div className="mt-2">
                <EChart option={yieldOption} height={280} />
              </div>
            ) : (
              <p className="mt-2 text-xs text-amber-600">
                收益率曲线不可用（{yieldData?.note ?? "数据源缺失"}）
              </p>
            )}
          </div>
        )}
      </section>

      {/* ⑥ 深度分析入口（P5 / M5：多角色研报，与聊天 L2 工具同一链路） */}
      {/* 换标的时靠 key 强制重挂载；前缀是必需的——这两枚是同一个 <main> 的兄弟，
          key 字面相同会被 React 判成重复（`lib/jsx-key-guard.test.ts` 的 R1 就是钉这件事）。 */}
      <ResearchPanel key={`research:${type}:${code}`} type={type} code={code} name={product.name} />

      <p className="mt-8 text-xs text-zinc-400">
        行情数据来自免费源，可能有延迟；阶段划分与事件标注仅代表时间上的相关性，可能相关而非因果；
        仅供参考，不构成投资建议。
      </p>
    </main>
  );
}
