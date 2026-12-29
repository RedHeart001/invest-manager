import { describe, expect, it } from "vitest";

import { FUND_CODE_RE, parseFundPositionInput, positionCost, sumKnownCost } from "./fund-portfolio";

const NOW = new Date("2026-12-29T10:00:00.000Z");

describe("手动基金持仓校验", () => {
  it("接受六位基金代码、正份额、可选成本并把确认日期归一为 ISO", () => {
    const r = parseFundPositionInput({ code: "110022", shares: 1000.5, avgCost: "2.8", confirmedAt: "2026-12-28" }, NOW);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value).toMatchObject({ code: "110022", shares: 1000.5, avgCost: 2.8 });
      expect(r.value.confirmedAt).toBe("2026-12-28T00:00:00.000Z");
    }
  });

  it.each([
    ["11002", 100],
    ["110022 ", 0],
    ["110022", -1],
    ["110022", Number.NaN],
    ["110022", Number.POSITIVE_INFINITY],
  ])("拒绝非法代码或份额：%s / %s", (code, shares) => {
    expect(parseFundPositionInput({ code, shares }, NOW).ok).toBe(false);
  });

  it("拒绝非正成本、无效日期、未来确认；空成本与备注可缺", () => {
    expect(parseFundPositionInput({ code: "110022", shares: 1, avgCost: 0 }, NOW).ok).toBe(false);
    expect(parseFundPositionInput({ code: "110022", shares: 1, confirmedAt: "not-a-date" }, NOW).ok).toBe(false);
    expect(parseFundPositionInput({ code: "110022", shares: 1, confirmedAt: "2026-12-30T00:00:00Z" }, NOW).ok).toBe(false);
    const r = parseFundPositionInput({ code: "110022", shares: 1, avgCost: "", note: "  " }, NOW);
    expect(r.ok && r.value.avgCost).toBeNull();
    expect(r.ok && r.value.confirmedAt).toBe(NOW.toISOString());
  });

  it("缺少成本的持仓不伪造 0 成本，也不计入已知成本合计", () => {
    expect(positionCost({ shares: 100, avgCost: null })).toBeNull();
    expect(positionCost({ shares: 100, avgCost: 2.5 })).toBe(250);
    expect(sumKnownCost([{ code: "110022", shares: 100, avgCost: 2.5, confirmedAt: "", note: null }, { code: "000001", shares: 50, avgCost: null, confirmedAt: "", note: null }])).toBe(250);
  });

  it("代码正则不允许字母或七位数字", () => {
    expect(FUND_CODE_RE.test("110022")).toBe(true);
    expect(FUND_CODE_RE.test("110022a")).toBe(false);
    expect(FUND_CODE_RE.test("1100220")).toBe(false);
  });
});
