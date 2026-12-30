"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";

import type { FundEvaluationView } from "@/lib/fund-evaluation";
import {
  FUND_METHODOLOGY_VERSION,
  freshnessOf,
  peerNote,
  suitabilityHeadline,
  type FundAssessmentStatus,
  type FundSuitability,
} from "@/lib/fund-facts";
import type { FundPositionView } from "@/lib/fund-portfolio";
import FundPositionPanel from "./FundPositionPanel";

type Props = {
  code: string;
  initialView: FundEvaluationView | null;
  latestSnapshotId?: string | null;
  positions: FundPositionView[];
  snapshotError?: string | null;
  positionsError?: string | null;
};

const CARD = "rounded-2xl border border-slate-200 bg-white shadow-sm";
const SECTION = CARD + " scroll-mt-28 p-5 sm:p-6";
const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2";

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

function pct(v: number | null | undefined, signed = true): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return (signed && v >= 0 ? "+" : "") + v.toFixed(2) + "%";
}

function fee(v: number | null | undefined): string {
  return v == null ? "未提供" : v.toFixed(2) + "%";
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

function SectionHeading({ title, lead, right }: { title: string; lead?: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-lg font-semibold tracking-tight text-slate-900">{title}</h2>
        {lead ? <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-600">{lead}</p> : null}
      </div>
      {right ? <div className="shrink-0">{right}</div> : null}
    </div>
  );
}

function FactItem({ label, value, wide = false }: { label: string; value: ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? "sm:col-span-2" : undefined}>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="mt-1 break-words text-sm leading-6 text-slate-800">{value}</dd>
    </div>
  );
}

function Metric({ label, value, sub }: { label: string; value: string; sub?: ReactNode }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="mt-1 text-lg font-semibold tabular-nums tracking-tight text-slate-900">{value}</dd>
      {sub ? <p className="mt-1 text-xs leading-5 text-slate-500">{sub}</p> : null}
    </div>
  );
}

