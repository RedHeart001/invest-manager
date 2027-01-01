"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";

import type { FundEvaluationView } from "@/lib/fund-evaluation";
import {
  FUND_METHODOLOGY_VERSION,
  freshnessOf,
  peerNote,
  suitabilityHeadline,
  type FundAssessmentStatus,
  type FundDisclosure,
  type FundPerformance,
  type FundSuitability,
  type FundWindow,
} from "@/lib/fund-facts";
import type { FundPositionView } from "@/lib/fund-portfolio";
import FundPositionPanel from "./FundPositionPanel";
import WatchButton from "./WatchButton";

type Props = {
  code: string;
  initialView: FundEvaluationView | null;
  latestSnapshotId?: string | null;
  latestSnapshotState?: "ok" | "missing" | "error";
  positions: FundPositionView[];
  snapshotError?: string | null;
  positionsError?: string | null;
  initialWatched?: boolean | null;
};

const CARD = "rounded-2xl border border-line bg-white shadow-sm";
const SECTION = CARD + " scroll-mt-28 p-5 sm:p-6";
const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2";

const STATUS_LABEL: Record<FundAssessmentStatus, string> = {
  ok: "资料可用",
  partial: "资料部分可用",
  insufficient: "数据不足，暂不能评估",
};

const STATUS_HELP: Record<FundAssessmentStatus, string> = {
  ok: "公开资料满足当前评估口径，可以作为后续对照的依据。",
  partial: "关键资料已取得，但仍有必须说明的局限，不能把它当成完整结论。",
  insufficient: "公开资料不足，当前不能给出适配判断。",
};

const ASSESSMENT_STYLE: Record<FundAssessmentStatus, string> = {
  ok: "border-emerald-200 bg-emerald-50 text-emerald-800",
  partial: "border-amber-200 bg-amber-50 text-amber-900",
  insufficient: "border-red-200 bg-red-50 text-red-800",
};

const SUIT_SHORT: Record<FundSuitability["status"], string> = {
  insufficient_data: "数据不足，暂不能判断",
  needs_information: "还需补充信息",
  not_suitable: "当前条件不适配",
  can_discuss_conditions: "可结合条件讨论",
};

const SUIT_STYLE: Record<FundSuitability["status"], string> = {
  insufficient_data: "border-red-200 bg-red-50 text-red-800",
  needs_information: "border-amber-200 bg-amber-50 text-amber-900",
  not_suitable: "border-red-200 bg-red-50 text-red-800",
  can_discuss_conditions: "border-sky-200 bg-sky-50 text-sky-900",
};

const MISSING_LABEL: Record<string, string> = {
  investmentHorizon: "投资期限",
  riskTolerance: "风险承受能力",
  maxDrawdownPct: "可接受最大回撤",
  holdings: "已确认的基金持仓",
  profile: "个人档案（本次读取失败）",
};

const HORIZON_LABEL: Record<string, string> = { short_term: "短期", medium_term: "中期", long_term: "长期" };
const RISK_LABEL: Record<string, string> = { conservative: "稳健／低风险", balanced: "平衡／中等风险", aggressive: "进取／较高风险" };

function formatPct(v: number | null | undefined, signed = true): string | null {
  if (v == null || !Number.isFinite(v)) return null;
  return (signed && v >= 0 ? "+" : "") + v.toFixed(2) + "%";
}

function pct(v: number | null | undefined, signed = true): string {
  return formatPct(v, signed) ?? "暂不可用";
}

function fee(v: number | null | undefined): string {
  return v == null || !Number.isFinite(v) ? "未披露" : v.toFixed(2) + "%";
}

function dateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", dateStyle: "medium", timeStyle: "short" }).format(d);
}

