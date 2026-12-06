// WP3：get_phase_analysis 必须返回"可能相关事件"，且与详情页同一套选日／收窄逻辑。
// 全部使用本地桩，不请求真实事件源。

import { beforeEach, describe, expect, it, vi } from "vitest";

const getKlineRange = vi.fn();
const detectPhases = vi.fn();
const fetchEvents = vi.fn();

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("./data-service", () => ({ dsGet: vi.fn() }));
vi.mock("./kline", () => ({
  getKlineRange: (...a: unknown[]) => getKlineRange(...a),
  normalizeRange: vi.fn(() => ({ end: "2026-12-06" })),
}));
vi.mock("./hotspots", () => ({ listDigests: vi.fn() }));
vi.mock("./phases", () => ({ detectPhases: (...a: unknown[]) => detectPhases(...a) }));
vi.mock("./research", () => ({ getLatestReport: vi.fn(), startResearch: vi.fn() }));
vi.mock("./search", () => ({ searchProducts: vi.fn() }));
vi.mock("./events", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./events")>();
  return { ...actual, fetchEvents: (...a: unknown[]) => fetchEvents(...a) };
});

import { executeTool } from "./tools";

const candles = [
  { date: "2026-12-01", open: 100, high: 101, low: 99, close: 100, volume: 1 },
  { date: "2026-12-02", open: 100, high: 102, low: 100, close: 101, volume: 1 },
  { date: "2026-12-03", open: 101, high: 105, low: 101, close: 105, volume: 1 },
  { date: "2026-12-04", open: 105, high: 105, low: 103, close: 104, volume: 1 },
  { date: "2026-12-05", open: 104, high: 104, low: 102, close: 103, volume: 1 },
];

function kline(rows = candles) {
  return {
    type: "stock",
    code: "600519",
    interval: "1d",
    valueOnly: false,
    flatOhlc: false,
    source: "test",
    candles: rows,
    phases: [],
    cachedDays: 0,
    fetchedDays: rows.length,
    note: null,
  };
}

const phase = {
  startDate: "2026-12-01",
  endDate: "2026-12-04",
  direction: "up" as const,
  changePct: 4,
  tradingDays: 3,
  label: "上涨",
};

function event(date: string, title: string) {
  return { date, title, source: "test", url: `https://example.test/${date}` };
}

describe("get_phase_analysis 事件归因（WP3）", () => {
  beforeEach(() => {
    getKlineRange.mockReset();
    detectPhases.mockReset();
    fetchEvents.mockReset();
    getKlineRange.mockResolvedValue(kline());
    detectPhases.mockReturnValue([phase]);
    fetchEvents.mockResolvedValue({ degraded: false, note: null, byDate: {} });
  });

  it("只保留阶段结束日与大波动日的事件（其余日期被收窄）", async () => {
    fetchEvents.mockResolvedValue({
      degraded: false,
      note: null,
      byDate: {
        "2026-12-01": [event("2026-12-01", "区间起点新闻")],
        "2026-12-02": [event("2026-12-02", "普通波动日新闻")],
        "2026-12-03": [event("2026-12-03", "单日大涨新闻")],
        "2026-12-04": [event("2026-12-04", "阶段转折新闻")],
      },
    });

    const r = await executeTool("get_phase_analysis", { type: "stock", code: "600519" });
    const data = r.data as {
      events: { date: string; title: string }[];
      phases: unknown[];
      eventsDegraded: boolean;
    };

    expect(r.ok).toBe(true);
    expect(data.phases).toHaveLength(1);
    expect(data.events.map((e) => e.date).sort()).toEqual(["2026-12-03", "2026-12-04"]);
    expect(data.events.map((e) => e.title).sort()).toEqual(["单日大涨新闻", "阶段转折新闻"]);
    expect(data.eventsDegraded).toBe(false);
    expect(r.summary).toContain("可能相关事件 2 条");
  });

  it("有阶段但无匹配事件 ⇒ ok=True、事件为空，不编造", async () => {
    const r = await executeTool("get_phase_analysis", { type: "stock", code: "600519" });
    const data = r.data as { events: unknown[]; eventsDegraded: boolean; eventsNote: string | null };
    expect(r.ok).toBe(true);
    expect(data.events).toEqual([]);
    expect(data.eventsDegraded).toBe(false);
    expect(data.eventsNote).toBeNull();
  });

  it("事件源失败 ⇒ 阶段仍返回，并保留 degraded/note", async () => {
    fetchEvents.mockResolvedValue({
      degraded: true,
      note: "新闻源不可达：timeout",
      byDate: {},
    });
    const r = await executeTool("get_phase_analysis", { type: "stock", code: "600519" });
    const data = r.data as {
      phases: unknown[];
      events: unknown[];
      eventsDegraded: boolean;
      eventsNote: string | null;
    };
    expect(r.ok).toBe(true);
    expect(data.phases).toHaveLength(1);
    expect(data.events).toEqual([]);
    expect(data.eventsDegraded).toBe(true);
    expect(data.eventsNote).toContain("新闻源不可达");
  });

  it("转债保留正股来路与 mapStatus（不让事件来路丢失）", async () => {
    fetchEvents.mockResolvedValue({
      degraded: false,
      note: null,
      byDate: { "2026-12-04": [event("2026-12-04", "正股公告")] },
      fromStock: { code: "600519", name: "贵州茅台" },
      mapStatus: "ok",
    });
    const r = await executeTool("get_phase_analysis", { type: "bond", code: "110000" });
    const data = r.data as {
      fromStock?: { code: string; name: string | null };
      mapStatus?: string;
      events: unknown[];
    };
    expect(data.fromStock).toEqual({ code: "600519", name: "贵州茅台" });
    expect(data.mapStatus).toBe("ok");
    expect(data.events).toHaveLength(1);
  });

  it("基金等无事件源的缺口如实传递，不伪装成空新闻", async () => {
    fetchEvents.mockResolvedValue({
      degraded: true,
      note: "基金事件源（定期报告公告）暂未接入事件区，仅展示阶段划分",
      byDate: {},
    });
    const r = await executeTool("get_phase_analysis", { type: "fund", code: "110022" });
    const data = r.data as { eventsDegraded: boolean; eventsNote: string | null };
    expect(r.ok).toBe(true);
    expect(data.eventsDegraded).toBe(true);
    expect(data.eventsNote).toContain("暂未接入事件区");
  });

  it("K 线不足 ⇒ 维持 ok=False，且不请求事件源", async () => {
    getKlineRange.mockResolvedValue(kline([candles[0]]));
    const r = await executeTool("get_phase_analysis", { type: "stock", code: "600519" });
    expect(r.ok).toBe(false);
    expect(fetchEvents).not.toHaveBeenCalled();
  });
});