export default function FundDecisionClient({ code, initialView, latestSnapshotId = null, positions, snapshotError = null, positionsError = null }: Props) {
  const router = useRouter();
  const [view, setView] = useState<FundEvaluationView | null>(initialView);
  const [pending, setPending] = useState<"evaluate" | "refresh" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [selectedWindow, setSelectedWindow] = useState<string | null>(null);

  useEffect(() => {
    setView(initialView);
    setSelectedWindow(null);
  }, [initialView]);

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
  const isHistorical = Boolean(view && latestSnapshotId && view.id !== latestSnapshotId);
  const hasQualityItems = Boolean(view && (view.assessment.blockers.length > 0 || view.assessment.caveats.length > 0));
  const gapCount = view ? view.dossier.gaps.length + (performance?.dataGaps.length ?? 0) : 0;
  const navItems = view ? [
    { href: "#overview", label: "先看结论" },
    { href: "#fit", label: "与我的条件" },
    { href: "#data-quality", label: "数据是否够用" },
    { href: "#facts", label: "基金事实" },
    { href: "#performance", label: "历史表现" },
    ...(disclosure ? [{ href: "#disclosure", label: "持仓与公告" }] : []),
    { href: "#sources", label: "缺口与来源" },
    { href: "#positions", label: "我的持仓" },
  ] : [];

  return (
    <div className="mx-auto max-w-6xl space-y-5 px-4 py-6 sm:py-8">
      <header className={CARD + " overflow-hidden"}>
        <div className="p-5 sm:p-6">
          <nav aria-label="面包屑" className="text-xs text-slate-500">
            <a className="hover:text-slate-800 hover:underline" href="/">基金工作台</a>
            <span className="mx-1.5 text-slate-300">/</span>
            <span className="text-slate-600">基金详情</span>
          </nav>
          <div className="mt-4 flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
            <div className="min-w-0">
              <p className="text-xs font-semibold tracking-[0.18em] text-blue-700">基金评估</p>
              <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
                {title}
                <span className="ml-2 text-base font-normal text-slate-500 sm:text-lg">({code})</span>
              </h1>
              {(identity?.type || identity?.company) && (
                <div className="mt-2 flex flex-wrap gap-1.5 text-xs text-slate-600">
                  {identity?.type ? <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1">{identity.type}</span> : null}
                  {identity?.company ? <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1">{identity.company}</span> : null}
                </div>
              )}
              <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600">
                先看公开数据是否够用，再看它与你已填的期限、风险承受和持仓是否匹配。这里没有综合评分，也不替你交易。
              </p>
            </div>
            <div className="flex w-full flex-col gap-2 lg:w-[330px] lg:shrink-0">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => runEvaluate(false)}
                  disabled={pending !== null}
                  className={"rounded-lg bg-slate-900 px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-50 " + FOCUS}
                >
                  {pending === "evaluate" ? "评估中…" : view ? "检查更新" : "开始评估"}
                </button>
                <button
                  type="button"
                  onClick={() => runEvaluate(true)}
                  disabled={pending !== null}
                  className={"rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-50 " + FOCUS}
                >
                  {pending === "refresh" ? "取数中…" : "重新取数"}
                </button>
              </div>
              <p className="text-xs leading-5 text-slate-500">检查更新会复用 6 小时内有效的可用结果；重新取数会重新读取公开数据。</p>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                <a className="font-medium text-blue-700 hover:underline" href={"/product/fund/" + code}>净值与完整披露 →</a>
                <a className="font-medium text-blue-700 hover:underline" href="/chat">带着这只基金问助手 →</a>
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

      {view && isHistorical && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-950">
          <p>
            <span className="mr-2 rounded-full bg-blue-100 px-2 py-0.5 text-xs font-medium text-blue-800">历史评估记录</span>
            你正在查看一份历史评估记录，创建于 {dateTime(view.createdAt)}，不是这只基金的最新结果。
          </p>
          <a className="font-medium text-blue-700 hover:underline" href={"/funds/" + code}>查看最新评估 →</a>
        </div>
      )}

      {!view ? (
        <section className="rounded-2xl border border-dashed border-slate-300 bg-white px-5 py-10 shadow-sm sm:px-8">
          <div className="mx-auto max-w-2xl">
            <p className="text-xs font-semibold tracking-[0.18em] text-blue-700">基金评估</p>
            <h2 className="mt-2 text-xl font-semibold tracking-tight text-slate-900">
              {snapshotError ? "本次未加载到可用的评估证据" : "还没有这只基金的评估记录"}
            </h2>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              {snapshotError
                ? "仍可从数据源重新生成评估；没有数据时不会补造指标，也不会给出适配结论。"
                : "点击页头的“开始评估”，我们会把公开事实和你的个人条件分开核对，给你一份可复核的依据。"}
            </p>
            {!snapshotError && (
              <ol className="mt-5 grid gap-3 sm:grid-cols-3">
                <li className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-white text-xs font-semibold text-slate-700 ring-1 ring-slate-200">1</span>
                  <p className="mt-2 text-sm font-medium text-slate-800">读取公开事实</p>
                  <p className="mt-1 text-xs leading-5 text-slate-500">取基金档案、费率、净值表现与披露。</p>
                </li>
                <li className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-white text-xs font-semibold text-slate-700 ring-1 ring-slate-200">2</span>
                  <p className="mt-2 text-sm font-medium text-slate-800">检查数据缺口</p>
                  <p className="mt-1 text-xs leading-5 text-slate-500">明确哪些资料不足、哪些结论必须保留边界。</p>
                </li>
                <li className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-white text-xs font-semibold text-slate-700 ring-1 ring-slate-200">3</span>
                  <p className="mt-2 text-sm font-medium text-slate-800">对照你的条件</p>
                  <p className="mt-1 text-xs leading-5 text-slate-500">用期限、风险承受与持仓核对，只给出可讨论边界。</p>
                </li>
              </ol>
            )}
            <p className="mt-5 rounded-xl bg-slate-50 px-4 py-3 text-xs leading-5 text-slate-500">
              评估只用于研究：不评分、不推荐具体买卖，也不会自动交易。
            </p>
          </div>
        </section>
      ) : (
        <>
          <section id="overview" className={SECTION}>
            <SectionHeading
              title="先看这两件事"
              lead="公开资料回答“能不能拿来参考”，个人适配回答“是否值得继续讨论”。两件事分开看，不合成总分。"
              right={<p className="text-xs leading-5 text-slate-500">最近核验 {dateTime(view.verifiedAt)} · 事实截至 {view.assessment.dataAsOf ?? "未提供"}</p>}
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
              <p className="mt-2 text-xs text-slate-500">数据距当前约 {fresh.ageDays} 天；超过 10 天需重新取数。</p>
            )}
            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900">公开资料是否够用</h3>
                  <span className={"inline-flex rounded-full border px-2.5 py-1 text-xs font-medium " + ASSESSMENT_STYLE[view.assessment.status]}>
                    {STATUS_LABEL[view.assessment.status]}
                  </span>
                </div>
                <p className="mt-3 text-sm leading-6 text-slate-700">{STATUS_HELP[view.assessment.status]}</p>
                <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                  <span>数据截至 {view.assessment.dataAsOf ?? "未提供"}</span>
                  {fresh?.stale ? <span className="font-medium text-red-700">已超时效，需要重新取数</span> : fresh?.ageDays != null ? <span>距当前约 {fresh.ageDays} 天</span> : null}
                </div>
                {hasQualityItems ? (
                  <a href="#data-quality" className="mt-3 inline-block text-sm font-medium text-blue-700 hover:underline">
                    查看 {view.assessment.blockers.length + view.assessment.caveats.length} 项限制与说明 →
                  </a>
                ) : (
                  <p className="mt-3 text-xs leading-5 text-slate-500">本次取数未报告额外局限；来源与样本量仍见下方。</p>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900">与你的条件是否匹配</h3>
                  <span className={"inline-flex rounded-full border px-2.5 py-1 text-xs font-medium " + SUIT_STYLE[view.suitability.status]}>
                    {SUIT_SHORT[view.suitability.status]}
                  </span>
                </div>
                <p className="mt-3 text-sm leading-6 text-slate-700">{suitabilityHeadline(view.suitability.status)}</p>
                {missing.length > 0 ? (
                  <div className="mt-3">
                    <p className="text-xs font-medium text-slate-500">还需处理</p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {missing.map((m) => <span key={m} className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs text-amber-900">{m}</span>)}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs font-medium">
                      {(view.suitability.missing.includes("profile") || view.suitability.missing.some((m) => ["investmentHorizon", "riskTolerance", "maxDrawdownPct"].includes(m))) && (
                        <a className="text-blue-700 hover:underline" href="/settings/profile">补充个人档案 →</a>
                      )}
                      {view.suitability.missing.includes("holdings") && (
                        <a className="text-blue-700 hover:underline" href="#positions">记录持仓 →</a>
                      )}
                    </div>
                  </div>
                ) : (
                  <p className="mt-3 text-sm leading-6 text-slate-600">已有条件与已录持仓均参与核对；结论只用于继续讨论，不是买卖指令。</p>
                )}
              </div>
            </div>
          </section>

          <nav aria-label="本页导航" className="rounded-xl border border-slate-200 bg-white px-2 py-2 shadow-sm">
            <div className="flex gap-1 overflow-x-auto">
              {navItems.map((item) => (
                <a key={item.href} href={item.href} className={"whitespace-nowrap rounded-full px-3 py-1.5 text-sm text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 " + FOCUS}>
                  {item.label}
                </a>
              ))}
            </div>
          </nav>

          <section id="fit" className={SECTION}>
            <SectionHeading
              title="与我的条件"
              lead="这里只把你的期限、风险承受、可接受回撤、产品限制与已录持仓拿来对照，不替你决定买卖。"
              right={<a className={"rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 " + FOCUS} href="/settings/profile">修改个人档案</a>}
            />
            <dl className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <dt className="text-xs text-slate-500">投资期限</dt>
                <dd className="mt-1 text-sm font-medium text-slate-900">
                  {view.conditions.profileDegraded ? "读取失败，暂不能确认" : view.conditions.investmentHorizon ? HORIZON_LABEL[view.conditions.investmentHorizon] ?? view.conditions.investmentHorizon : "未填写"}
                </dd>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <dt className="text-xs text-slate-500">风险承受</dt>
                <dd className="mt-1 text-sm font-medium text-slate-900">
                  {view.conditions.profileDegraded ? "读取失败，暂不能确认" : view.conditions.riskTolerance ? RISK_LABEL[view.conditions.riskTolerance] ?? view.conditions.riskTolerance : "未填写"}
                </dd>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <dt className="text-xs text-slate-500">可接受最大回撤</dt>
                <dd className="mt-1 text-sm font-medium text-slate-900">
                  {view.conditions.profileDegraded ? "读取失败，暂不能确认" : view.conditions.maxDrawdownPct == null ? "未填写" : view.conditions.maxDrawdownPct + "%"}
                </dd>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <dt className="text-xs text-slate-500">已录持仓数</dt>
                <dd className="mt-1 text-sm font-medium text-slate-900">{view.conditions.positionsRecorded}</dd>
              </div>
            </dl>
            {!view.conditions.profileDegraded && view.conditions.productRestrictions.length > 0 && (
              <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3">
                <p className="text-xs text-slate-500">你写明的产品限制（需逐条人工核对）</p>
                <p className="mt-1 text-sm leading-6 text-slate-800">{view.conditions.productRestrictions.join("；")}</p>
              </div>
            )}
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
                  {view.suitability.missing.includes("holdings") && <a className="text-blue-700 hover:underline" href="#positions">记录持仓 →</a>}
                  {!view.conditions.profileDegraded && <a className="text-blue-700 hover:underline" href="/settings/profile">打开个人档案 →</a>}
                </div>
              </div>
            )}
            {view.suitability.reasons.length > 0 && (
              <div className="mt-5">
                <h3 className="text-sm font-semibold text-slate-900">判断依据</h3>
                <ul className="mt-2 space-y-2">
                  {view.suitability.reasons.map((r, i) => (
                    <li
                      key={i}
                      className={"flex gap-3 rounded-xl border px-3 py-2.5 text-sm leading-6 " + (
                        r.severity === "blocker"
                          ? "border-red-200 bg-red-50 text-red-950"
                          : r.severity === "warning"
                            ? "border-amber-200 bg-amber-50 text-amber-950"
                            : "border-slate-200 bg-slate-50 text-slate-700"
                      )}
                    >
                      <span className={"mt-0.5 h-fit shrink-0 rounded-md px-1.5 py-0.5 text-xs font-medium " + (
                        r.severity === "blocker" ? "bg-red-100 text-red-800" : r.severity === "warning" ? "bg-amber-100 text-amber-900" : "bg-slate-200 text-slate-600"
                      )}>
                        {r.severity === "blocker" ? "硬约束" : r.severity === "warning" ? "提醒" : "说明"}
                      </span>
                      <span>{r.message}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <p className="mt-4 text-xs leading-5 text-slate-500">适配会按当前个人档案与已录持仓在读取时重算；事实仍是这份评估记录，不因档案变化改写。</p>
          </section>

          <section id="data-quality" className={SECTION}>
            <SectionHeading
              title="数据是否够用"
              lead="这里说明公开资料的缺口与局限。资料可用不代表未来收益，存在局限时请连同下面的边界一起阅读。"
              right={
                <span className={"inline-flex rounded-full border px-2.5 py-1 text-xs font-medium " + ASSESSMENT_STYLE[view.assessment.status]}>
                  {STATUS_LABEL[view.assessment.status]}
                </span>
              }
            />
            <dl className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <dt className="text-xs text-slate-500">事实截至</dt>
                <dd className="mt-1 text-sm font-medium text-slate-900">{view.assessment.dataAsOf ?? "未提供"}</dd>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <dt className="text-xs text-slate-500">数据时效</dt>
                <dd className="mt-1 text-sm font-medium text-slate-900">
                  {fresh?.stale ? "已过期，需重新取数" : fresh?.ageDays != null ? "距当前约 " + fresh.ageDays + " 天" : "无法确认"}
                </dd>
              </div>
            </dl>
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
              <p className="mt-4 rounded-xl bg-slate-50 px-4 py-3 text-sm leading-6 text-slate-600">本次取数未报告额外缺口；仍须阅读下方来源、样本量与个人适配条件。</p>
            )}
            <details className="mt-4 rounded-xl border border-slate-200 bg-slate-50/70">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-4 py-3 text-sm font-medium text-slate-800">
                <span>评估记录依据（快照 ID、核验与方法版本）</span>
                <span className="shrink-0 text-xs font-normal text-slate-500">展开查看</span>
              </summary>
              <div className="space-y-2 border-t border-slate-200 px-4 py-4 text-sm leading-6 text-slate-600">
                <p className="flex flex-wrap items-center gap-2">
                  <span>快照 ID</span>
                  <code className="break-all rounded bg-white px-2 py-1 text-xs text-slate-700 ring-1 ring-slate-200">{view.id}</code>
                </p>
                <p>生成于 {dateTime(view.createdAt)}</p>
                <p>核验时间：{dateTime(view.verifiedAt)}</p>
                <p>方法版本 {view.methodologyVersion}</p>
                <p className="break-all">
                  可引用证据地址：<a className="text-blue-700 hover:underline" href={"/funds/" + code + "?snapshot=" + encodeURIComponent(view.id)}>{"/funds/" + code + "?snapshot=" + view.id}</a>
                </p>
              </div>
            </details>
          </section>

          <section id="facts" className={SECTION}>
            <SectionHeading title="基金事实" lead="以下来自公开资料；先看基本信息与费率，再结合自己的条件判断。" />
            {!identity ? <p className="mt-4 text-sm text-red-700">上游未提供基金档案。</p> : (
              <>
                {identity.supported === false && (
                  <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm leading-6 text-red-800">
                    该基金不在首期评估支持范围：{identity.unsupportedReason ?? "类型不支持"}。可展示事实，但不会给出个人适配建议。
                  </div>
                )}
                <div className="mt-4 grid gap-4 lg:grid-cols-2">
                  <div className="rounded-xl border border-slate-200 p-4">
                    <h3 className="text-sm font-semibold text-slate-900">基本信息</h3>
                    <dl className="mt-3 grid gap-x-6 gap-y-3 sm:grid-cols-2">
                      <FactItem label="全称" value={identity.fullName ?? "—"} wide />
                      <FactItem label="类型" value={identity.type ?? "—"} />
                      <FactItem label="基金经理" value={identity.manager ?? "—"} />
                      <FactItem label="基金公司" value={identity.company ?? "—"} />
                      <FactItem label="托管人" value={identity.custodian ?? "—"} />
                      <FactItem label="成立日期" value={identity.inceptionDate ?? "—"} />
                      <FactItem label={"规模（数据日期 " + (identity.sizeAsOf ?? "未提供") + "）"} value={identity.sizeText ?? "—"} />
                    </dl>
                  </div>
                  <div className="space-y-4">
                    <div className="rounded-xl border border-slate-200 p-4">
                      <h3 className="text-sm font-semibold text-slate-900">跟踪标的与业绩基准</h3>
                      <dl className="mt-3 grid gap-3">
                        <FactItem label="跟踪标的" value={identity.trackingTarget ?? "—"} />
                        <FactItem label="业绩比较基准" value={identity.benchmark ?? "—"} />
                      </dl>
                    </div>
                    <div className="rounded-xl border border-slate-200 p-4">
                      <h3 className="text-sm font-semibold text-slate-900">费率（年化）</h3>
                      <dl className="mt-3 grid grid-cols-3 gap-3">
                        <FactItem label="管理费率" value={fee(identity.annualFees.managementPct)} />
                        <FactItem label="托管费率" value={fee(identity.annualFees.custodianPct)} />
                        <FactItem label="销售服务费率" value={fee(identity.annualFees.salesServicePct)} />
                      </dl>
                    </div>
                  </div>
                </div>
              </>
            )}
            {view.dossier.note && <p className="mt-3 text-sm leading-6 text-slate-600">数据说明：{view.dossier.note}</p>}
          </section>

          <section id="performance" className={SECTION}>
            <SectionHeading title="历史表现" lead="历史统计只说明过去，不代表未来收益；请同时看最大回撤与数据区间。" />
            {!performance ? <p className="mt-4 text-sm text-red-700">上游未提供收益与回撤数据。</p> : (
              <>
                <p className="mt-3 text-sm leading-6 text-slate-600">
                  口径：{performanceBasisLabel(performance.basis)}；数据区间 {performance.startDate ?? "—"} 至 {performance.endDate ?? "—"}，合计 {performance.observations} 个有效净值观测。收益按分红再投资链路计算；年化波动与最大回撤为历史统计，不代表未来。
                </p>
                {windows.length === 0 ? (
                  <p className="mt-4 rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-600">尚未提供可用于对比的区间数据。</p>
                ) : (
                  <>
                    <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="选择查看区间">
                      {windows.map((w) => {
                        const active = activeWindow?.key === w.key;
                        return (
                          <button
                            key={w.key}
                            type="button"
                            aria-pressed={active}
                            onClick={() => setSelectedWindow(w.key)}
                            className={"rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors " + (active ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50") + " " + FOCUS}
                          >
                            {w.label}
                          </button>
                        );
                      })}
                    </div>
                    {activeWindow && (
                      <div role="region" aria-label={"当前区间摘要：" + activeWindow.label} className="mt-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5">
                        <div className="flex flex-wrap items-end justify-between gap-3">
                          <div>
                            <p className="text-xs text-slate-500">{activeWindow.startDate ?? "—"} 至 {activeWindow.endDate ?? "—"} · {activeWindow.observations} 个有效观测</p>
                            <p className="mt-1 text-sm font-medium text-slate-800">{activeWindow.label}区间收益</p>
                          </div>
                          <p className="text-3xl font-semibold tabular-nums tracking-tight text-slate-900">{pct(activeWindow.totalReturnPct)}</p>
                        </div>
                        <dl className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
                          <Metric label="年化收益" value={pct(activeWindow.annualizedReturnPct)} />
                          <Metric label="年化波动" value={pct(activeWindow.annualizedVolatilityPct, false)} />
                          <Metric
                            label="最大回撤"
                            value={pct(activeWindow.maxDrawdownPct, false)}
                            sub={(activeWindow.drawdownPeakDate || activeWindow.drawdownTroughDate) ? "峰 " + (activeWindow.drawdownPeakDate ?? "—") + " → 谷 " + (activeWindow.drawdownTroughDate ?? "—") : undefined}
                          />
                          <Metric
                            label="回撤修复"
                            value={activeWindow.recoveryDays == null ? "—" : activeWindow.recoveryDays + " 天"}
                            sub={activeWindow.recoveryDate ?? undefined}
                          />
                        </dl>
                      </div>
                    )}
                    <details className="mt-4 rounded-xl border border-slate-200">
                      <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-slate-800">展开全部区间对比</summary>
                      <div className="overflow-x-auto border-t border-slate-200 px-4 py-3">
                        <table className="w-full min-w-[780px] text-left text-sm" aria-label="全部区间表现数据">
                          <thead className="border-b border-slate-200 text-xs text-slate-500">
                            <tr>
                              <th className="py-2 pr-3 font-medium">窗口</th><th className="py-2 pr-3 font-medium">起止日期</th><th className="py-2 pr-3 font-medium">观测数</th>
                              <th className="py-2 pr-3 font-medium">区间收益</th><th className="py-2 pr-3 font-medium">年化收益</th><th className="py-2 pr-3 font-medium">年化波动</th>
                              <th className="py-2 pr-3 font-medium">最大回撤</th><th className="py-2 font-medium">回撤修复</th>
                            </tr>
                          </thead>
                          <tbody>
                            {windows.map((w) => (
                              <tr key={w.key} className="border-b border-slate-100 align-top">
                                <td className="py-2.5 pr-3 font-medium text-slate-800">{w.label}</td>
                                <td className="py-2.5 pr-3 text-slate-600">{w.startDate ?? "—"} 至 {w.endDate ?? "—"}</td>
                                <td className="py-2.5 pr-3 tabular-nums">{w.observations}</td>
                                <td className="py-2.5 pr-3 tabular-nums">{pct(w.totalReturnPct)}</td>
                                <td className="py-2.5 pr-3 tabular-nums">{pct(w.annualizedReturnPct)}</td>
                                <td className="py-2.5 pr-3 tabular-nums">{pct(w.annualizedVolatilityPct, false)}</td>
                                <td className="py-2.5 pr-3 tabular-nums">
                                  {pct(w.maxDrawdownPct, false)}
                                  {w.drawdownPeakDate || w.drawdownTroughDate ? <div className="text-xs text-slate-500">峰 {w.drawdownPeakDate ?? "—"} → 谷 {w.drawdownTroughDate ?? "—"}</div> : null}
                                </td>
                                <td className="py-2.5 tabular-nums">
                                  {w.recoveryDays == null ? "—" : w.recoveryDays + " 天"}
                                  {w.recoveryDate ? <div className="text-xs text-slate-500">{w.recoveryDate}</div> : null}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </details>
                  </>
                )}
                <div className="mt-4 rounded-xl border border-slate-200 p-4">
                  <h3 className="text-sm font-semibold text-slate-900">同类位置</h3>
                  {!performance.peer ? (
                    <p className="mt-2 text-sm leading-6 text-slate-600">同类样本不足或不可取得，未计算收益百分位。</p>
                  ) : (
                    <>
                      <p className="mt-2 text-sm leading-6 text-slate-600">
                        分类：{performance.peer.group}；同类日期 {performance.peer.asOf ?? "未提供"}；收益样本量 {performance.peer.sampleSize} 只。百分位是收益位置（越高越靠前），不是风险调整后排名，也没有考虑你个人的风险承受。
                      </p>
                      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-6 text-slate-700">
                        {peerNote(performance.peer).map((line, i) => <li key={i}>{line}</li>)}
                      </ul>
                    </>
                  )}
                </div>
              </>
            )}
          </section>

          {disclosure && (
            <section id="disclosure" className={SECTION}>
              <SectionHeading
                title="持仓、行业与公告"
                lead="披露数据有报告期，只用于了解组合集中度与研究线索。"
                right={<a className="text-sm font-medium text-blue-700 hover:underline" href={"/product/fund/" + code}>查看完整历史披露 →</a>}
              />
              <div className="mt-4 grid gap-4 lg:grid-cols-2">
                <div className="rounded-xl border border-slate-200 p-4">
                  <h3 className="text-sm font-semibold text-slate-900">重仓股{disclosure.holdings?.quarter ? "（" + disclosure.holdings.quarter + "）" : ""}</h3>
                  {disclosure.holdings && disclosure.holdings.holdings.length > 0 ? (
                    <ul className="mt-2 divide-y divide-slate-100">
                      {disclosure.holdings.holdings.slice(0, 10).map((h, i) => (
                        <li key={h.code + "-" + i} className="py-2">
                          <div className="flex justify-between gap-3 text-sm">
                            <span className="min-w-0 text-slate-800">{h.name} <span className="text-xs text-slate-500">{h.code}</span></span>
                            <span className="shrink-0 tabular-nums text-slate-700">{h.weight == null ? "—" : h.weight.toFixed(2) + "%"}</span>
                          </div>
                          {h.weight != null && (
                            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
                              <div className="h-full rounded-full bg-blue-500" style={{ width: Math.max(0, Math.min(100, h.weight)) + "%" }} />
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  ) : <p className="mt-2 text-sm text-slate-600">未提供重仓股数据。</p>}
                </div>
                <div className="rounded-xl border border-slate-200 p-4">
                  <h3 className="text-sm font-semibold text-slate-900">行业配置{disclosure.industry?.asOf ? "（" + disclosure.industry.asOf + "）" : ""}</h3>
                  {disclosure.industry && disclosure.industry.items.length > 0 ? (
                    hasDuplicateIndustryNames(disclosure.industry.items) ? (
                      <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm leading-6 text-amber-900">
                        这份历史快照的行业配置混入了多个报告期（旧版取数问题），为避免误读已隐藏占比。重新取数生成新快照后，会按最新单期行业展示。
                      </p>
                    ) : (
                    <ul className="mt-2 divide-y divide-slate-100">
                      {disclosure.industry.items.slice(0, 10).map((it, i) => (
                        <li key={it.name + "-" + i} className="py-2">
                          <div className="flex justify-between gap-3 text-sm">
                            <span className="min-w-0 text-slate-800">{it.name}</span>
                            <span className="shrink-0 tabular-nums text-slate-700">{it.weight.toFixed(2)}%</span>
                          </div>
                          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
                            <div className="h-full rounded-full bg-slate-400" style={{ width: Math.max(0, Math.min(100, it.weight)) + "%" }} />
                          </div>
                        </li>
                      ))}
                    </ul>
                    )
                  ) : <p className="mt-2 text-sm text-slate-600">未提供行业配置数据。</p>}
                </div>
              </div>
              <div className="mt-4 grid gap-4 lg:grid-cols-2">
                <div className="rounded-xl border border-slate-200 p-4">
                  <h3 className="text-sm font-semibold text-slate-900">近期定期报告</h3>
                  {disclosure.reports.length > 0 ? (
                    <ul className="mt-2 divide-y divide-slate-100 text-sm">
                      {disclosure.reports.slice(0, 8).map((r, i) => <li key={r.id + "-" + i} className="py-2 leading-6"><span className="mr-2 text-xs text-slate-500">{r.date}</span>{r.title}</li>)}
                    </ul>
                  ) : <p className="mt-2 text-sm text-slate-600">未提供定期报告清单。</p>}
                </div>
                <div className="rounded-xl border border-slate-200 p-4">
                  <h3 className="text-sm font-semibold text-slate-900">公告与人事信息</h3>
                  {disclosure.announcements.length > 0 ? (
                    <ul className="mt-2 divide-y divide-slate-100 text-sm">
                      {disclosure.announcements.slice(0, 8).map((a, i) => {
                        const href = safeHttpUrl(a.listUrl);
                        return (
                          <li key={a.reportId + "-" + i} className="py-2 leading-6">
                            <span className="mr-2 text-xs text-slate-500">{a.date}</span>
                            {href ? <a href={href} target="_blank" rel="noopener noreferrer" className="text-blue-700 hover:underline">{a.title}</a> : a.title}
                            <span className="ml-1 text-xs text-slate-500">（{a.category} · {a.sourceName}）</span>
                          </li>
                        );
                      })}
                    </ul>
                  ) : <p className="mt-2 text-sm text-slate-600">未提供公告。</p>}
                </div>
              </div>
            </section>
          )}

          <section id="sources" className={SECTION}>
            <SectionHeading title="数据缺口与来源" lead="评估用到的口径、缺失数据与来源都列在这里，便于逐项复核。" />
            <details className="mt-4 rounded-xl border border-slate-200 bg-slate-50/70">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-medium text-slate-800">
                <span>缺口 {gapCount} 项 · 来源 {view.dossier.sources.length} 个</span>
                <span className="shrink-0 text-xs font-normal text-slate-500">展开查看依据与口径</span>
              </summary>
              <div className="space-y-4 border-t border-slate-200 px-4 py-4">
                {view.dossier.gaps.length > 0 && (
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">缺口说明</h3>
                    <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-6 text-slate-700">
                      {view.dossier.gaps.map((g, i) => <li key={i}>{g}</li>)}
                    </ul>
                  </div>
                )}
                {performance && performance.dataGaps.length > 0 && (
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">净值缺失日（{performance.dataGaps.length} 条）</h3>
                    <ul className="mt-2 max-h-48 list-disc space-y-1 overflow-y-auto pl-5 text-sm leading-6 text-slate-700">
                      {performance.dataGaps.slice(0, 50).map((g, i) => <li key={i}>{g.date ?? "日期未知"}：{g.reason}</li>)}
                    </ul>
                    {performance.dataGaps.length > 50 && <p className="mt-1 text-xs text-slate-500">仅显示前 50 条。</p>}
                  </div>
                )}
                {view.dossier.sources.length > 0 && (
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">来源</h3>
                    <ul className="mt-2 list-disc space-y-1 break-all pl-5 text-sm leading-6 text-slate-700">
                      {view.dossier.sources.map((s, i) => {
                        const href = safeHttpUrl(s);
                        return <li key={i}>{href ? <a href={href} target="_blank" rel="noopener noreferrer" className="text-blue-700 hover:underline">{s}</a> : s}</li>;
                      })}
                    </ul>
                  </div>
                )}
                {view.dossier.gaps.length === 0 && view.dossier.sources.length === 0 && (
                  <p className="text-sm leading-6 text-slate-600">上游没有提供缺口说明或来源清单；这不等于数据完整，请谨慎使用。</p>
                )}
                <p className="text-xs leading-5 text-slate-500">本页仅陈列事实、缺口与按已填条件的适配判断，不提供单一评分，也不构成投资建议。历史表现不保证未来收益。</p>
              </div>
            </details>
          </section>
        </>
      )}

      <div id="positions" className="scroll-mt-28">
        {positionsError && (
          <p role="alert" className="mb-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm leading-6 text-red-800">
            {positionsError}
          </p>
        )}
        <FundPositionPanel initialItems={positions} />
      </div>
    </div>
  );
}
