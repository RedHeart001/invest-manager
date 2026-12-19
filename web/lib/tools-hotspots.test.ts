import { beforeEach, describe, expect, it, vi } from "vitest";

// 2026-12-19：get_hotspots 跟着列表改为「按时间最新 N 条」，summary 不再用单日口径。
const listDigests = vi.fn();

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("./data-service", () => ({ dsGet: vi.fn() }));
vi.mock("./kline", () => ({ getKlineRange: vi.fn(), normalizeRange: vi.fn(() => ({})) }));
vi.mock("./hotspots", () => ({ listDigests: (...a: unknown[]) => listDigests(...a) }));
vi.mock("./phases", () => ({ detectPhases: vi.fn() }));
vi.mock("./research", () => ({ getLatestReport: vi.fn(), startResearch: vi.fn() }));
vi.mock("./search", () => ({ searchProducts: vi.fn() }));

import { executeTool } from "./tools";

beforeEach(() => {
  listDigests.mockReset();
});

describe("get_hotspots（按时间取最新 5 条）", () => {
  it("summary 用最新时间而不是单个日期，参数仍限 5 条", async () => {
    listDigests.mockResolvedValue({
      date: "2026-12-19",
      rows: [
        {
          id: "d2",
          date: "2026-12-19",
          title: "最新热点",
          summary: "摘要",
          boardTags: ["半导体"],
          sourceUrls: [],
          related: [],
          newsSources: ["cls"],
          engine: "llm",
          degraded: false,
          note: null,
          createdAt: "2026-12-19T08:30:00.000Z", // 北京时间 16:30
        },
        {
          id: "d1",
          date: "2026-12-18",
          title: "昨日热点",
          summary: "摘要",
          boardTags: [],
          sourceUrls: [],
          related: [],
          newsSources: [],
          engine: "keyword",
          degraded: true,
          note: "降级",
          createdAt: "2026-12-18T08:30:00.000Z",
        },
      ],
    });

    const r = await executeTool("get_hotspots", {});
    expect(listDigests).toHaveBeenCalledWith({ limit: 5 });
    expect(r.ok).toBe(true);
    expect(r.summary).toBe("最近 2 条热点（最新 2026-12-19 16:30）");
  });

  it("无数据时仍回原空态文案", async () => {
    listDigests.mockResolvedValue({ date: null, rows: [] });
    const r = await executeTool("get_hotspots", {});
    expect(r.summary).toBe("暂无热点 digest 数据");
  });
});
