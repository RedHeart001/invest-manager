import { describe, expect, it } from "vitest";

import {
  FUND_STALE_DAYS,
  assessFundDossier,
  assessFundSuitability,
  freshnessOf,
  isFundCode,
  peerNote,
  type FundDossier,
  type FundWindow,
} from "./fund-facts";

const win = (key: FundWindow["key"], total: number | null, dd: number | null = 15, spanDays = 365): FundWindow => ({
  key, label: key, startDate: "2025-12-29", endDate: "2026-12-29", spanDays,
  totalReturnPct: total, annualizedReturnPct: total, annualizedVolatilityPct: 12,
  maxDrawdownPct: dd, drawdownPeakDate: "2026-03-01", drawdownTroughDate: "2026-04-01",
  recoveryDate: null, recoveryDays: null, observations: 244,
});

function dossier(over: Partial<FundDossier> = {}): FundDossier {
  return {
    code: "110022", asOf: "2026-12-29", status: "ok", degraded: false, note: null, source: "akshare",
    identity: {
      fullName: "示例基金", name: "示例基金", type: "股票型", inceptionDate: "2010-08-20",
      sizeText: "101.09亿元", sizeAsOf: "2026-09-30", manager: "张三", company: "示例基金公司",
      custodian: "示例银行", benchmark: "示例指数*85%+债券*15%", trackingTarget: null,
      annualFees: { managementPct: 1.2, custodianPct: 0.2, salesServicePct: null }, supported: true, unsupportedReason: null,
    },
    performance: {
      basis: "dividend_reinvested_nav_growth", startDate: "2010-08-20", endDate: "2026-12-29", observations: 3955,
      windows: [win("1y", 12.34), win("3y", 20), win("sinceInception", 300, 30, 5000)], dataGaps: [],
      peer: { group: "股票型", asOf: "2026-12-29", sampleSize: 1102, sampleSizes: { oneYear: 1080, threeYear: 900, sinceInception: 700 }, percentiles: { oneYearPct: 88.9, threeYearPct: 60, sinceInceptionPct: null } },
    },
    disclosure: null, gaps: [], sources: ["ak.fund_overview_em", "ak.fund_open_fund_info_em", "ak.fund_open_fund_rank_em"],
    ...over,
  };
}

const profile = { investmentHorizon: "long_term", riskTolerance: "balanced", maxDrawdownPct: 25, productRestrictions: [] };
const positions = [{ code: "000001", shares: 1000, avgCost: 2 }];
const now = new Date("2026-12-29T10:00:00Z");

describe("基金事实评价", () => {
  it("完整事实为 ok，并把费率未覆盖与历史非未来保证写入局限", () => {
    const a = assessFundDossier(dossier());
    expect(a.status).toBe("ok");
    expect(a.blockers).toEqual([]);
    expect(a.caveats.join("\n")).toContain("申购费、赎回费");
  });

  it("非评价范围、未识别类型、缺 1 年数据均不得给评价", () => {
    for (const d of [dossier({ identity: { ...dossier().identity!, supported: false, type: "货币型", unsupportedReason: "货币基金仅展示" } }), dossier({ identity: { ...dossier().identity!, supported: null, type: null } }), dossier({ performance: { ...dossier().performance!, windows: [win("1y", null)] } })]) {
      const a = assessFundDossier(d);
      expect(a.status).toBe("insufficient");
      expect(a.blockers.length).toBeGreaterThan(0);
    }
  });

  it("只有 1 年数据时为 partial，不冒充长期评价", () => {
    const a = assessFundDossier(dossier({ performance: { ...dossier().performance!, windows: [win("1y", 5), win("sinceInception", 5)] } }));
    expect(a.status).toBe("partial");
    expect(a.caveats.join("")).toContain("不足 3 年");
  });

  it("上游降级与数据缺口降为 partial，空值不补 0", () => {
    const gap = { date: "2024-01-02", reason: "当日增长率缺失" };
    const a = assessFundDossier(dossier({ status: "partial", degraded: true, note: "同类排名失败", performance: { ...dossier().performance!, windows: [win("1y", 5), win("3y", null)], dataGaps: [gap] } }));
    expect(a.status).toBe("partial");
    expect(a.caveats.join("\n")).toContain("当日增长率缺失");
    expect(a.caveats.join("\n")).toContain("同类排名失败");
  });

  it("同类百分位只读收益位置，不把它说成风险评价", () => {
    const notes = peerNote(dossier().performance!.peer);
    expect(notes).toHaveLength(2);
    expect(notes.join("")).toContain("非风险排名");
  });
});

