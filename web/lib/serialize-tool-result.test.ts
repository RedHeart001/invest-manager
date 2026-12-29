// R22 / A2：工具结果有界序列化——超长仍合法 JSON，风险／缺口／来源优先保留。
import { describe, expect, it } from "vitest";

import { serializeToolResult } from "./serialize-tool-result";
import type { ToolResult } from "./tools";

function parse(text: string): Record<string, unknown> {
  return JSON.parse(text) as Record<string, unknown>;
}

describe("serializeToolResult", () => {
  it("短结果原样保留并输出合法 JSON", () => {
    const r: ToolResult = { ok: true, summary: "现价 10 元", data: { price: 10 } };
    const text = serializeToolResult("get_quote", r);
    expect(parse(text)).toMatchObject({ ok: true, summary: "现价 10 元", data: { price: 10 } });
  });

  it("超长结果仍是合法 JSON，并带 truncated 标记", () => {
    const long = "长".repeat(1000);
    const r: ToolResult = {
      ok: true,
      summary: long,
      data: Array.from({ length: 40 }, (_, i) => ({ name: long, weight: i })),
    };
    const text = serializeToolResult("get_fund_holdings", r, { maxChars: 1200 });
    expect(() => JSON.parse(text)).not.toThrow();
    const obj = parse(text);
    expect(obj.truncated).toBe(true);
    expect(text.length).toBeLessThanOrEqual(1200);
  });

  it("研报：分析师、多空、风险、asOf 与缺口优先保留", () => {
    const r: ToolResult = {
      ok: true,
      summary: "评级：中性",
      data: {
        rating: "中性",
        asOf: "2026-12-11",
        degraded: true,
        missingAnalysts: ["新闻情绪"],
        gaps: ["北向资金缺失"],
        analysts: [
          { role: "技术", view: "区间震荡", points: ["支撑 10 元", "压力 12 元", "量能不足", "第四条"] },
        ],
        debate: { bull: ["现金流改善"], bear: ["估值偏高"], note: null },
        risks: ["需求不及预期", "原材料涨价", "汇率波动", "政策变化", "第五条"],
        sources: ["akshare"],
        padding: "X".repeat(20_000),
      },
    };
    const text = serializeToolResult("get_research_report", r, { maxChars: 1800 });
    const obj = parse(text);
    const data = obj.data as Record<string, unknown>;
    expect(data.rating).toBe("中性");
    expect(data.asOf).toBe("2026-12-11");
    expect(data.missingAnalysts).toContain("新闻情绪");
    expect(data.gaps).toContain("北向资金缺失");
    expect((data.analysts as { points: string[] }[])[0].points.length).toBeLessThanOrEqual(4);
    expect((data.risks as string[]).length).toBeLessThanOrEqual(5);
    expect(data.padding).toBeUndefined();
    expect(text.length).toBeLessThanOrEqual(1800);
  });

  it("极端超长时只保留摘要，仍然是合法 JSON", () => {
    const r: ToolResult = {
      ok: true,
      summary: "ok",
      data: Object.fromEntries(Array.from({ length: 80 }, (_, i) => [`k${i}`, "V".repeat(500)])),
    };
    const text = serializeToolResult("get_hotspots", r, { maxChars: 700 });
    const obj = parse(text);
    expect(obj.truncated).toBe(true);
    expect(text.length).toBeLessThanOrEqual(700);
    expect(obj.summary).toBe("ok");
  });

  it("基金评估超预算时先丢低优先级字段，保留快照、适配、业绩与日期", () => {
    const longText = "评".repeat(900);
    const r: ToolResult = {
      ok: true,
      summary: "读取评估快照 snap-fund-1",
      data: {
        snapshotId: "snap-fund-1",
        evidenceUrl: "/funds/110022?snapshot=snap-fund-1",
        code: "110022",
        methodologyVersion: "fund-evaluation-v1",
        methodologyCurrent: true,
        createdAt: "2026-12-29T14:00:00.000Z",
        verifiedAt: "2026-12-29T14:00:00.000Z",
        outcome: "created",
        reused: false,
        asOf: "2026-12-29",
        assessment: { level: "not_suitable", caveats: [longText] },
        suitability: { status: "not_suitable", reasons: [{ code: "max_drawdown", message: "回撤超过已填上限", actualPct: 40, limitPct: 35 }] },
        conditions: [{ code: "horizon", message: "仅可用于长期资金", met: true }],
        performance: {
          basis: "dividend_reinvested",
          startDate: "2010-08-20",
          endDate: "2026-12-26",
          observations: 3900,
          windows: Array.from({ length: 4 }, (_, i) => ({
            key: `w${i}`,
            label: `窗口${i}`,
            startDate: "2023-12-29",
            endDate: "2026-12-26",
            spanDays: 1093,
            observations: 720,
            totalReturnPct: 12.34,
            annualizedReturnPct: 4.56,
            annualizedVolatilityPct: 18.9,
            maxDrawdownPct: -40.12,
            drawdownPeakDate: "2024-01-01",
            drawdownTroughDate: "2024-09-18",
            recoveryDate: null,
            recoveryDays: null,
          })),
          dataGaps: [longText],
          peer: { rank: 100, total: 500, label: longText },
        },
        disclosure: {
          holdings: { quarter: "2026年3季度", top: Array.from({ length: 5 }, (_, i) => ({ code: `60000${i}`, name: longText, weight: 8 })) },
          industry: { asOf: "2026-09-30", top: Array.from({ length: 5 }, (_, i) => ({ name: longText, weight: 20 })) },
          reports: Array.from({ length: 3 }, (_, i) => ({ title: longText, date: `2026-0${i+1}-01`, url: longText })),
          announcements: Array.from({ length: 4 }, (_, i) => ({ title: longText, date: `2026-0${i+1}-01`, url: longText })),
        },
        identity: { name: "易方达消费行业股票A", fullName: longText, manager: longText, company: longText, benchmark: longText, founded: "2010-08-20" },
        gaps: [longText],
        sources: Array.from({ length: 5 }, () => ({ leg: "annual_fees" })),
        note: longText,
        debugTrace: "不属于证据的临时字段",
      },
    };

    const text = serializeToolResult("get_fund_evaluation", r);
    const obj = parse(text);
    const data = obj.data as Record<string, unknown>;
    expect(text.length).toBeLessThanOrEqual(4000);
    expect(obj.ok).toBe(true);
    expect(obj.summary).toBe("读取评估快照 snap-fund-1");
    expect(data.snapshotId).toBe("snap-fund-1");
    expect(data.evidenceUrl).toBe("/funds/110022?snapshot=snap-fund-1");
    expect(data.assessment).toMatchObject({ level: "not_suitable", caveats: [expect.stringContaining("…")] });
    expect(data.suitability).toMatchObject({ status: "not_suitable" });
    expect(data.conditions).toHaveLength(1);
    expect(data.asOf).toBe("2026-12-29");
    expect(data.methodologyVersion).toBe("fund-evaluation-v1");
    expect((data.performance as { windows: unknown[] }).windows).toHaveLength(4);
    const omitted = obj.omitted as string[];
    expect(omitted[0]).toBe("debugTrace");
    expect(omitted).toContain("code");
    expect(omitted).toContain("identity");
    for (const kept of ["snapshotId", "evidenceUrl", "assessment", "suitability", "conditions", "asOf", "methodologyVersion", "performance"]) {
      expect(omitted).not.toContain(kept);
    }
    expect(data.code).toBeUndefined();
    expect(data.identity).toBeUndefined();
  });
});
