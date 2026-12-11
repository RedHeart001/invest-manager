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
});
