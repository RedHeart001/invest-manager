import Link from "next/link";

import FundPositionPanel from "./components/FundPositionPanel";
import HotspotFeed from "./HotspotFeed";
import { listFundEvaluations, type FundEvaluationSummary } from "@/lib/fund-evaluation";
import { listFundPositions } from "@/lib/fund-positions";
import { listDigests, type DigestRow } from "@/lib/hotspots";
import { DEFAULT_PROFILE, getInvestorProfile, type InvestorProfile } from "@/lib/investor-profile";
import type { FundPositionView } from "@/lib/fund-portfolio";

// 首页 = 个人基金工作台：先选基金、补齐个人条件、记录真实持仓，再进入可追溯评估。
export const dynamic = "force-dynamic";

const ASSESSMENT_LABEL: Record<string, string> = {
  ok: "数据可评估",
  partial: "部分可用（需看局限）",
  insufficient: "数据不足，不能用于建议",
};

const HORIZON_LABEL: Record<string, string> = {
  short_term: "短期",
  medium_term: "中期",
  long_term: "长期",
};

const RISK_LABEL: Record<string, string> = {
  conservative: "保守",
  balanced: "稳健",
  aggressive: "进取",
};

function fmtTime(value: string | null): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false });
}

type EvaluationGroup = {
  code: string;
  latest: FundEvaluationSummary;
  history: FundEvaluationSummary[];
};

function timeOf(value: string | null): number {
  if (!value) return 0;
  const t = new Date(value).getTime();
  return Number.isNaN(t) ? 0 : t;
}

/** 按基金归并最近评估记录：每只基金展示最新一条，同基金的其余记录放进可展开的历史。 */
function groupEvaluations(items: FundEvaluationSummary[]): EvaluationGroup[] {
  const byCode = new Map<string, FundEvaluationSummary[]>();
  for (const item of items) {
    const list = byCode.get(item.code);
    if (list) list.push(item);
    else byCode.set(item.code, [item]);
  }
  return [...byCode.entries()]
    .map(([code, rows]) => {
      const sorted = [...rows].sort(
        (a, b) => timeOf(b.verifiedAt) - timeOf(a.verifiedAt) || timeOf(b.createdAt) - timeOf(a.createdAt),
      );
      return { code, latest: sorted[0], history: sorted.slice(1) };
    })
    .sort((a, b) => timeOf(b.latest.verifiedAt) - timeOf(a.latest.verifiedAt));
}

