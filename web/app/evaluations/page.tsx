import Link from "next/link";

import { listFundEvaluations, type FundEvaluationSummary } from "@/lib/fund-evaluation";
import { evaluationStatusLabel, groupEvaluations } from "@/lib/fund-evaluation-groups";

export const dynamic = "force-dynamic";

function fmtTime(value: string | null): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false });
}

function statusChipClass(status: string): string {
  if (status === "ok") return "ui-chip bg-emerald-50 text-emerald-700";
  if (status === "partial") return "ui-chip bg-amber-50 text-amber-800";
  return "ui-chip bg-red-50 text-red-700";
}

export default async function EvaluationsPage() {
  let evaluations: FundEvaluationSummary[] = [];
  let loadError: string | null = null;
  try {
    const result = await listFundEvaluations({ limit: 50 });
    if (!Array.isArray(result)) throw new Error("评估记录返回格式异常");
    evaluations = result;
  } catch (e) {
    loadError = e instanceof Error ? e.message : "评估记录加载失败";
  }
  const groups = groupEvaluations(evaluations);

  return (
    <main className="ui-page py-6 sm:py-8">
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold tracking-[0.16em] text-brand">我的基金</p>
          <h1 className="ui-title mt-1">评估记录</h1>
          <p className="ui-subtitle max-w-3xl">这里保存可复核的评估证据：同一基金可有多条，按最近核验时间排序。个人条件变化只重算适配，不会改写已保存的事实记录。</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="ui-chip">{loadError ? "加载异常" : `最近 ${evaluations.length} 条 · ${groups.length} 只基金`}</span>
          <Link href="/search" className="ui-btn ui-btn-primary ui-btn-sm">评估一只基金</Link>
        </div>
      </header>

      {loadError ? (
        <div role="alert" className="ui-alert ui-alert-error">
          评估记录读取失败：{loadError}。当前不能确认有没有评估记录，请稍后刷新重试。
        </div>
      ) : groups.length === 0 ? (
        <div className="ui-card px-6 py-12 text-center">
          <p className="text-base font-medium text-ink">还没有保存的评估记录</p>
          <p className="mt-2 text-sm text-muted">从基金库找到一只基金，进入详情页点“开始评估”，就会留下第一份可复核的记录。</p>
          <Link href="/search" className="ui-btn ui-btn-primary mt-5">去基金库看看</Link>
        </div>
      ) : (
        <ul className="space-y-4">
          {groups.map(({ code, latest, history }) => (
            <li key={code} className="ui-card p-4 sm:p-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link href={`/funds/${code}`} className="text-base font-semibold text-ink hover:text-brand">{code}</Link>
                    <span className={statusChipClass(latest.status)}>{evaluationStatusLabel(latest.status)}</span>
                    {latest.methodologyVersion && <span className="text-xs text-muted">口径 {latest.methodologyVersion}</span>}
                  </div>
                  <dl className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted">
                    <div><dt className="inline">数据截至 </dt><dd className="inline text-ink">{latest.asOf ?? "未知"}</dd></div>
                    <div><dt className="inline">生成于 </dt><dd className="inline text-ink">{fmtTime(latest.createdAt)}</dd></div>
                    <div><dt className="inline">最近核验 </dt><dd className="inline text-ink">{fmtTime(latest.verifiedAt)}</dd></div>
                  </dl>
                </div>
                <Link href={`/funds/${latest.code}?snapshot=${encodeURIComponent(latest.id)}`} className="ui-btn ui-btn-secondary ui-btn-sm shrink-0">查看最近一次评估</Link>
              </div>
              {history.length > 0 && (
                <details className="mt-3 rounded-xl border border-line bg-page/60">
                  <summary className="cursor-pointer list-none px-3 py-2 text-sm font-medium text-muted hover:text-brand">
                    历史核验 {history.length} 条（展开查看）
                  </summary>
                  <ul className="divide-y divide-line border-t border-line px-3">
                    {history.map((item) => (
                      <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                        <Link href={`/funds/${item.code}?snapshot=${encodeURIComponent(item.id)}`} className="ui-link">
                          查看 {fmtTime(item.verifiedAt)}
                        </Link>
                        <span className="text-xs text-muted">
                          {evaluationStatusLabel(item.status)} · 数据截至 {item.asOf ?? "未知"} · 生成于 {fmtTime(item.createdAt)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}

      <p className="mt-6 text-xs leading-5 text-muted">评估记录只陈列当时可核验的事实、数据缺口与按已填条件的适配判断，不评分、不荐股、不自动交易；历史表现不代表未来收益。</p>
    </main>
  );
}
