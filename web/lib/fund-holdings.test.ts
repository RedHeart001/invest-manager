import { describe, expect, it } from "vitest";

import { HOLDINGS_EMPTY_TEXT, buildHoldingsView, type FundHoldingsResp } from "./fund-holdings";

// CR10-56：持仓空态的三态判据。
// 上游 ETF 联接／货币等基金两年都答空，与"这一轮取不到"在响应里都是 `holdings: []`；
// 只有 `degraded`/`note` 能分开。把后者说成前者＝把故障藏起来，把前者说成后者＝
// amber 误报（018392 在 2026-12-09 的样子）。

function resp(patch: Partial<FundHoldingsResp> = {}): FundHoldingsResp {
  return {
    code: "018392",
    degraded: false,
    note: null,
    quarter: null,
    holdings: [],
    ...patch,
  };
}

const HOLDINGS = [
  { code: "600519", name: "贵州茅台", weight: 5.1 },
  { code: "000858", name: "五粮液", weight: 3.2 },
];

describe("buildHoldingsView", () => {
  it("有持仓 ⇒ ok，并带出 quarter / source / holdings", () => {
    const v = buildHoldingsView(
      resp({ quarter: "2026年1季度", source: "akshare-fund-holdings", holdings: HOLDINGS }),
      null,
    );
    expect(v.state).toBe("ok");
    if (v.state !== "ok") return;
    expect(v.quarter).toBe("2026年1季度");
    expect(v.source).toBe("akshare-fund-holdings");
    expect(v.holdings).toEqual(HOLDINGS);
  });

  it("两年明确答空（degraded=false、note=null）⇒ empty，用中性文案而不是 amber「不可用」", () => {
    const v = buildHoldingsView(resp(), null);
    expect(v.state).toBe("empty");
    if (v.state !== "empty") return;
    expect(v.text).toBe(HOLDINGS_EMPTY_TEXT);
    expect(v.text).toContain("ETF 联接");
  });

  it("🔁 空数组但 degraded=true ⇒ unavailable，不许读成「未披露」", () => {
    const v = buildHoldingsView(resp({ degraded: true, note: "fund holdings failed: timeout" }), null);
    expect(v.state).toBe("unavailable");
    if (v.state !== "unavailable") return;
    expect(v.text).toBe("fund holdings failed: timeout");
  });

  it("🔁 空数组、degraded=false 但 note 有字 ⇒ 同样算这一轮坏了", () => {
    const v = buildHoldingsView(resp({ note: "fund holdings failed: 2026: boom" }), null);
    expect(v.state).toBe("unavailable");
  });

  it("整个响应没拿到 ⇒ unavailable，原因取调用方给的那一句", () => {
    const v = buildHoldingsView(null, "持仓获取失败");
    expect(v.state).toBe("unavailable");
    if (v.state !== "unavailable") return;
    expect(v.text).toBe("持仓获取失败");
  });

  it("没拿到且连原因都没有 ⇒ 落到「数据源缺失」，不许交空串上屏", () => {
    const v = buildHoldingsView(null, null);
    expect(v.state).toBe("unavailable");
    if (v.state !== "unavailable") return;
    expect(v.text).toBe("数据源缺失");
  });
});
