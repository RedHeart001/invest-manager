import { describe, expect, it } from "vitest";

import {
  FUND_STALE_DAYS,
  assertFundDossier,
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

describe("事实边界严格校验", () => {
  const parse = (mutate: (d: any) => void) => {
    const raw = structuredClone(dossier()) as any;
    mutate(raw);
    return () => assertFundDossier(raw, "110022");
  };

  it("完整事实通过校验并原样返回", () => {
    const raw = dossier();
    expect(assertFundDossier(raw, "110022")).toEqual(raw);
  });

  it("顶层结构、代码、状态与缺失可空字段均拒绝", () => {
    expect(() => assertFundDossier(null, "110022")).toThrow("基金事实响应不是对象");
    expect(() => assertFundDossier([], "110022")).toThrow("基金事实响应不是对象");
    expect(() => assertFundDossier(dossier(), "110020")).toThrow("基金事实响应的代码与请求不一致");
    expect(parse((d) => { d.status = "weird"; })).toThrow("基金事实响应状态无法识别");
    expect(parse((d) => { delete d.gaps; })).toThrow("基金事实响应缺少缺口或来源清单");
    expect(parse((d) => { d.sources = [1]; })).toThrow(/sources\[0\]/);
    expect(parse((d) => { delete d.note; })).toThrow(/基金事实格式无效：note/);
    expect(parse((d) => { d.degraded = "false"; })).toThrow(/degraded/);
    expect(parse((d) => { d.asOf = "2026-02-30"; })).toThrow(/asOf.*有效的 YYYY-MM-DD 日期/);
    expect(parse((d) => { delete d.identity; })).toThrow(/基金事实格式无效：identity/);
    expect(parse((d) => { delete d.performance; })).toThrow(/基金事实格式无效：performance/);
    expect(parse((d) => { delete d.disclosure; })).toThrow(/基金事实格式无效：disclosure/);
    expect(() => assertFundDossier({ ...dossier(), identity: "bad" }, "110022")).toThrow("基金基本信息格式无效");
    expect(() => assertFundDossier({ ...dossier(), performance: "bad" }, "110022")).toThrow("基金业绩格式无效");
  });

  it("基本信息与年费逐项校验类型、日期、范围和字段存在性", () => {
    expect(parse((d) => { delete d.identity.manager; })).toThrow(/identity\.manager/);
    expect(parse((d) => { d.identity.name = 123; })).toThrow(/identity\.name/);
    expect(parse((d) => { delete d.identity.supported; })).toThrow(/identity\.supported/);
    expect(parse((d) => { d.identity.supported = "yes"; })).toThrow(/identity\.supported/);
    expect(parse((d) => { d.identity.inceptionDate = "2025-02-29"; })).toThrow(/identity\.inceptionDate/);
    expect(parse((d) => { d.identity.annualFees.managementPct = -0.1; })).toThrow(/annualFees\.managementPct/);
    expect(parse((d) => { delete d.identity.annualFees.custodianPct; })).toThrow(/annualFees\.custodianPct/);
    expect(parse((d) => { d.identity.annualFees.salesServicePct = "0.2"; })).toThrow(/annualFees\.salesServicePct/);
  });

  it("业绩窗口拒绝基准漂移、缺失、重复、非有限数、负数回撤与小数天数", () => {
    expect(parse((d) => { d.performance.basis = "unit_nav"; })).toThrow(/performance\.basis/);
    expect(parse((d) => { delete d.performance.windows; })).toThrow("基金业绩格式无效");
    expect(parse((d) => { delete d.performance.peer; })).toThrow(/performance\.peer/);
    expect(parse((d) => { delete d.performance.windows[0].totalReturnPct; })).toThrow(/windows\[0\]\.totalReturnPct/);
    expect(parse((d) => { d.performance.windows[0].totalReturnPct = Number.NaN; })).toThrow(/windows\[0\]\.totalReturnPct/);
    expect(parse((d) => { d.performance.windows[0].maxDrawdownPct = -1; })).toThrow(/windows\[0\]\.maxDrawdownPct/);
    expect(parse((d) => { d.performance.windows[0].spanDays = 1.5; })).toThrow(/windows\[0\]\.spanDays.*整数/);
    expect(parse((d) => { d.performance.windows[0].observations = -1; })).toThrow(/windows\[0\]\.observations/);
    expect(parse((d) => { d.performance.windows[0].drawdownPeakDate = "2026-13-01"; })).toThrow(/windows\[0\]\.drawdownPeakDate/);
    expect(parse((d) => { d.performance.windows[0].recoveryDays = 0.5; })).toThrow(/windows\[0\]\.recoveryDays.*整数/);
    expect(parse((d) => { d.performance.windows[1].key = "1y"; })).toThrow(/windows\[1\]\.key.*不重复/);
    expect(parse((d) => { d.performance.windows[0].key = "5y"; })).toThrow(/windows\[0\]\.key/);
    expect(parse((d) => { d.performance.dataGaps = [{ reason: "缺" }]; })).toThrow(/dataGaps\[0\]\.date/);
  });

  it("同类样本与百分位超范围拒绝", () => {
    expect(parse((d) => { d.performance.peer.percentiles.oneYearPct = 101; })).toThrow(/peer\.percentiles\.oneYearPct/);
    expect(parse((d) => { d.performance.peer.percentiles.threeYearPct = -1; })).toThrow(/peer\.percentiles\.threeYearPct/);
    expect(parse((d) => { d.performance.peer.sampleSizes.oneYear = -3; })).toThrow(/peer\.sampleSizes\.oneYear/);
    expect(parse((d) => { delete d.performance.peer.percentiles.sinceInceptionPct; })).toThrow(/peer\.percentiles\.sinceInceptionPct/);
  });

  it("披露结构逐项校验，完整披露可通过", () => {
    const full = dossier({
      disclosure: {
        holdings: { quarter: "2026Q3", holdings: [{ code: "600519", name: "示例", weight: 9.9 }, { code: "000001", name: "未知权重", weight: null }] },
        industry: { asOf: "2026-09-30", items: [{ name: "制造业", weight: 55.2 }] },
        reports: [{ title: "2026 年第三季度报告", date: "2026-10-25", id: "1" }],
        announcements: [{ title: "人事变动", date: "2026-11-01", reportId: "2", category: "人事", listUrl: "https://example.com", sourceName: "示例来源" }],
      },
    });
    expect(assertFundDossier(full, "110022").disclosure).toEqual(full.disclosure);
    expect(parse((d) => { delete d.disclosure; })).toThrow(/disclosure/);
    expect(parse((d) => { d.disclosure = { holdings: null, reports: [], announcements: [] }; })).toThrow(/disclosure\.industry/);
    expect(parse((d) => { d.disclosure = { holdings: { quarter: "Q3", holdings: [{ code: "1", name: "x", weight: "9" }] }, industry: null, reports: [], announcements: [] }; })).toThrow(/disclosure\.holdings\.holdings\[0\]\.weight/);
    expect(parse((d) => { d.disclosure = { holdings: null, industry: { asOf: null, items: [{ name: "x", weight: -1 }] }, reports: [], announcements: [] }; })).toThrow(/disclosure\.industry\.items\[0\]\.weight/);
    expect(parse((d) => { d.disclosure = { holdings: null, industry: null, reports: [{ title: "x", date: "2026-01-01", id: 7 }], announcements: [] }; })).toThrow(/disclosure\.reports\[0\]\.id/);
    expect(parse((d) => { d.disclosure = { holdings: null, industry: null, reports: [], announcements: [{ title: "x", date: "", reportId: "1", category: "c", listUrl: "u" }] }; })).toThrow(/disclosure\.announcements\[0\]\.sourceName/);
  });
});

describe("档案读取失败时不做适配推断", () => {
  it("degraded 只报档案与持仓缺失，不产生风险、期限、回撤或限制冲突", () => {
    const s = assessFundSuitability(
      dossier(),
      assessFundDossier(dossier()),
      { ...profile, productRestrictions: ["不买行业主题基金"], degraded: true },
      [],
      now,
    );
    expect(s.missing).toEqual(["profile", "holdings"]);
    expect(s.status).toBe("needs_information");
    expect(s.reasons.some((r) => r.code === "profile" && r.severity === "blocker")).toBe(true);
    expect(s.reasons.some((r) => ["horizon", "risk", "drawdown", "restriction"].includes(r.code))).toBe(false);
  });

  it("即使默认档案里带有短期/保守/零回撤，也不据此判不适配", () => {
    const s = assessFundSuitability(
      dossier(),
      assessFundDossier(dossier()),
      { investmentHorizon: "short_term", riskTolerance: "conservative", maxDrawdownPct: 0, productRestrictions: [], degraded: true },
      [{ code: "110022", shares: 1000, avgCost: 2 }],
      now,
    );
    expect(s.status).toBe("needs_information");
    expect(s.missing).toEqual(["profile"]);
    expect(s.reasons.some((r) => r.severity === "blocker" && r.code !== "profile")).toBe(false);
    // 持仓集中度是独立事实，读取失败不抹掉。
    expect(s.reasons.some((r) => r.code === "concentration")).toBe(true);
  });

  it("数据本身不足仍优先判数据不足，不被档案读取失败覆盖", () => {
    const bad = dossier({ status: "unavailable", performance: null });
    const s = assessFundSuitability(bad, assessFundDossier(bad), { ...profile, degraded: true }, [], now);
    expect(s.status).toBe("insufficient_data");
    expect(s.missing).toEqual(["profile", "holdings"]);
    expect(s.reasons.some((r) => r.code === "data" && r.severity === "blocker")).toBe(true);
  });
});