describe("条件适配", () => {
  const okDossier = dossier();
  const okAssessment = assessFundDossier(okDossier);

  it("档案缺风险、期限、回撤且无持仓时只要求补信息", () => {
    const s = assessFundSuitability(okDossier, okAssessment, { investmentHorizon: null, riskTolerance: null, maxDrawdownPct: null }, [], now);
    expect(s.status).toBe("needs_information");
    expect(s.missing).toEqual(["investmentHorizon", "riskTolerance", "maxDrawdownPct", "holdings"]);
  });

  it("稳健型 + 权益类、保守期限为短期时明确不适配", () => {
    const s1 = assessFundSuitability(okDossier, okAssessment, { ...profile, riskTolerance: "conservative" }, positions, now);
    expect(s1.status).toBe("not_suitable");
    expect(s1.reasons.some((r) => r.code === "risk" && r.severity === "blocker")).toBe(true);
    const s2 = assessFundSuitability(okDossier, okAssessment, { ...profile, investmentHorizon: "short_term" }, positions, now);
    expect(s2.status).toBe("not_suitable");
    expect(s2.reasons.some((r) => r.code === "horizon" && r.severity === "blocker")).toBe(true);
  });

  it("历史最大回撤超过用户上限时阻塞，等于上限时只陈述历史不保证未来", () => {
    const d = dossier();
    const a = assessFundDossier(d);
    const over = assessFundSuitability(d, a, { ...profile, maxDrawdownPct: 20 }, positions, now);
    expect(over.status).toBe("not_suitable");
    expect(over.reasons.some((r) => r.code === "drawdown" && r.severity === "blocker")).toBe(true);
    const equal = assessFundSuitability(d, a, { ...profile, maxDrawdownPct: 30 }, positions, now);
    expect(equal.status).toBe("can_discuss_conditions");
    expect(equal.reasons.find((r) => r.code === "drawdown")?.message).toContain("不是未来最大亏损保证");
  });

  it("数据过期或不完整时不给条件式建议", () => {
    expect(freshnessOf("2026-12-19", now).stale).toBe(false);
    expect(freshnessOf("2026-12-18", now).stale).toBe(true);
    expect(FUND_STALE_DAYS).toBe(10);
    const old = dossier({ asOf: "2026-11-01" });
    // 回撤上限放宽到 40%，隔离验证据过期本身；默认样本成立以来回撤 30% 会先触发真实回撤冲突。
    const s = assessFundSuitability(old, assessFundDossier(old), { ...profile, maxDrawdownPct: 40 }, positions, now);
    expect(s.status).toBe("needs_information");
    expect(s.reasons.some((r) => r.code === "staleness" && r.severity === "blocker")).toBe(true);
    expect(freshnessOf("2026-12-30", now).reason).toContain("晚于当前日期");
  });

  it("基金占比按已知成本表达，不伪造市值占比", () => {
    const s = assessFundSuitability(okDossier, okAssessment, profile, [{ code: "110022", shares: 1000, avgCost: 3 }, { code: "000001", shares: 1000, avgCost: 1 }], now);
    const c = s.reasons.find((r) => r.code === "concentration")!;
    expect(c.message).toContain("75.0%");
    expect(c.message).toContain("不是市值占比");
  });

  it("仅基金代码为六位数字", () => {
    expect(isFundCode("110022")).toBe(true);
    expect(isFundCode("1100")).toBe(false);
    expect(isFundCode(110022)).toBe(false);
  });
});