export default async function Home() {
  let profile: InvestorProfile = DEFAULT_PROFILE;
  let profileDegraded = false;
  let positions: FundPositionView[] = [];
  let evaluations: FundEvaluationSummary[] = [];
  let hotspotDate: string | null = null;
  let hotspotRows: DigestRow[] = [];
  let hotspotError: string | null = null;
  const errors: string[] = [];

  try {
    profile = await getInvestorProfile();
    profileDegraded = Boolean(profile.degraded);
  } catch (e) {
    profileDegraded = true;
    errors.push(e instanceof Error ? e.message : "个人档案加载失败");
  }
  try {
    positions = await listFundPositions();
  } catch (e) {
    errors.push(e instanceof Error ? e.message : "持仓加载失败");
  }
  try {
    evaluations = await listFundEvaluations({ limit: 12 });
  } catch (e) {
    errors.push(e instanceof Error ? e.message : "评估快照加载失败");
  }
  try {
    const digest = await listDigests({ limit: 30 });
    hotspotDate = digest.date;
    hotspotRows = digest.rows;
  } catch (e) {
    hotspotError = e instanceof Error ? e.message : "热点加载失败";
  }

  const missingProfile = profileDegraded
    ? []
    : [
        profile.investmentHorizon ? null : "投资期限",
        profile.riskTolerance ? null : "风险承受",
        profile.maxDrawdownPct === null ? "可承受最大回撤" : null,
      ].filter((x): x is string => Boolean(x));
  const evaluationGroups = groupEvaluations(evaluations);

  return (
    <main className="mx-auto max-w-4xl px-6 py-8">
      {errors.length > 0 && (
        <div className="mb-4 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          部分数据加载失败：{errors.join("；")}（页面其余功能不受影响）
        </div>
      )}
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-2xl font-bold tracking-tight">基金工作台</h1>
        <Link href="/search" className="text-sm text-blue-600 hover:underline">
          浏览基金列表 →
        </Link>
      </div>
      <p className="mt-1 text-sm text-zinc-500">
        个人场外开放式公募基金的研究与决策辅助：先看事实与数据缺口，再和你的期限、风险、持仓条件分开核对。
        不评分、不荐股、不自动交易。
      </p>

      <section className="mt-6 rounded-lg border border-zinc-200 p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold">近期热点</h2>
            <p className="mt-1 text-xs text-zinc-500">
              从市场热点找基金研究线索；关联基金按基金名称关键词匹配，仅作线索，不代表成分、持仓或推荐。
            </p>
          </div>
          <Link href="/hotspots" className="text-sm text-blue-600 hover:underline">
            查看全部热点 →
          </Link>
        </div>
        {hotspotError ? (
          <p role="alert" className="mt-4 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            近期热点读取失败：{hotspotError}（不影响下方基金工作台）
          </p>
        ) : (
          <div className="mt-4">
            <HotspotFeed initialDate={hotspotDate} initialRows={hotspotRows} maxVisible={6} />
          </div>
        )}
      </section>

      <section className="mt-6 rounded-lg border border-zinc-200 p-4">
        <h2 className="text-base font-semibold">1. 查一只基金</h2>
        <p className="mt-1 text-xs text-zinc-500">
          输入六位基金代码或名称，在基金列表中进入详情；进入后点击“开始评估”或“重新取数”才会取数并留存证据。
        </p>
        <form action="/search" method="get" className="mt-3 flex flex-wrap gap-2">
          <input type="hidden" name="type" value="fund" />
          <input
            name="q"
            required
            placeholder="如 110011 或 易方达"
            className="w-64 rounded border border-zinc-300 px-3 py-2 text-sm"
          />
          <button type="submit" className="rounded bg-zinc-900 px-4 py-2 text-sm text-white">
            搜索基金
          </button>
        </form>
      </section>

      <section className="mt-4 rounded-lg border border-zinc-200 p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-base font-semibold">2. 你的决策条件</h2>
          <Link href="/settings/profile" className="text-sm text-blue-600 hover:underline">
            编辑个人档案 →
          </Link>
        </div>
        {profileDegraded && (
          <p className="mt-2 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            个人档案本次读取异常：不把默认值当作你已确认的条件，无法完成档案适配。请刷新页面重试；持仓记录仍独立可用。
          </p>
        )}
        <dl className="mt-3 grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-xs text-zinc-500">投资期限</dt>
            <dd>{profileDegraded ? "读取失败，暂不能确认" : profile.investmentHorizon ? HORIZON_LABEL[profile.investmentHorizon] ?? profile.investmentHorizon : "未填写"}</dd>
          </div>
          <div>
            <dt className="text-xs text-zinc-500">风险承受</dt>
            <dd>{profileDegraded ? "读取失败，暂不能确认" : profile.riskTolerance ? RISK_LABEL[profile.riskTolerance] ?? profile.riskTolerance : "未填写"}</dd>
          </div>
          <div>
            <dt className="text-xs text-zinc-500">可承受最大回撤（历史口径）</dt>
            <dd>{profileDegraded ? "读取失败，暂不能确认" : profile.maxDrawdownPct === null ? "未填写" : `${profile.maxDrawdownPct}%`}</dd>
          </div>
        </dl>
        {missingProfile.length > 0 && (
          <p className="mt-2 text-xs text-amber-700">
            还缺：{missingProfile.join("、")}。缺失时适配只给“需补充信息”，不会替你推断风险偏好。
          </p>
        )}
      </section>

      <section id="positions" className="mt-4 rounded-lg border border-zinc-200 p-4">
        <h2 className="text-base font-semibold">3. 我的基金持仓（手动记录）</h2>
        <p className="mt-1 text-xs text-zinc-500">
          只用于核对期限、风险与成本集中度；不会自动交易，也不会同步券商或平台。未录入不等于确认零持仓。
        </p>
        <div className="mt-3">
          <FundPositionPanel initialItems={positions} />
        </div>
      </section>

      <section className="mt-4 rounded-lg border border-zinc-200 p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-base font-semibold">最近评估记录</h2>
          <span className="text-xs text-zinc-500">取最近 12 条，按基金归并，按最近核验时间倒序</span>
        </div>
        <p className="mt-1 text-xs text-zinc-500">
          这是可复核的评估证据，同一基金可有多条；个人条件变化不会改写事实记录。
        </p>
        {evaluationGroups.length === 0 ? (
          <p className="mt-3 text-sm text-zinc-500">还没有保存的评估。从上方搜索一只基金，在详情页开始第一次评估。</p>
        ) : (
          <ul className="mt-3 divide-y divide-zinc-100 text-sm">
            {evaluationGroups.map(({ code, latest, history }) => (
              <li key={code} className="py-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link
                    href={`/funds/${latest.code}?snapshot=${latest.id}`}
                    className="font-medium text-blue-700 hover:underline"
                  >
                    {latest.code}
                  </Link>
                  <span className="text-xs text-zinc-600">
                    {ASSESSMENT_LABEL[latest.status] ?? latest.status}
                    {" · 数据截至 "}
                    {latest.asOf ?? "未知"}
                    {" · 生成于 "}
                    {fmtTime(latest.createdAt)}
                    {" · 最近核验 "}
                    {fmtTime(latest.verifiedAt)}
                  </span>
                </div>
                {history.length > 0 && (
                  <details className="mt-2">
                    <summary className="cursor-pointer text-xs text-zinc-500 hover:text-zinc-800">
                      历史核验 {history.length} 条
                    </summary>
                    <ul className="mt-2 space-y-1.5 border-l border-zinc-200 pl-3">
                      {history.map((item) => (
                        <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <Link
                            href={`/funds/${item.code}?snapshot=${item.id}`}
                            className="text-blue-700 hover:underline"
                          >
                            查看 {fmtTime(item.verifiedAt)}
                          </Link>
                          <span className="text-zinc-500">
                            {ASSESSMENT_LABEL[item.status] ?? item.status}
                            {" · 数据截至 "}
                            {item.asOf ?? "未知"}
                            {" · 生成于 "}
                            {fmtTime(item.createdAt)}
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
      </section>

      <p className="mt-8 text-xs text-zinc-400">
        评估快照记录当时可得的事实、计算口径与数据缺口；历史收益和回撤不代表未来表现。
        本页与智能助手输出仅供个人研究参考，不构成投资建议。
      </p>
    </main>
  );
}
