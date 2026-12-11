// R22 / A1：研报追问必须有界返回多空、风险、缺口与 asOf，而不是只回评级和摘要。
import { beforeEach, describe, expect, it, vi } from "vitest";

const getLatestReport = vi.fn();

vi.mock("./research", () => ({
  getLatestReport: (...a: unknown[]) => getLatestReport(...a),
  startResearch: vi.fn(),
}));

// tools 会连带加载热点／基金等模块；这里只测研报工具，不需要真实数据库。
vi.mock("./prisma", () => ({ prisma: {} }));

import { executeAgentTool } from "./gateway";
import type { ReportRow } from "./research";

function row(patch: Partial<ReportRow> & { fullReport?: ReportRow["fullReport"] } = {}): ReportRow {
  return {
    id: "r1",
    type: "stock",
    code: "600519",
    date: "2026-12-11",
    rating: "中性",
    summary: "估值合理，等待需求验证",
    status: "done",
    fullReport: {
      ok: true,
      rating: "中性",
      summary: "估值合理，等待需求验证",
      analysts: [
        { role: "基本面", view: "现金流稳定", points: ["营收增长", "毛利率持平", "需求待验证"] },
        { role: "技术面", view: "区间震荡", points: ["支撑 1500", "压力 1800"] },
      ],
      debate: { bull: ["高端酒需求韧性"], bear: ["渠道库存上升"], note: "分歧在需求持续性" },
      risk: ["需求不及预期", "渠道库存"],
      meta: {
        asOf: "2026-12-10",
        sources: ["akshare"],
        missingAnalysts: ["新闻情绪"],
        gaps: ["北向资金缺失"],
        degraded: false,
        note: null,
      },
    },
    error: null,
    updatedAt: "2026-12-11T08:00:00Z",
    ...patch,
  };
}

beforeEach(() => {
  getLatestReport.mockReset();
});

describe("get_research_report 证据契约", () => {
  it("返回多空、风险、缺口、时间、来源与分析师论点", async () => {
    getLatestReport.mockResolvedValue(row());
    const r = await executeAgentTool("get_research_report", { type: "stock", code: "600519" });
    expect(r.ok).toBe(true);
    const d = r.data as Record<string, unknown>;
    expect(d.rating).toBe("中性");
    expect(d.asOf).toBe("2026-12-10");
    expect(d.gaps).toEqual(["北向资金缺失"]);
    expect(d.missingAnalysts).toEqual(["新闻情绪"]);
    expect((d.analysts as { role: string }[])[0].role).toBe("基本面");
    expect((d.debate as { bull: string[] }).bull).toContain("高端酒需求韧性");
    expect((d.debate as { bear: string[] }).bear).toContain("渠道库存上升");
    expect(d.risks).toContain("需求不及预期");
    expect(d.sources).toContain("akshare");
  });

  it("没有 asOf 时回落研报日期，不冒充实时", async () => {
    getLatestReport.mockResolvedValue(
      row({ fullReport: { ok: true, rating: "中性", meta: { degraded: true, note: "news timeout" } } }),
    );
    const r = await executeAgentTool("get_research_report", { code: "600519" });
    const d = r.data as Record<string, unknown>;
    expect(d.asOf).toBe("2026-12-11");
    expect(d.degraded).toBe(true);
    expect(d.note).toBe("news timeout");
    expect(String(r.summary)).toContain("降级产出");
  });

  it("分析师论点、多空、风险与来源均有数量上限", async () => {
    const many = Array.from({ length: 10 }, (_, i) => ({
      role: `角色${i}`,
      view: "观点".repeat(300),
      points: Array.from({ length: 8 }, (_, j) => `要点${i}-${j}`.repeat(80)),
    }));
    getLatestReport.mockResolvedValue(
      row({
        fullReport: {
          ok: true,
          rating: "中性",
          analysts: many,
          debate: {
            bull: Array.from({ length: 10 }, (_, i) => `多${i}`.repeat(200)),
            bear: Array.from({ length: 10 }, (_, i) => `空${i}`.repeat(200)),
          },
          risk: Array.from({ length: 10 }, (_, i) => `风险${i}`.repeat(200)),
          meta: {
            asOf: "2026-12-10",
            sources: Array.from({ length: 20 }, (_, i) => `src${i}`),
            gaps: Array.from({ length: 20 }, (_, i) => `gap${i}`),
          },
        },
      }),
    );
    const r = await executeAgentTool("get_research_report", { code: "600519" });
    const d = r.data as {
      analysts: { view: string; points: string[] }[];
      debate: { bull: string[]; bear: string[] };
      risks: string[];
      sources: string[];
      gaps: string[];
    };
    expect(d.analysts.length).toBeLessThanOrEqual(5);
    expect(d.analysts[0].points.length).toBeLessThanOrEqual(3);
    expect(d.analysts[0].view.length).toBeLessThanOrEqual(401);
    expect(d.debate.bull.length).toBeLessThanOrEqual(3);
    expect(d.debate.bear.length).toBeLessThanOrEqual(3);
    expect(d.risks.length).toBeLessThanOrEqual(4);
    expect(d.sources.length).toBeLessThanOrEqual(8);
    expect(d.gaps.length).toBeLessThanOrEqual(6);
  });

  it("无研报、执行中、失败分别说清状态", async () => {
    getLatestReport.mockResolvedValueOnce(null);
    const none = await executeAgentTool("get_research_report", { code: "600519" });
    expect(none.ok).toBe(false);
    expect(none.summary).toContain("暂无研报");

    getLatestReport.mockResolvedValueOnce(row({ status: "running" }));
    const running = await executeAgentTool("get_research_report", { code: "600519" });
    expect(running.ok).toBe(true);
    expect(running.summary).toContain("执行中");

    getLatestReport.mockResolvedValueOnce(row({ status: "failed", error: "timeout" }));
    const failed = await executeAgentTool("get_research_report", { code: "600519" });
    expect(failed.ok).toBe(false);
    expect(failed.summary).toContain("timeout");
  });

  it("缺代码不发请求", async () => {
    const r = await executeAgentTool("get_research_report", { code: " " });
    expect(r.ok).toBe(false);
    expect(getLatestReport).not.toHaveBeenCalled();
  });
});
