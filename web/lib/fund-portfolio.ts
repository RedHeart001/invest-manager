// 手动基金持仓：只记录用户确认的份额与成本，不接交易账户、不算已实现盈亏。
// 纯校验放这里，BFF 与测试共用；不依赖 Prisma，避免进入客户端 bundle。

export const FUND_CODE_RE = /^\d{6}$/;

/** 输入校验失败（HTTP 400）；数据库等运行错误不得归入此类。 */
export class FundPositionValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FundPositionValidationError";
  }
}

export type FundPositionInput = {
  code: string;
  shares: number;
  avgCost: number | null;
  confirmedAt: string;
  note: string | null;
};

export type FundPositionView = FundPositionInput & { id: string; updatedAt: string };

type ParseResult =
  | { ok: true; value: FundPositionInput }
  | { ok: false; error: string };

function finitePositive(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v) && v > 0;
}

/** 份额必须 >0；均价可缺（缺时不能计算成本占比），有则必须 >0；日期不得是未来。 */
export function parseFundPositionInput(raw: unknown, now = new Date()): ParseResult {
  if (!raw || typeof raw !== "object") return { ok: false, error: "请求体必须是对象" };
  const b = raw as Record<string, unknown>;
  const code = String(b.code ?? "").trim();
  if (!FUND_CODE_RE.test(code)) return { ok: false, error: "基金代码必须是 6 位数字" };
  const shares = b.shares;
  if (!finitePositive(shares) || shares > 1e12) {
    return { ok: false, error: "持有份额必须是大于 0 的有限数字" };
  }
  let avgCost: number | null = null;
  if (b.avgCost !== undefined && b.avgCost !== null && String(b.avgCost).trim() !== "") {
    const n = typeof b.avgCost === "number" ? b.avgCost : Number(b.avgCost);
    if (!finitePositive(n) || n > 1e9) return { ok: false, error: "平均成本必须是大于 0 的有限数字" };
    avgCost = n;
  }
  let confirmedAt = now.toISOString();
  if (typeof b.confirmedAt === "string" && b.confirmedAt.trim()) {
    const d = new Date(b.confirmedAt);
    if (Number.isNaN(d.getTime())) return { ok: false, error: "确认日期无效" };
    // 允许 10 分钟时钟偏差，不接受未来确认。
    if (d.getTime() > now.getTime() + 10 * 60_000) {
      return { ok: false, error: "确认日期不能晚于当前时间" };
    }
    confirmedAt = d.toISOString();
  }
  let note: string | null = null;
  if (typeof b.note === "string" && b.note.trim()) note = b.note.trim().slice(0, 200);
  return { ok: true, value: { code, shares, avgCost, confirmedAt, note } };
}

/** 已确认成本金额；没有均价时返回 null（不是 0）。 */
export function positionCost(p: Pick<FundPositionInput, "shares" | "avgCost">): number | null {
  return p.avgCost == null ? null : p.shares * p.avgCost;
}

export function sumKnownCost(rows: FundPositionInput[]): number {
  return rows.reduce((s, p) => s + (positionCost(p) ?? 0), 0);
}
