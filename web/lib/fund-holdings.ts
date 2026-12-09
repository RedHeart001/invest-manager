// CR10-56：`/fund/holdings` 的空也有三态：有数／上游明确答空／这一轮取不到。
//
// 后两态在响应里都是 `holdings: []`，只能靠 `degraded`/`note` 分开。混说一句就会把
// "ETF 联接基金没有股票持仓"说成 amber「不可用」——与 CR9-26① 那句"列表失败却谎称已降级
// 至备源"同族。DS 侧（`akshare_provider.py::get_fund_holdings`）只在两年都**明确答空、
// 零异常**时才回空数组；任意一年失败仍走 degraded，页面这才能把两种事实说成两句话。

export type FundHoldingsResp = {
  code: string;
  degraded: boolean;
  note: string | null;
  quarter: string | null;
  holdings: { code: string; name: string; weight: number | null }[];
  source?: string;
};

export type HoldingsView =
  | {
      state: "ok";
      quarter: string | null;
      source: string | null;
      holdings: FundHoldingsResp["holdings"];
    }
  | { state: "empty"; text: string }
  | { state: "unavailable"; text: string };

/** 上游两年都明确答空时的中性文案（屏上文案归主人定：2026-12-09 选了带 ETF 联接提示这一版） */
export const HOLDINGS_EMPTY_TEXT = "该基金未披露股票持仓（ETF 联接基金通常只持有目标 ETF）";

/**
 * @param resp        ds 的响应；`null`＝这一轮压根没拿到（超时/抛错/不是场外基金）
 * @param fetchError  拿不到时的原因文字（与行业区同一口径）
 */
export function buildHoldingsView(
  resp: FundHoldingsResp | null,
  fetchError: string | null,
): HoldingsView {
  if (resp == null) return { state: "unavailable", text: fetchError ?? "数据源缺失" };
  if (Array.isArray(resp.holdings) && resp.holdings.length > 0) {
    return {
      state: "ok",
      quarter: resp.quarter || null,
      source: resp.source ?? null,
      holdings: resp.holdings,
    };
  }
  if (resp.degraded || resp.note) return { state: "unavailable", text: resp.note ?? "数据源缺失" };
  return { state: "empty", text: HOLDINGS_EMPTY_TEXT };
}
