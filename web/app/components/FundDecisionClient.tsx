"use client";

import { useEffect, useState } from "react";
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
  positions: FundPositionView[];
  snapshotError?: string | null;
  positionsError?: string | null;
};

const STATUS_LABEL: Record<FundAssessmentStatus, string> = {
  ok: "资料可用",
  partial: "资料部分可用",
  insufficient: "数据不足，暂不能评估",
};

const ASSESSMENT_STYLE: Record<FundAssessmentStatus, string> = {
  ok: "bg-emerald-50 text-emerald-800 border-emerald-200",
  partial: "bg-amber-50 text-amber-900 border-amber-200",
  insufficient: "bg-red-50 text-red-800 border-red-200",
};

const SUIT_STYLE: Record<FundSuitability["status"], string> = {
  insufficient_data: "bg-red-50 text-red-800 border-red-200",
  needs_information: "bg-amber-50 text-amber-900 border-amber-200",
  not_suitable: "bg-red-50 text-red-800 border-red-200",
  can_discuss_conditions: "bg-sky-50 text-sky-900 border-sky-200",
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
  return `${signed && v >= 0 ? "+" : ""}${v.toFixed(2)}%`;
}

function fee(v: number | null | undefined): string {
  return v == null ? "未提供" : `${v.toFixed(2)}%`;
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

export default function FundDecisionClient({ code, initialView, positions, snapshotError = null, positionsError = null }: Props) {
  const router = useRouter();
  const [view, setView] = useState<FundEvaluationView | null>(initialView);
  const [pending, setPending] = useState<"evaluate" | "refresh" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => setView(initialView), [initialView]);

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
      const outcome = data.outcome ?? (data.reused ? "reused" : "created");
      setNotice(outcome === "reused"
        ? "本次复用了当前方法版本、资料可用、核验未满 6 小时且净值未过期的快照；如需最新净值，请点“重新取数”。"
        : outcome === "verified"
          ? "数据源事实与已有快照一致：未新建快照，仅更新最近核验时间。"
          : "已从数据源获取并保存新快照；首次生成时间与最近核验时间均已记录。");
      router.replace(`/funds/${code}?snapshot=${encodeURIComponent(data.snapshotId)}`);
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

  return (
    <div className="mx-auto max-w-5xl space-y-4 px-4 py-6">
      <header className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-sm text-slate-500">基金研究与适配</p>
            <h1 className="mt-1 text-2xl font-semibold text-slate-900">{title} <span className="text-base font-normal text-slate-500">({code})</span></h1>
            <p className="mt-2 text-sm text-slate-600">
              这里把公开事实评估、与个人条件的适配分开显示；不计算单一总分，也不构成自动投顾或交易指令。
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => runEvaluate(false)} disabled={pending !== null} className="rounded-lg bg-slate-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-50">
              {pending === "evaluate" ? "取数中…" : view ? "评估（可复用近期快照）" : "生成评估"}
            </button>
            <button type="button" onClick={() => runEvaluate(true)} disabled={pending !== null} className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800 disabled:opacity-50">
              {pending === "refresh" ? "取数中…" : "重新取数"}
            </button>
            <a href={`/product/fund/${code}`} className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700">净值与历史披露</a>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-3 text-sm text-slate-500">
          <span>档案：<a className="text-blue-700 hover:underline" href="/settings/profile">设置页</a></span>
          <span>持仓：<a className="text-blue-700 hover:underline" href="#positions">本页下方</a></span>
          <span>对话：<a className="text-blue-700 hover:underline" href="/chat">带着快照问智能助手</a></span>
        </div>
        {notice && <p role="status" className="mt-3 rounded-lg bg-sky-50 p-2 text-sm text-sky-900">{notice}</p>}
        {error && <p role="alert" className="mt-3 rounded-lg bg-red-50 p-2 text-sm text-red-700">{error}</p>}
      </header>

      {snapshotError && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {snapshotError}
        </p>
      )}

      {!view ? (
        <section className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-sm text-slate-600">
          {snapshotError
            ? "本次未加载到可用的评估证据，仍可从数据源重新生成评估；没有数据时不会补造指标，也不会给出适配结论。"
            : "尚无评估快照。点击“生成评估”后才会从数据服务获取公开事实并保存；没有数据时不会补造指标，也不会给出适配结论。"}
        </section>
      ) : (
        <>
          <section className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-semibold text-slate-900">快照</span>
              <code className="rounded bg-slate-100 px-2 py-1 text-xs text-slate-700 break-all">{view.id}</code>
              <span className="text-slate-500">生成于 {dateTime(view.createdAt)}</span>
              <span className="text-slate-500">最近核验 {dateTime(view.verifiedAt)}</span>
              <span className="text-slate-500">事实截至 {view.assessment.dataAsOf ?? "未提供"}</span>
              <span className="text-slate-500">方法版本 {view.methodologyVersion}</span>
            </div>
            {view.methodologyVersion !== FUND_METHODOLOGY_VERSION && (
              <p role="alert" className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">
                这份快照使用旧评估口径（当前为 {FUND_METHODOLOGY_VERSION}），仅可参考历史记录，不会被复用为当前结论。请点击“重新取数”按当前方法核验后再讨论建议。
              </p>
            )}
            {fresh?.stale && (
              <p className="mt-3 rounded-lg border border-red-200 bg-red-50 p-2 text-sm text-red-800">
                {fresh.reason}
              </p>
            )}
            {!fresh?.stale && fresh?.ageDays != null && (
              <p className="mt-2 text-xs text-slate-500">数据距当前约 {fresh.ageDays} 天；超过 10 天需重新取数。</p>
            )}
            <p className="mt-2 break-all text-xs text-slate-500">
              可引用证据地址：<a className="text-blue-700 hover:underline" href={`/funds/${code}?snapshot=${encodeURIComponent(view.id)}`}>/funds/{code}?snapshot={view.id}</a>
            </p>
            <p className="mt-1 text-xs text-slate-500">
              适配会按当前个人档案与已录持仓在读取时重算；事实仍是上面这份快照，不因档案变化改写。
            </p>
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            <section className="rounded-xl border border-slate-200 bg-white p-4">
              <h2 className="text-lg font-semibold text-slate-900">数据评估</h2>
              <span className={`mt-2 inline-block rounded-full border px-3 py-1 text-sm ${ASSESSMENT_STYLE[view.assessment.status]}`}>
                {STATUS_LABEL[view.assessment.status]}
              </span>
              {view.assessment.blockers.length > 0 && (
                <div className="mt-3">
                  <h3 className="text-sm font-medium text-slate-700">为何不能用于建议</h3>
                  <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-slate-700">
                    {view.assessment.blockers.map((b, i) => <li key={i}>{b}</li>)}
                  </ul>
                </div>
              )}
              {view.assessment.caveats.length > 0 && (
                <div className="mt-3">
                  <h3 className="text-sm font-medium text-slate-700">仍可展示但必须说明的局限</h3>
                  <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-slate-700">
                    {view.assessment.caveats.map((c, i) => <li key={i}>{c}</li>)}
                  </ul>
                </div>
              )}
              {view.assessment.blockers.length === 0 && view.assessment.caveats.length === 0 && (
                <p className="mt-3 text-sm text-slate-600">本次取数未报告额外缺口；仍须阅读下方来源、样本量与个人适配条件。</p>
              )}
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-4">
              <h2 className="text-lg font-semibold text-slate-900">与你已填条件的适配</h2>
              <span className={`mt-2 inline-block rounded-full border px-3 py-1 text-sm ${SUIT_STYLE[view.suitability.status]}`}>
                {suitabilityHeadline(view.suitability.status)}
              </span>
              {view.suitability.missing.length > 0 && (
                <p className="mt-3 rounded-lg bg-amber-50 p-2 text-sm text-amber-900">
                  还需处理：{[...new Set(view.suitability.missing)].map((m) => MISSING_LABEL[m] ?? m).join("、")}。
                  {view.conditions.profileDegraded && "个人档案本次读取失败，暂不能确认你的条件，请刷新页面重试；读取失败时的默认值不作为已确认信息。"}
                  {view.suitability.missing.includes("holdings") && "尚未录入手动持仓（空表不等于确认零持仓），可在下方登记。"}
                  {!view.conditions.profileDegraded && view.suitability.missing.some((m) => ["investmentHorizon", "riskTolerance", "maxDrawdownPct"].includes(m)) && (
                    <>可到 <a className="underline" href="/settings/profile">个人档案</a> 补全期限、风险承受与可接受回撤。</>
                  )}
                </p>
              )}
              {view.suitability.reasons.length > 0 && (
                <ul className="mt-3 space-y-2 text-sm">
                  {view.suitability.reasons.map((r, i) => (
                    <li key={i} className="rounded-lg border border-slate-200 p-2">
                      <span className={`mr-2 rounded px-1.5 py-0.5 text-xs ${r.severity === "blocker" ? "bg-red-100 text-red-800" : r.severity === "warning" ? "bg-amber-100 text-amber-900" : "bg-slate-100 text-slate-600"}`}>
                        {r.severity === "blocker" ? "硬约束" : r.severity === "warning" ? "提醒" : "说明"}
                      </span>
                      {r.message}
                    </li>
                  ))}
                </ul>
              )}
              <dl className="mt-3 grid grid-cols-2 gap-2 text-sm text-slate-700">
                <div><dt className="text-slate-500">投资期限</dt><dd>{view.conditions.profileDegraded ? "读取失败，暂不能确认" : view.conditions.investmentHorizon ? HORIZON_LABEL[view.conditions.investmentHorizon] ?? view.conditions.investmentHorizon : "未填写"}</dd></div>
                <div><dt className="text-slate-500">风险承受</dt><dd>{view.conditions.profileDegraded ? "读取失败，暂不能确认" : view.conditions.riskTolerance ? RISK_LABEL[view.conditions.riskTolerance] ?? view.conditions.riskTolerance : "未填写"}</dd></div>
                <div><dt className="text-slate-500">可接受最大回撤</dt><dd>{view.conditions.profileDegraded ? "读取失败，暂不能确认" : view.conditions.maxDrawdownPct == null ? "未填写" : `${view.conditions.maxDrawdownPct}%`}</dd></div>
                <div><dt className="text-slate-500">已录持仓数</dt><dd>{view.conditions.positionsRecorded}</dd></div>
                {!view.conditions.profileDegraded && view.conditions.productRestrictions.length > 0 && (
                  <div className="col-span-2"><dt className="text-slate-500">你写明的产品限制（需逐条人工核对）</dt><dd>{view.conditions.productRestrictions.join("；")}</dd></div>
                )}
              </dl>
            </section>
          </div>

          <section className="rounded-xl border border-slate-200 bg-white p-4">
            <h2 className="text-lg font-semibold text-slate-900">基金事实</h2>
            {!identity ? <p className="mt-2 text-sm text-red-700">上游未提供基金档案。</p> : (
              <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
                <div><dt className="text-slate-500">全称</dt><dd>{identity.fullName ?? "—"}</dd></div>
                <div><dt className="text-slate-500">类型</dt><dd>{identity.type ?? "—"}</dd></div>
                <div><dt className="text-slate-500">基金经理</dt><dd>{identity.manager ?? "—"}</dd></div>
                <div><dt className="text-slate-500">基金公司</dt><dd>{identity.company ?? "—"}</dd></div>
                <div><dt className="text-slate-500">托管人</dt><dd>{identity.custodian ?? "—"}</dd></div>
                <div><dt className="text-slate-500">成立日期</dt><dd>{identity.inceptionDate ?? "—"}</dd></div>
                <div><dt className="text-slate-500">规模（数据日期 {identity.sizeAsOf ?? "未提供"}）</dt><dd>{identity.sizeText ?? "—"}</dd></div>
                <div><dt className="text-slate-500">业绩比较基准</dt><dd>{identity.benchmark ?? "—"}</dd></div>
                <div><dt className="text-slate-500">跟踪标的</dt><dd>{identity.trackingTarget ?? "—"}</dd></div>
                <div><dt className="text-slate-500">管理费率</dt><dd>{fee(identity.annualFees.managementPct)}</dd></div>
                <div><dt className="text-slate-500">托管费率</dt><dd>{fee(identity.annualFees.custodianPct)}</dd></div>
                <div><dt className="text-slate-500">销售服务费率</dt><dd>{fee(identity.annualFees.salesServicePct)}</dd></div>
                {identity.supported === false && (
                  <div className="sm:col-span-2 lg:col-span-3 rounded-lg bg-red-50 p-2 text-red-800">
                    该基金不在首期评估支持范围：{identity.unsupportedReason ?? "类型不支持"}。可展示事实，但不会给出个人适配建议。
                  </div>
                )}
              </dl>
            )}
            {view.dossier.note && <p className="mt-3 text-sm text-slate-600">数据说明：{view.dossier.note}</p>}
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-4">
            <h2 className="text-lg font-semibold text-slate-900">区间表现</h2>
            {!performance ? <p className="mt-2 text-sm text-red-700">上游未提供收益与回撤数据。</p> : (
              <>
                <p className="mt-1 text-xs text-slate-500">口径：{performance.basis}；数据区间 {performance.startDate ?? "—"} 至 {performance.endDate ?? "—"}，合计 {performance.observations} 个有效净值观测。收益按分红再投资链路计算；年化波动与最大回撤为历史统计，不代表未来。</p>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full min-w-[760px] text-left text-sm">
                    <thead className="border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="py-2 pr-3">窗口</th><th className="py-2 pr-3">起止日期</th><th className="py-2 pr-3">观测数</th>
                        <th className="py-2 pr-3">区间收益</th><th className="py-2 pr-3">年化收益</th><th className="py-2 pr-3">年化波动</th>
                        <th className="py-2 pr-3">最大回撤</th><th className="py-2 pr-3">回撤修复</th>
                      </tr>
                    </thead>
                    <tbody>
                      {performance.windows.map((w) => (
                        <tr key={w.key} className="border-b border-slate-100 align-top">
                          <td className="py-2 pr-3 font-medium text-slate-800">{w.label}</td>
                          <td className="py-2 pr-3 text-slate-600">{w.startDate ?? "—"} 至 {w.endDate ?? "—"}</td>
                          <td className="py-2 pr-3">{w.observations}</td>
                          <td className="py-2 pr-3">{pct(w.totalReturnPct)}</td>
                          <td className="py-2 pr-3">{pct(w.annualizedReturnPct)}</td>
                          <td className="py-2 pr-3">{pct(w.annualizedVolatilityPct, false)}</td>
                          <td className="py-2 pr-3">
                            {pct(w.maxDrawdownPct, false)}
                            {w.drawdownPeakDate || w.drawdownTroughDate ? <div className="text-xs text-slate-500">峰 {w.drawdownPeakDate ?? "—"} → 谷 {w.drawdownTroughDate ?? "—"}</div> : null}
                          </td>
                          <td className="py-2 pr-3">
                            {w.recoveryDays == null ? "—" : `${w.recoveryDays} 天`}
                            {w.recoveryDate ? <div className="text-xs text-slate-500">{w.recoveryDate}</div> : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="mt-3 text-sm text-slate-700">
                  <h3 className="font-medium">同类位置</h3>
                  {!performance.peer ? (
                    <p className="mt-1 text-slate-600">同类样本不足或不可取得，未计算收益百分位。</p>
                  ) : (
                    <>
                      <p className="mt-1 text-slate-600">分类：{performance.peer.group}；同类日期 {performance.peer.asOf ?? "未提供"}；收益样本量 {performance.peer.sampleSize} 只。百分位是收益位置（越高越靠前），不是风险调整后排名，也没有考虑你个人的风险承受。</p>
                      <ul className="mt-1 list-disc space-y-1 pl-5">
                        {peerNote(performance.peer).map((line, i) => <li key={i}>{line}</li>)}
                      </ul>
                    </>
                  )}
                </div>
              </>
            )}
          </section>

          {disclosure && (
            <section className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-semibold text-slate-900">持仓、行业与公告</h2>
                <a className="text-sm text-blue-700 hover:underline" href={`/product/fund/${code}`}>查看完整历史披露</a>
              </div>
              <div className="mt-3 grid gap-4 lg:grid-cols-2">
                <div>
                  <h3 className="text-sm font-medium text-slate-700">重仓股 {disclosure.holdings?.quarter ? `（${disclosure.holdings.quarter}）` : ""}</h3>
                  {disclosure.holdings && disclosure.holdings.holdings.length > 0 ? (
                    <ul className="mt-1 space-y-1 text-sm">
                      {disclosure.holdings.holdings.slice(0, 10).map((h, i) => (
                        <li key={`${h.code}-${i}`} className="flex justify-between gap-3 border-b border-slate-100 py-1">
                          <span>{h.name} <span className="text-slate-500">{h.code}</span></span><span>{h.weight == null ? "—" : `${h.weight.toFixed(2)}%`}</span>
                        </li>
                      ))}
                    </ul>
                  ) : <p className="mt-1 text-sm text-slate-600">未提供重仓股数据。</p>}
                </div>
                <div>
                  <h3 className="text-sm font-medium text-slate-700">行业配置 {disclosure.industry?.asOf ? `（${disclosure.industry.asOf}）` : ""}</h3>
                  {disclosure.industry && disclosure.industry.items.length > 0 ? (
                    <ul className="mt-1 space-y-1 text-sm">
                      {disclosure.industry.items.slice(0, 10).map((it, i) => (
                        <li key={`${it.name}-${i}`} className="flex justify-between gap-3 border-b border-slate-100 py-1"><span>{it.name}</span><span>{it.weight.toFixed(2)}%</span></li>
                      ))}
                    </ul>
                  ) : <p className="mt-1 text-sm text-slate-600">未提供行业配置数据。</p>}
                </div>
              </div>
              <div className="mt-4 grid gap-4 lg:grid-cols-2">
                <div>
                  <h3 className="text-sm font-medium text-slate-700">近期定期报告</h3>
                  {disclosure.reports.length > 0 ? (
                    <ul className="mt-1 space-y-1 text-sm">
                      {disclosure.reports.slice(0, 8).map((r, i) => <li key={`${r.id}-${i}`} className="border-b border-slate-100 py-1"><span className="text-slate-500">{r.date}</span>{" "}{r.title}</li>)}
                    </ul>
                  ) : <p className="mt-1 text-sm text-slate-600">未提供定期报告清单。</p>}
                </div>
                <div>
                  <h3 className="text-sm font-medium text-slate-700">公告与人事信息</h3>
                  {disclosure.announcements.length > 0 ? (
                    <ul className="mt-1 space-y-1 text-sm">
                      {disclosure.announcements.slice(0, 8).map((a, i) => {
                        const href = safeHttpUrl(a.listUrl);
                        return (
                          <li key={`${a.reportId}-${i}`} className="border-b border-slate-100 py-1">
                            <span className="text-slate-500">{a.date}</span>{" "}
                            {href ? <a href={href} target="_blank" rel="noopener noreferrer" className="text-blue-700 hover:underline">{a.title}</a> : a.title}
                            <span className="ml-1 text-xs text-slate-500">（{a.category} · {a.sourceName}）</span>
                          </li>
                        );
                      })}
                    </ul>
                  ) : <p className="mt-1 text-sm text-slate-600">未提供公告。</p>}
                </div>
              </div>
            </section>
          )}

          <section className="rounded-xl border border-slate-200 bg-white p-4">
            <h2 className="text-lg font-semibold text-slate-900">数据缺口与来源</h2>
            {view.dossier.gaps.length > 0 && (
              <div className="mt-2">
                <h3 className="text-sm font-medium text-slate-700">缺口说明</h3>
                <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-slate-700">
                  {view.dossier.gaps.map((g, i) => <li key={i}>{g}</li>)}
                </ul>
              </div>
            )}
            {performance && performance.dataGaps.length > 0 && (
              <div className="mt-2">
                <h3 className="text-sm font-medium text-slate-700">净值缺失日（{performance.dataGaps.length} 条）</h3>
                <ul className="mt-1 max-h-48 list-disc space-y-1 overflow-y-auto pl-5 text-sm text-slate-700">
                  {performance.dataGaps.slice(0, 50).map((g, i) => <li key={i}>{g.date ?? "日期未知"}：{g.reason}</li>)}
                </ul>
                {performance.dataGaps.length > 50 && <p className="mt-1 text-xs text-slate-500">仅显示前 50 条。</p>}
              </div>
            )}
            {view.dossier.sources.length > 0 && (
              <div className="mt-2">
                <h3 className="text-sm font-medium text-slate-700">来源</h3>
                <ul className="mt-1 list-disc space-y-1 break-all pl-5 text-sm text-slate-700">
                  {view.dossier.sources.map((s, i) => {
                    const href = safeHttpUrl(s);
                    return <li key={i}>{href ? <a href={href} target="_blank" rel="noopener noreferrer" className="text-blue-700 hover:underline">{s}</a> : s}</li>;
                  })}
                </ul>
              </div>
            )}
            {view.dossier.gaps.length === 0 && view.dossier.sources.length === 0 && (
              <p className="mt-2 text-sm text-slate-600">上游没有提供缺口说明或来源清单；这不等于数据完整，请谨慎使用。</p>
            )}
            <p className="mt-3 text-xs text-slate-500">本页仅陈列事实、缺口与按已填条件的适配判断，不提供单一评分，也不构成投资建议。历史表现不保证未来收益。</p>
          </section>
        </>
      )}

      <div id="positions" className="scroll-mt-20">
        {positionsError && (
          <p role="alert" className="mb-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            {positionsError}
          </p>
        )}
        <FundPositionPanel initialItems={positions} />
      </div>
    </div>
  );
}
