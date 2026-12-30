// 评估记录按基金归并：每只基金最新一条在前，同基金其余记录按核验/生成时间倒序放进历史。
import type { FundEvaluationSummary } from "./fund-evaluation";

export type EvaluationGroup = {
  code: string;
  latest: FundEvaluationSummary;
  history: FundEvaluationSummary[];
};

export function timeOf(value: string | null): number {
  if (!value) return 0;
  const t = new Date(value).getTime();
  return Number.isNaN(t) ? 0 : t;
}

export function groupEvaluations(items: FundEvaluationSummary[]): EvaluationGroup[] {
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
    .sort((a, b) => timeOf(b.latest.verifiedAt) - timeOf(a.latest.verifiedAt) || a.code.localeCompare(b.code));
}

export function evaluationStatusLabel(status: string): string {
  return ({ ok: "数据可评估", partial: "部分可用（需看局限）", insufficient: "数据不足，不能用于建议" } as Record<string, string>)[status] ?? status;
}