function safeHttpUrl(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

function performanceBasisLabel(basis: string): string {
  return basis === "dividend_reinvested_nav_growth" ? "按分红再投资后的净值增长计算" : basis;
}

/** 旧版取数会把同一年多个报告期混进一个 asOf；这种快照不能按单期占比展示。 */
function hasDuplicateIndustryNames(items: { name: string }[]): boolean {
  const seen = new Set<string>();
  for (const it of items) {
    if (seen.has(it.name)) return true;
    seen.add(it.name);
  }
  return false;
}

function missingLabels(view: FundEvaluationView): string[] {
  return [...new Set(view.suitability.missing)].map((m) => MISSING_LABEL[m] ?? m);
}

function drawdownSub(w: FundWindow): string | undefined {
  const parts: string[] = [];
  if (w.drawdownPeakDate || w.drawdownTroughDate) parts.push("峰 " + (w.drawdownPeakDate ?? "未披露") + " → 谷 " + (w.drawdownTroughDate ?? "未披露"));
  if (w.recoveryDays != null) parts.push("修复 " + w.recoveryDays + " 天" + (w.recoveryDate ? "（" + w.recoveryDate + "）" : ""));
  else parts.push("修复 暂不可用");
  return parts.length > 0 ? parts.join("；") : undefined;
}

function SectionHeading({ title, lead, right }: { title: string; lead?: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-lg font-semibold tracking-tight text-ink">{title}</h2>
        {lead ? <p className="mt-1 max-w-3xl text-sm leading-6 text-muted">{lead}</p> : null}
      </div>
      {right ? <div className="shrink-0">{right}</div> : null}
    </div>
  );
}

function FactItem({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-1 break-words text-sm leading-6 text-ink">{value}</dd>
    </div>
  );
}

function Metric({ label, value, sub, large = false }: { label: string; value: string | null; sub?: ReactNode; large?: boolean }) {
  const valueClass = value == null
    ? "text-base font-medium text-muted"
    : large
      ? "text-2xl font-semibold text-ink sm:text-3xl"
      : "text-lg font-semibold text-ink";
  return (
    <div className="rounded-xl border border-line bg-page/50 px-4 py-3">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className={"mt-1 tabular-nums tracking-tight " + valueClass}>{value ?? "暂不可用"}</dd>
      {sub ? <p className="mt-1 text-xs leading-5 text-muted">{sub}</p> : null}
    </div>
  );
}

function WindowSelector({ windows, activeKey, onSelect, ariaLabel }: { windows: FundWindow[]; activeKey: string | null; onSelect: (key: string) => void; ariaLabel: string }) {
  if (windows.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label={ariaLabel}>
      {windows.map((w) => {
        const active = activeKey === w.key;
        return (
          <button
            key={w.key}
            type="button"
            aria-pressed={active}
            onClick={() => onSelect(w.key)}
            className={"rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors " + (active ? "border-brand bg-brand text-white" : "border-line bg-white text-ink hover:bg-page") + " " + FOCUS}
          >
            {w.label}
          </button>
        );
      })}
    </div>
  );
}

function MethodDetails({ performance }: { performance: FundPerformance }) {
  return (
    <details className="mt-4 rounded-xl border border-line bg-page/70">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-4 py-3 text-sm font-medium text-ink">
        <span>怎么看这些数字</span>
        <span className="shrink-0 text-xs font-normal text-muted">展开查看口径与指标定义</span>
      </summary>
      <div className="space-y-2 border-t border-line px-4 py-4 text-xs leading-6 text-muted sm:text-sm">
        <p>收益口径：{performanceBasisLabel(performance.basis)}；数据区间 {performance.startDate ?? "未披露"} 至 {performance.endDate ?? "未披露"}，合计 {performance.observations} 个有效净值观测。</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>区间收益：所选区间内按分红再投资后的净值增长计算的累计收益。</li>
          <li>年化收益：按区间收益与区间跨度折算的年化结果；数据不足时显示暂不可用。</li>
          <li>年化波动：区间内净值日收益的年化标准差，用来观察历史波动幅度，不代表未来风险。</li>
          <li>最大回撤：区间内从阶段高点到之后低点的最大跌幅，历史回撤不代表未来最大亏损。</li>
          <li>回撤修复：从低点回到前高所需的天数；尚未修复或缺少数据时显示暂不可用。</li>
        </ul>
        <p>以上均为历史统计，仅供研究参考，不构成投资建议，也不代表未来收益。</p>
      </div>
    </details>
  );
}

function HeroKeyNumbers({ performance, windows, activeWindow, onSelectWindow }: { performance: FundPerformance | null; windows: FundWindow[]; activeWindow: FundWindow | null; onSelectWindow: (key: string) => void }) {
  return (
    <div className="mt-4 rounded-2xl border border-line bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-ink">当前区间关键数字</h3>
          <p className="mt-0.5 text-xs text-muted">默认看近 1 年；切换区间只重算摘要，不会重新取数。</p>
        </div>
        <WindowSelector windows={windows} activeKey={activeWindow?.key ?? null} onSelect={onSelectWindow} ariaLabel="选择摘要区间" />
      </div>
      {!performance ? (
        <p className="mt-3 rounded-xl bg-page px-4 py-3 text-sm text-muted">暂不可用：上游未提供收益与回撤数据。</p>
      ) : windows.length === 0 || !activeWindow ? (
        <>
          <p className="mt-3 rounded-xl bg-page px-4 py-3 text-sm text-muted">暂不可用：尚未提供可用于对比的区间数据。</p>
          <MethodDetails performance={performance} />
        </>
      ) : (
        <>
          <p className="mt-3 text-xs text-muted">
            数据截至 {activeWindow.endDate ?? "未披露"} · 区间 {activeWindow.startDate ?? "未披露"} 至 {activeWindow.endDate ?? "未披露"} · {activeWindow.observations} 个有效观测
          </p>
          <dl className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Metric label="区间收益" value={formatPct(activeWindow.totalReturnPct)} large />
            <Metric label="年化收益" value={formatPct(activeWindow.annualizedReturnPct)} large />
            <Metric label="最大回撤" value={formatPct(activeWindow.maxDrawdownPct, false)} large />
            <Metric label="年化波动" value={formatPct(activeWindow.annualizedVolatilityPct, false)} large />
          </dl>
          <p className="mt-3 text-xs leading-5 text-muted">历史回撤与波动只说明过去，不代表未来最大亏损；同类位置也不是未来保证。</p>
          <MethodDetails performance={performance} />
        </>
      )}
    </div>
  );
}

type DisclosureTabKey = "holdings" | "industry" | "reports" | "announcements";

function HoldingsPanel({ disclosure }: { disclosure: FundDisclosure }) {
  const holdings = disclosure.holdings;
  return (
    <div>
      <h3 className="text-sm font-semibold text-ink">重仓股{holdings?.quarter ? "（" + holdings.quarter + "）" : ""}</h3>
      {holdings && holdings.holdings.length > 0 ? (
        <ul className="mt-2 divide-y divide-line">
          {holdings.holdings.slice(0, 10).map((h, i) => (
            <li key={h.code + "-" + i} className="py-2">
              <div className="flex justify-between gap-3 text-sm">
                <span className="min-w-0 text-ink">{h.name} <span className="text-xs text-muted">{h.code}</span></span>
                <span className="shrink-0 tabular-nums text-ink">{h.weight == null ? "暂不可用" : h.weight.toFixed(2) + "%"}</span>
              </div>
              {h.weight != null && (
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-page" aria-hidden="true">
                  <div className="h-full rounded-full bg-brand" style={{ width: Math.max(0, Math.min(100, h.weight)) + "%" }} />
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : <p className="mt-2 text-sm text-muted">未披露重仓股数据。</p>}
    </div>
  );
}

function IndustryPanel({ disclosure }: { disclosure: FundDisclosure }) {
  const industry = disclosure.industry;
  return (
    <div>
      <h3 className="text-sm font-semibold text-ink">行业配置{industry?.asOf ? "（" + industry.asOf + "）" : ""}</h3>
      {industry && industry.items.length > 0 ? (
        hasDuplicateIndustryNames(industry.items) ? (
          <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm leading-6 text-amber-900">
            这份历史快照的行业配置混入了多个报告期（旧版取数问题），为避免误读已隐藏占比。重新取数生成新快照后，会按最新单期行业展示。
          </p>
        ) : (
          <ul className="mt-2 divide-y divide-line">
            {industry.items.slice(0, 10).map((it, i) => (
              <li key={it.name + "-" + i} className="py-2">
                <div className="flex justify-between gap-3 text-sm">
                  <span className="min-w-0 text-ink">{it.name}</span>
                  <span className="shrink-0 tabular-nums text-ink">{it.weight.toFixed(2)}%</span>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-page" aria-hidden="true">
                  <div className="h-full rounded-full bg-brand" style={{ width: Math.max(0, Math.min(100, it.weight)) + "%" }} />
                </div>
              </li>
            ))}
          </ul>
        )
      ) : <p className="mt-2 text-sm text-muted">未披露行业配置数据。</p>}
    </div>
  );
}

function ReportsPanel({ disclosure }: { disclosure: FundDisclosure }) {
  return (
    <div>
      <h3 className="text-sm font-semibold text-ink">近期定期报告</h3>
      {disclosure.reports.length > 0 ? (
        <ul className="mt-2 divide-y divide-line text-sm">
          {disclosure.reports.slice(0, 8).map((r, i) => <li key={r.id + "-" + i} className="py-2 leading-6"><span className="mr-2 text-xs text-muted">{r.date}</span>{r.title}</li>)}
        </ul>
      ) : <p className="mt-2 text-sm text-muted">未披露定期报告。</p>}
    </div>
  );
}

function AnnouncementsPanel({ disclosure }: { disclosure: FundDisclosure }) {
  return (
    <div>
      <h3 className="text-sm font-semibold text-ink">公告与人事信息</h3>
      {disclosure.announcements.length > 0 ? (
        <ul className="mt-2 divide-y divide-line text-sm">
          {disclosure.announcements.slice(0, 8).map((a, i) => {
            const href = safeHttpUrl(a.listUrl);
            return (
              <li key={a.reportId + "-" + i} className="py-2 leading-6">
                <span className="mr-2 text-xs text-muted">{a.date}</span>
                {href ? <a href={href} target="_blank" rel="noopener noreferrer" className="text-brand hover:underline">{a.title}</a> : a.title}
                <span className="ml-1 text-xs text-muted">（{a.category} · {a.sourceName}）</span>
              </li>
            );
          })}
        </ul>
      ) : <p className="mt-2 text-sm text-muted">未披露公告。</p>}
    </div>
  );
}

function DisclosureTabs({ disclosure }: { disclosure: FundDisclosure }) {
  const tabs: { key: DisclosureTabKey; label: string; hasData: boolean }[] = [
    { key: "holdings", label: "重仓股", hasData: Boolean(disclosure.holdings && disclosure.holdings.holdings.length > 0) },
    { key: "industry", label: "行业配置", hasData: Boolean(disclosure.industry && disclosure.industry.items.length > 0) },
    { key: "reports", label: "定期报告", hasData: disclosure.reports.length > 0 },
    { key: "announcements", label: "公告", hasData: disclosure.announcements.length > 0 },
  ];
  const firstWithData = tabs.find((t) => t.hasData)?.key;
  const defaultTab: DisclosureTabKey = firstWithData ?? tabs[0].key;
  const [selected, setSelected] = useState<DisclosureTabKey | null>(null);
  const activeKey: DisclosureTabKey = selected !== null && tabs.some((t) => t.key === selected) ? selected : defaultTab;
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  function handleTabKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const keys: DisclosureTabKey[] = tabs.map((t) => t.key);
    const currentIndex = keys.indexOf(activeKey);
    let nextIndex: number | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") nextIndex = (currentIndex + 1) % keys.length;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") nextIndex = (currentIndex - 1 + keys.length) % keys.length;
    else if (e.key === "Home") nextIndex = 0;
    else if (e.key === "End") nextIndex = keys.length - 1;
    if (nextIndex == null) return;
    e.preventDefault();
    const nextKey = keys[nextIndex];
    setSelected(nextKey);
    tabRefs.current[nextKey]?.focus();
  }

  return (
    <>
      <div className="mt-4 overflow-x-auto">
        <div role="tablist" aria-label="持仓与公告页签" className="flex min-w-max gap-1 border-b border-line" onKeyDown={handleTabKeyDown}>
          {tabs.map((t) => {
            const selectedTab = t.key === activeKey;
            return (
              <button
                key={t.key}
                ref={(el) => { tabRefs.current[t.key] = el; }}
                id={"disclosure-tab-" + t.key}
                type="button"
                role="tab"
                aria-selected={selectedTab}
                aria-controls={"disclosure-panel-" + t.key}
                tabIndex={selectedTab ? 0 : -1}
                onClick={() => setSelected(t.key)}
                className={"whitespace-nowrap rounded-t-lg border-b-2 px-4 py-2 text-sm font-medium transition-colors " + (selectedTab ? "border-brand text-brand" : "border-transparent text-muted hover:text-ink") + " " + FOCUS}
              >
                {t.label}
              </button>
            );
          })}
        </div>
      </div>
      <div
        role="tabpanel"
        id={"disclosure-panel-" + activeKey}
        aria-labelledby={"disclosure-tab-" + activeKey}
        tabIndex={0}
        className="mt-4 rounded-xl border border-line p-4"
      >
        {activeKey === "holdings" && <HoldingsPanel disclosure={disclosure} />}
        {activeKey === "industry" && <IndustryPanel disclosure={disclosure} />}
        {activeKey === "reports" && <ReportsPanel disclosure={disclosure} />}
        {activeKey === "announcements" && <AnnouncementsPanel disclosure={disclosure} />}
      </div>
    </>
  );
}

export default function FundDecisionClient({ code, initialView, latestSnapshotId = null, latestSnapshotState, positions, snapshotError = null, positionsError = null, initialWatched = null }: Props) {
  const router = useRouter();
  const [view, setView] = useState<FundEvaluationView | null>(initialView);
  const [pending, setPending] = useState<"evaluate" | "refresh" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [selectedWindow, setSelectedWindow] = useState<string | null>(null);
  // P3-3：最新快照标识三态。missing/error 不能与“已确认不是最新”混为一谈。
  const [latest, setLatest] = useState<{ state: "ok" | "missing" | "error"; id: string | null }>(() => ({
    state: latestSnapshotState ?? (latestSnapshotId ? "ok" : "missing"),
    id: latestSnapshotId,
  }));

  useEffect(() => {
    setView(initialView);
    setSelectedWindow(null);
    setLatest({
      state: latestSnapshotState ?? (latestSnapshotId ? "ok" : "missing"),
      id: latestSnapshotId,
    });
  }, [initialView, latestSnapshotId, latestSnapshotState]);

  async function runEvaluate(refresh: boolean) {
    setPending(refresh ? "refresh" : "evaluate"); setError(null); setNotice(null);
    try {
      const res = await fetch("/api/funds/evaluate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, refresh }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok || !data.view) throw new Error(data.error || "基金评估失败");
      setView(data.view as FundEvaluationView);
      setSelectedWindow(null);
      // 本次取数/复用返回的就是该基金当前最新快照；同步本地最新态，避免服务端刷新前误报历史记录。
      setLatest({ state: "ok", id: String(data.snapshotId ?? (data.view as FundEvaluationView).id) });
      const outcome = data.outcome ?? (data.reused ? "reused" : "created");
      setNotice(outcome === "reused"
        ? "近期已有可用评估，本次直接复用，没有重新取数。如需最新净值，请点“重新取数”。"
        : outcome === "verified"
          ? "公开事实与上次一致，本次只更新核验时间，没有新建记录。"
          : "已获取公开数据并保存为一份新的评估记录。");
      router.replace("/funds/" + code + "?snapshot=" + encodeURIComponent(data.snapshotId));
    } catch (e) {
      setError(e instanceof Error ? e.message : "基金评估失败");
    } finally {
      setPending(null);
    }
  }

  const fresh = view ? freshnessOf(view.assessment.dataAsOf) : null;
  const identity = view?.dossier.identity ?? null;
  const performance = view?.dossier.performance ?? null;
  const disclosure = view?.dossier.disclosure ?? null;
  const title = identity?.name || identity?.fullName || code;
  const windows = performance?.windows ?? [];
  const activeWindow = windows.find((w) => w.key === selectedWindow) ?? windows.find((w) => w.key === "1y") ?? windows[0] ?? null;
  const missing = view ? missingLabels(view) : [];
  const isHistorical = Boolean(view && latest.state === "ok" && latest.id && view.id !== latest.id);
  const hasQualityItems = Boolean(view && (view.assessment.blockers.length > 0 || view.assessment.caveats.length > 0));
  const gapCount = view ? view.dossier.gaps.length + (performance?.dataGaps.length ?? 0) : 0;
  const navItems = view ? [
    { href: "#overview", label: "结论" },
    { href: "#fit", label: "与我的条件" },
    { href: "#performance", label: "历史表现" },
    ...(disclosure ? [{ href: "#disclosure", label: "持仓与公告" }] : []),
    { href: "#facts", label: "资料与费用" },
    { href: "#data-quality", label: "数据与来源" },
  ] : [];

  return (
    <div className="ui-page space-y-5">
      <header className={CARD + " overflow-hidden"}>
        <div className="p-5 sm:p-6">
          <nav aria-label="面包屑" className="text-xs text-muted">
            <a className="hover:text-ink hover:underline" href="/">首页</a>
            <span className="mx-1.5 text-muted/60">/</span>
            <span className="text-muted">基金详情</span>
          </nav>
          <div className="mt-4 flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
            <div className="min-w-0">
              <p className="text-xs font-semibold tracking-[0.18em] text-brand">基金评估</p>
              <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
                {title}
                <span className="ml-2 text-base font-normal text-muted sm:text-lg">({code})</span>
              </h1>
              {(identity?.type || identity?.company) && (
                <div className="mt-2 flex flex-wrap gap-1.5 text-xs text-muted">
                  {identity?.type ? <span className="rounded-full border border-line bg-page px-2.5 py-1">{identity.type}</span> : null}
                  {identity?.company ? <span className="rounded-full border border-line bg-page px-2.5 py-1">{identity.company}</span> : null}
                </div>
              )}
              <p className="mt-3 max-w-2xl text-sm leading-6 text-muted">先看资料是否够用，再看与你的条件是否匹配；不评分，也不替你交易。</p>
            </div>
            <div className="flex w-full flex-col gap-2 lg:w-[360px] lg:shrink-0">
              <div className="flex flex-wrap items-center gap-2">
                <WatchButton type="fund" code={code} name={title} initialWatched={initialWatched} />
                <button
                  type="button"
                  onClick={() => runEvaluate(false)}
                  disabled={pending !== null}
                  className={"ui-btn-primary " + FOCUS}
                >
                  {pending === "evaluate" ? "评估中…" : view ? "检查更新" : "开始评估"}
                </button>
                <button
                  type="button"
                  onClick={() => runEvaluate(true)}
                  disabled={pending !== null}
                  className={"ui-btn ui-btn-secondary " + FOCUS}
                >
                  {pending === "refresh" ? "取数中…" : "重新取数"}
                </button>
              </div>
              <p className="text-xs leading-5 text-muted">检查更新会复用 6 小时内有效的可用结果；重新取数会重新读取公开数据。</p>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                <a className="font-medium text-brand hover:underline" href={"/product/fund/" + code}>净值与完整披露 →</a>
                <a className="font-medium text-brand hover:underline" href="/chat">带着这只基金问助手 →</a>
              </div>
            </div>
          </div>
          {notice && <p role="status" className="mt-4 rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-900">{notice}</p>}
          {error && <p role="alert" className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        </div>
      </header>

      {snapshotError && (
        <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm leading-6 text-red-800">
          {snapshotError}
        </p>
      )}

      {view && latest.state === "error" && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900"
        >
          <p>
            <span className="mr-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900">无法确认是否最新</span>
            最新评估记录读取失败，无法确认这份评估（创建于 {dateTime(view.createdAt)}）是否最新；本页证据仍可参考，可刷新页面重试。
          </p>
          <a className="font-medium text-amber-900 underline hover:no-underline" href={"/funds/" + code}>查看最新评估 →</a>
        </div>
      )}

      {view && isHistorical && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-brand/20 bg-brand-soft px-4 py-3 text-sm text-brand">
          <p>
            <span className="mr-2 rounded-full bg-brand-soft px-2 py-0.5 text-xs font-medium text-brand">历史评估记录</span>
            你正在查看一份历史评估记录，创建于 {dateTime(view.createdAt)}，不是这只基金的最新结果。
          </p>
          <a className="font-medium text-brand hover:underline" href={"/funds/" + code}>查看最新评估 →</a>
        </div>
      )}

      {!view ? (
        <section className="rounded-2xl border border-dashed border-line bg-white px-5 py-10 shadow-sm sm:px-8">
          <div className="mx-auto max-w-2xl">
            <p className="text-xs font-semibold tracking-[0.18em] text-brand">基金评估</p>
            <h2 className="mt-2 text-xl font-semibold tracking-tight text-ink">
              {snapshotError ? "本次未加载到可用的评估证据" : "还没有这只基金的评估记录"}
            </h2>
            <p className="mt-2 text-sm leading-6 text-muted">
              {snapshotError
                ? "仍可从数据源重新生成评估；没有数据时不会补造指标，也不会给出适配结论。"
                : "点击页头的“开始评估”，我们会把公开事实和你的个人条件分开核对，给你一份可复核的依据。"}
            </p>
            {!snapshotError && (
              <ol className="mt-5 grid gap-3 sm:grid-cols-3">
                <li className="rounded-xl border border-line bg-page/70 p-3">
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-white text-xs font-semibold text-ink ring-1 ring-line">1</span>
                  <p className="mt-2 text-sm font-medium text-ink">读取公开事实</p>
                  <p className="mt-1 text-xs leading-5 text-muted">取基金档案、费率、净值表现与披露。</p>
                </li>
                <li className="rounded-xl border border-line bg-page/70 p-3">
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-white text-xs font-semibold text-ink ring-1 ring-line">2</span>
                  <p className="mt-2 text-sm font-medium text-ink">检查数据缺口</p>
                  <p className="mt-1 text-xs leading-5 text-muted">明确哪些资料不足、哪些结论必须保留边界。</p>
                </li>
                <li className="rounded-xl border border-line bg-page/70 p-3">
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-white text-xs font-semibold text-ink ring-1 ring-line">3</span>
                  <p className="mt-2 text-sm font-medium text-ink">对照你的条件</p>
                  <p className="mt-1 text-xs leading-5 text-muted">用期限、风险承受与持仓核对，只给出可讨论边界。</p>
                </li>
              </ol>
            )}
            <p className="mt-5 rounded-xl bg-page px-4 py-3 text-xs leading-5 text-muted">
              评估只用于研究：不评分、不推荐具体买卖，也不会自动交易。
            </p>
          </div>
        </section>
      ) : (
        <>
          <section id="overview" className={SECTION}>
            <SectionHeading
              title="结论"
              lead="公开资料回答“能不能拿来参考”，个人适配回答“是否值得继续讨论”。两件事分开看，不合成总分。"
              right={<p className="text-xs leading-5 text-muted">最近核验 {dateTime(view.verifiedAt)} · 事实截至 {view.assessment.dataAsOf ?? "未披露"}</p>}
            />
            {view.methodologyVersion !== FUND_METHODOLOGY_VERSION && (
              <p role="alert" className="mt-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">
                这份快照使用旧评估口径（当前为 {FUND_METHODOLOGY_VERSION}），仅可参考历史记录，不会被复用为当前结论。请点击“重新取数”按当前方法核验后再讨论建议。
              </p>
            )}
            {fresh?.stale && (
              <p className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm leading-6 text-red-800">{fresh.reason}</p>
            )}
            {!fresh?.stale && fresh?.ageDays != null && (
              <p className="mt-2 text-xs text-muted">数据距当前约 {fresh.ageDays} 天；超过 10 天需重新取数。</p>
            )}
            <div className="mt-4 rounded-2xl border border-line bg-page/70 p-4 sm:p-5">
              <div className="grid gap-5 md:grid-cols-2 md:gap-8">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-ink">资料是否够用</h3>
                    <span className={"inline-flex rounded-full border px-2.5 py-1 text-xs font-medium " + ASSESSMENT_STYLE[view.assessment.status]}>
                      {STATUS_LABEL[view.assessment.status]}
                    </span>
                  </div>
                  <p className="mt-3 text-sm leading-6 text-ink">{STATUS_HELP[view.assessment.status]}</p>
                  <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                    <span>数据截至 {view.assessment.dataAsOf ?? "未披露"}</span>
                    {fresh?.stale ? <span className="font-medium text-red-700">已超时效，需要重新取数</span> : fresh?.ageDays != null ? <span>距当前约 {fresh.ageDays} 天</span> : null}
                  </div>
                  {hasQualityItems ? (
                    <a href="#data-quality" className="mt-3 inline-block text-sm font-medium text-brand hover:underline">
                      查看 {view.assessment.blockers.length + view.assessment.caveats.length} 项限制与说明 →
                    </a>
                  ) : (
                    <a href="#data-quality" className="mt-3 inline-block text-sm font-medium text-brand hover:underline">查看数据与来源 →</a>
                  )}
                </div>
                <div className="md:border-l md:border-line md:pl-8">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-ink">与我的条件是否匹配</h3>
                    <span className={"inline-flex rounded-full border px-2.5 py-1 text-xs font-medium " + SUIT_STYLE[view.suitability.status]}>
                      {SUIT_SHORT[view.suitability.status]}
                    </span>
                  </div>
                  <p className="mt-3 text-sm leading-6 text-ink">{suitabilityHeadline(view.suitability.status)}</p>
                  <p className="mt-3 text-xs leading-5 text-muted">依据你的期限、风险承受、可接受回撤、产品限制与已录持仓核对。</p>
                  <a href="#fit" className="mt-3 inline-block text-sm font-medium text-brand hover:underline">查看详细依据 →</a>
                </div>
              </div>
            </div>
            <p className="mt-4 rounded-xl bg-page px-4 py-3 text-xs leading-5 text-muted">
              以上仅供研究参考，不构成投资建议；不评分，不推荐买卖，也不会自动交易。
            </p>
            <HeroKeyNumbers performance={performance} windows={windows} activeWindow={activeWindow} onSelectWindow={setSelectedWindow} />
          </section>

          <nav aria-label="本页导航" className="rounded-xl border border-line bg-white px-2 py-2 shadow-sm">
            <div className="flex gap-1 overflow-x-auto">
              {navItems.map((item) => (
                <a key={item.href} href={item.href} className={"whitespace-nowrap rounded-full px-3 py-1.5 text-sm text-muted transition-colors hover:bg-page hover:text-ink " + FOCUS}>
                  {item.label}
                </a>
              ))}
            </div>
          </nav>

          <section id="fit" className={SECTION}>
            <SectionHeading
              title="与我的条件"
              lead="这里只把你的期限、风险承受、可接受回撤、产品限制与已录持仓拿来对照，不替你决定买卖。"
              right={<a className={"ui-btn ui-btn-secondary ui-btn-sm " + FOCUS} href="/settings/profile">修改个人档案</a>}
            />
            <dl className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-line bg-page/70 p-3">
                <dt className="text-xs text-muted">投资期限</dt>
                <dd className="mt-1 text-sm font-medium text-ink">
                  {view.conditions.profileDegraded ? "读取失败，暂不能确认" : view.conditions.investmentHorizon ? HORIZON_LABEL[view.conditions.investmentHorizon] ?? view.conditions.investmentHorizon : "未填写"}
                </dd>
              </div>
              <div className="rounded-xl border border-line bg-page/70 p-3">
                <dt className="text-xs text-muted">风险承受</dt>
                <dd className="mt-1 text-sm font-medium text-ink">
                  {view.conditions.profileDegraded ? "读取失败，暂不能确认" : view.conditions.riskTolerance ? RISK_LABEL[view.conditions.riskTolerance] ?? view.conditions.riskTolerance : "未填写"}
                </dd>
              </div>
              <div className="rounded-xl border border-line bg-page/70 p-3">
                <dt className="text-xs text-muted">可接受最大回撤</dt>
                <dd className="mt-1 text-sm font-medium text-ink">
                  {view.conditions.profileDegraded ? "读取失败，暂不能确认" : view.conditions.maxDrawdownPct == null ? "未填写" : view.conditions.maxDrawdownPct + "%"}
                </dd>
              </div>
              <div className="rounded-xl border border-line bg-page/70 p-3">
                <dt className="text-xs text-muted">已录持仓数</dt>
                <dd className="mt-1 text-sm font-medium text-ink">{view.conditions.positionsRecorded}</dd>
              </div>
            </dl>
            {missing.length > 0 && (
              <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-950">
                <p>
                  {"还需处理：" + missing.join("、") + "。"}
                  {view.conditions.profileDegraded && "个人档案本次读取失败，暂不能确认你的条件，请刷新页面重试；读取失败时的默认值不作为已确认信息。"}
                  {view.suitability.missing.includes("holdings") && "尚未录入手动持仓（空表不等于确认零持仓），可在下方登记。"}
                  {!view.conditions.profileDegraded && view.suitability.missing.some((m) => ["investmentHorizon", "riskTolerance", "maxDrawdownPct"].includes(m)) && (
                    <>可到 <a className="font-medium underline" href="/settings/profile">个人档案</a> 补全期限、风险承受与可接受回撤。</>
                  )}
                </p>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs font-medium">
                  {view.suitability.missing.includes("holdings") && <a className="text-brand hover:underline" href="#positions">记录持仓 →</a>}
                  {!view.conditions.profileDegraded && view.suitability.missing.some((m) => ["profile", "investmentHorizon", "riskTolerance", "maxDrawdownPct"].includes(m)) && <a className="text-brand hover:underline" href="/settings/profile">补充个人档案 →</a>}
                  {!view.conditions.profileDegraded && !view.suitability.missing.some((m) => ["profile", "investmentHorizon", "riskTolerance", "maxDrawdownPct"].includes(m)) && missing.length > 0 && <a className="text-brand hover:underline" href="/settings/profile">打开个人档案 →</a>}
                </div>
              </div>
            )}
            <div className="mt-5">
              <h3 className="text-sm font-semibold text-ink">这个产品有什么限制</h3>
              <p className="mt-1 text-xs leading-5 text-muted">下面是按当前条件核对出的硬约束、提醒与说明；历史回撤与波动不代表未来。</p>
              {!view.conditions.profileDegraded && view.conditions.productRestrictions.length > 0 && (
                <div className="mt-3 rounded-xl border border-line bg-page/70 px-4 py-3">
                  <p className="text-xs text-muted">你写明的产品限制（需逐条人工核对）</p>
                  <p className="mt-1 text-sm leading-6 text-ink">{view.conditions.productRestrictions.join("；")}</p>
                </div>
              )}
              {view.suitability.reasons.length > 0 ? (
                <ul className="mt-2 space-y-2">
                  {view.suitability.reasons.map((r, i) => (
                    <li
                      key={i}
                      className={"flex gap-3 rounded-xl border px-3 py-2.5 text-sm leading-6 " + (
                        r.severity === "blocker"
                          ? "border-red-200 bg-red-50 text-red-950"
                          : r.severity === "warning"
                            ? "border-amber-200 bg-amber-50 text-amber-950"
                            : "border-line bg-page text-ink"
                      )}
                    >
                      <span className={"mt-0.5 h-fit shrink-0 rounded-md px-1.5 py-0.5 text-xs font-medium " + (
                        r.severity === "blocker" ? "bg-red-100 text-red-800" : r.severity === "warning" ? "bg-amber-100 text-amber-900" : "bg-line text-muted"
                      )}>
                        {r.severity === "blocker" ? "硬约束" : r.severity === "warning" ? "提醒" : "说明"}
                      </span>
                      <span>{r.message}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 rounded-xl bg-page px-4 py-3 text-sm leading-6 text-muted">按已记录的条件，暂未发现额外硬约束或提醒。</p>
              )}
            </div>
            <p className="mt-4 text-xs leading-5 text-muted">适配会按当前个人档案与已录持仓在读取时重算；事实仍是这份评估记录，不因档案变化改写。</p>
          </section>

          <section id="performance" className={SECTION}>
            <SectionHeading title="历史表现" lead="历史统计只说明过去，不代表未来收益；请同时看最大回撤与数据区间。" />
            {!performance ? (
              <p className="mt-4 rounded-xl bg-page px-4 py-3 text-sm text-muted">暂不可用：上游未提供收益与回撤数据。</p>
            ) : (
              <>
                {windows.length === 0 ? (
                  <p className="mt-4 rounded-xl bg-page px-4 py-3 text-sm text-muted">暂不可用：尚未提供可用于对比的区间数据。</p>
                ) : (
                  <>
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                      <WindowSelector windows={windows} activeKey={activeWindow?.key ?? null} onSelect={setSelectedWindow} ariaLabel="选择查看区间" />
                      <p className="text-xs text-muted">切换区间只重算摘要，不会重新取数。</p>
                    </div>
                    {activeWindow && (
                      <div role="region" aria-label={"当前区间摘要：" + activeWindow.label} className="mt-3 rounded-xl border border-line bg-page/70 p-4 sm:p-5">
                        <div className="flex flex-wrap items-end justify-between gap-2">
                          <div>
                            <p className="text-xs text-muted">{activeWindow.startDate ?? "未披露"} 至 {activeWindow.endDate ?? "未披露"} · {activeWindow.observations} 个有效观测</p>
                            <h3 className="mt-1 text-sm font-medium text-ink">{activeWindow.label}关键指标</h3>
                          </div>
                          <p className="text-xs text-muted">数据截至 {activeWindow.endDate ?? "未披露"}</p>
                        </div>
                        <dl className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
                          <Metric label="区间收益" value={formatPct(activeWindow.totalReturnPct)} />
                          <Metric label="年化收益" value={formatPct(activeWindow.annualizedReturnPct)} />
                          <Metric label="最大回撤" value={formatPct(activeWindow.maxDrawdownPct, false)} sub={drawdownSub(activeWindow)} />
                          <Metric label="年化波动" value={formatPct(activeWindow.annualizedVolatilityPct, false)} />
                        </dl>
                      </div>
                    )}
                    <details className="mt-4 rounded-xl border border-line">
                      <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-ink">展开全部区间对比</summary>
                      <div className="overflow-x-auto border-t border-line px-4 py-3">
                        <table className="w-full min-w-[780px] text-left text-sm" aria-label="全部区间表现数据">
                          <thead className="border-b border-line text-xs text-muted">
                            <tr>
                              <th className="py-2 pr-3 font-medium">窗口</th><th className="py-2 pr-3 font-medium">起止日期</th><th className="py-2 pr-3 font-medium">观测数</th>
                              <th className="py-2 pr-3 font-medium">区间收益</th><th className="py-2 pr-3 font-medium">年化收益</th><th className="py-2 pr-3 font-medium">年化波动</th>
                              <th className="py-2 pr-3 font-medium">最大回撤</th><th className="py-2 font-medium">回撤修复</th>
                            </tr>
                          </thead>
                          <tbody>
                            {windows.map((w) => (
                              <tr key={w.key} className="border-b border-line align-top">
                                <td className="py-2.5 pr-3 font-medium text-ink">{w.label}</td>
                                <td className="py-2.5 pr-3 text-muted">{w.startDate ?? "未披露"} 至 {w.endDate ?? "未披露"}</td>
                                <td className="py-2.5 pr-3 tabular-nums">{w.observations}</td>
                                <td className="py-2.5 pr-3 tabular-nums">{pct(w.totalReturnPct)}</td>
                                <td className="py-2.5 pr-3 tabular-nums">{pct(w.annualizedReturnPct)}</td>
                                <td className="py-2.5 pr-3 tabular-nums">{pct(w.annualizedVolatilityPct, false)}</td>
                                <td className="py-2.5 pr-3 tabular-nums">
                                  {pct(w.maxDrawdownPct, false)}
                                  {w.drawdownPeakDate || w.drawdownTroughDate ? <div className="text-xs text-muted">峰 {w.drawdownPeakDate ?? "未披露"} → 谷 {w.drawdownTroughDate ?? "未披露"}</div> : null}
                                </td>
                                <td className="py-2.5 tabular-nums">
                                  {w.recoveryDays == null ? "暂不可用" : w.recoveryDays + " 天"}
                                  {w.recoveryDate ? <div className="text-xs text-muted">{w.recoveryDate}</div> : null}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </details>
                  </>
                )}
                <div className="mt-4 rounded-xl border border-line p-4">
                  <h3 className="text-sm font-semibold text-ink">同类位置</h3>
                  {!performance.peer ? (
                    <p className="mt-2 text-sm leading-6 text-muted">暂不可用：同类样本不足或暂不可得，未计算收益百分位。</p>
                  ) : (
                    <>
                      {peerNote(performance.peer).length > 0 ? (
                        <p className="mt-2 text-sm leading-6 text-ink">{peerNote(performance.peer).join(" ")}</p>
                      ) : (
                        <p className="mt-2 text-sm leading-6 text-muted">暂不可用：缺少可用收益百分位。</p>
                      )}
                      <p className="mt-1 text-xs leading-5 text-muted">
                        分类：{performance.peer.group}；同类日期 {performance.peer.asOf ?? "未披露"}；收益样本量 {performance.peer.sampleSize} 只。百分位是收益位置（越高越靠前），不是风险调整后排名，也没有考虑你个人的风险承受；历史表现不代表未来。
                      </p>
                    </>
                  )}
                </div>
                <MethodDetails performance={performance} />
              </>
            )}
          </section>

          {disclosure && (
            <section id="disclosure" className={SECTION}>
              <SectionHeading
                title="持仓与公告"
                lead="披露数据有报告期，只用于了解组合集中度与研究线索，不代表当前持仓或未来表现。"
                right={<a className="text-sm font-medium text-brand hover:underline" href={"/product/fund/" + code}>查看完整历史披露 →</a>}
              />
              <DisclosureTabs key={view.id} disclosure={disclosure} />
            </section>
          )}

          <section id="facts" className={SECTION}>
            <SectionHeading title="资料与费用" lead="以下来自公开资料；先看基本资料与费率，再结合自己的条件判断。" />
            {!identity ? <p className="mt-4 text-sm text-muted">暂不可用：上游未提供基金档案。</p> : (
              <>
                {identity.supported === false && (
                  <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm leading-6 text-red-800">
                    该基金不在首期评估支持范围：{identity.unsupportedReason ?? "类型不支持"}。可展示事实，但不会给出个人适配建议。
                  </div>
                )}
                <dl className="mt-4 grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
                  <FactItem label="全称" value={identity.fullName ?? "未披露"} />
                  <FactItem label="类型" value={identity.type ?? "未披露"} />
                  <FactItem label="基金经理" value={identity.manager ?? "未披露"} />
                  <FactItem label="基金公司" value={identity.company ?? "未披露"} />
                  <FactItem label="托管人" value={identity.custodian ?? "未披露"} />
                  <FactItem label="成立日期" value={identity.inceptionDate ?? "未披露"} />
                  <FactItem label={"规模（数据日期 " + (identity.sizeAsOf ?? "未披露") + "）"} value={identity.sizeText ?? "未披露"} />
                  <FactItem label="跟踪标的" value={identity.trackingTarget ?? "未披露"} />
                  <FactItem label="业绩比较基准" value={identity.benchmark ?? "未披露"} />
                  <FactItem label="管理费率（年化）" value={fee(identity.annualFees.managementPct)} />
                  <FactItem label="托管费率（年化）" value={fee(identity.annualFees.custodianPct)} />
                  <FactItem label="销售服务费率（年化）" value={fee(identity.annualFees.salesServicePct)} />
                </dl>
                <details className="mt-4 rounded-xl border border-line bg-page/70">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-4 py-3 text-sm font-medium text-ink">
                    <span>这些资料和费率怎么看</span>
                    <span className="shrink-0 text-xs font-normal text-muted">展开查看解释</span>
                  </summary>
                  <div className="space-y-2 border-t border-line px-4 py-4 text-xs leading-6 text-muted sm:text-sm">
                    <p>规模按公开披露的规模数据展示，并标注数据日期；该日期可能早于最新净值日期，不代表当前规模。</p>
                    <p>费率只陈列公开披露的年化管理费、托管费与销售服务费；不含申购、赎回、持有期费用、税费与账户实际成交费用。显示“未披露”的字段没有可靠公开数值，不做补猜。</p>
                    <p>跟踪标的与业绩比较基准用于理解产品定位，不代表未来收益；资料是否够用请看页首结论与数据来源。</p>
                  </div>
                </details>
              </>
            )}
            {view.dossier.note && <p className="mt-3 text-sm leading-6 text-muted">数据说明：{view.dossier.note}</p>}
          </section>

          <section id="data-quality" className={SECTION}>
            <SectionHeading
              title="数据与来源"
              lead="这里说明数据截至时间、资料缺口与来源，便于逐项复核；资料可用不代表未来收益。"
              right={
                <span className={"inline-flex rounded-full border px-2.5 py-1 text-xs font-medium " + ASSESSMENT_STYLE[view.assessment.status]}>
                  {STATUS_LABEL[view.assessment.status]}
                </span>
              }
            />
            <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 rounded-xl border border-line bg-page/70 px-4 py-3 text-xs text-muted">
              <span>事实截至 {view.assessment.dataAsOf ?? "未披露"}</span>
              <span>生成于 {dateTime(view.createdAt)}</span>
              <span>最近核验 {dateTime(view.verifiedAt)}</span>
              <span>方法版本 {view.methodologyVersion}</span>
              <span>数据时效：{fresh?.stale ? "已过期，需重新取数" : fresh?.ageDays != null ? "距当前约 " + fresh.ageDays + " 天" : "无法确认"}</span>
            </div>
            {view.assessment.blockers.length > 0 && (
              <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4">
                <h3 className="text-sm font-semibold text-red-900">为何不能用于建议</h3>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-6 text-red-950">
                  {view.assessment.blockers.map((b, i) => <li key={i}>{b}</li>)}
                </ul>
              </div>
            )}
            {view.assessment.caveats.length > 0 && (
              <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4">
                <h3 className="text-sm font-semibold text-amber-950">仍可展示但必须说明的局限</h3>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-6 text-amber-950">
                  {view.assessment.caveats.map((c, i) => <li key={i}>{c}</li>)}
                </ul>
              </div>
            )}
            {view.assessment.blockers.length === 0 && view.assessment.caveats.length === 0 && (
              <p className="mt-4 rounded-xl bg-page px-4 py-3 text-sm leading-6 text-muted">本次取数未报告额外缺口；仍须阅读下方来源、样本量与个人适配条件。</p>
            )}
            <details className="mt-4 rounded-xl border border-line bg-page/70">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-4 py-3 text-sm font-medium text-ink">
                <span>来源与证据（缺口 {gapCount} 项 · 来源 {view.dossier.sources.length} 个）</span>
                <span className="shrink-0 text-xs font-normal text-muted">展开查看来源、缺失净值与免责声明</span>
              </summary>
              <div className="space-y-4 border-t border-line px-4 py-4">
                <div className="space-y-2 text-xs leading-6 text-muted sm:text-sm">
                  <p className="flex flex-wrap items-center gap-2">
                    <span>快照 ID</span>
                    <code className="break-all rounded bg-white px-2 py-1 text-xs text-ink ring-1 ring-line">{view.id}</code>
                  </p>
                  <p className="break-all">
                    可引用证据地址：<a className="text-brand hover:underline" href={"/funds/" + code + "?snapshot=" + encodeURIComponent(view.id)}>{"/funds/" + code + "?snapshot=" + view.id}</a>
                  </p>
                </div>
                {view.dossier.gaps.length > 0 && (
                  <div>
                    <h3 className="text-sm font-semibold text-ink">缺口说明</h3>
                    <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-6 text-ink">
                      {view.dossier.gaps.map((g, i) => <li key={i}>{g}</li>)}
                    </ul>
                  </div>
                )}
                {performance && performance.dataGaps.length > 0 && (
                  <div>
                    <h3 className="text-sm font-semibold text-ink">净值缺失日（{performance.dataGaps.length} 条）</h3>
                    <ul className="mt-2 max-h-48 list-disc space-y-1 overflow-y-auto pl-5 text-sm leading-6 text-ink">
                      {performance.dataGaps.slice(0, 50).map((g, i) => <li key={i}>{g.date ?? "日期未知"}：{g.reason}</li>)}
                    </ul>
                    {performance.dataGaps.length > 50 && <p className="mt-1 text-xs text-muted">仅显示前 50 条。</p>}
                  </div>
                )}
                {view.dossier.sources.length > 0 && (
                  <div>
                    <h3 className="text-sm font-semibold text-ink">来源</h3>
                    <ul className="mt-2 list-disc space-y-1 break-all pl-5 text-sm leading-6 text-ink">
                      {view.dossier.sources.map((s, i) => {
                        const href = safeHttpUrl(s);
                        return <li key={i}>{href ? <a href={href} target="_blank" rel="noopener noreferrer" className="text-brand hover:underline">{s}</a> : s}</li>;
                      })}
                    </ul>
                  </div>
                )}
                {view.dossier.gaps.length === 0 && view.dossier.sources.length === 0 && (performance?.dataGaps.length ?? 0) === 0 && (
                  <p className="text-sm leading-6 text-muted">上游没有提供缺口说明或来源清单；这不等于数据完整，请谨慎使用。</p>
                )}
                <p className="text-xs leading-5 text-muted">本页仅陈列事实、缺口与按已填条件的适配判断，仅供研究参考，不构成投资建议；不提供单一评分，也不推荐买卖。历史表现不保证未来收益。</p>
              </div>
            </details>
          </section>
        </>
      )}

      <section id="positions" className="scroll-mt-28 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold tracking-tight text-ink">我的持仓</h2>
          <span className="text-xs text-muted">手动记录 · 不自动同步</span>
        </div>
        {positionsError && (
          <p role="alert" className="mb-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm leading-6 text-red-800">
            {positionsError}
          </p>
        )}
        <FundPositionPanel initialItems={positions} />
      </section>
    </div>
  );
}
