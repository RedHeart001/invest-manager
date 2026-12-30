import { describe, expect, it } from "vitest";
import { buildFundWatchlist } from "./fund-watchlist";
import type { FundPositionView } from "./fund-portfolio";

const pos = (code: string, updatedAt: string): FundPositionView => ({
  id: "p-" + code, code, shares: 100, avgCost: 1.5, confirmedAt: "2026-12-20T00:00:00.000Z", note: null, updatedAt,
});

describe("buildFundWatchlist", () => {
  it("按代码合并关注与持仓，保留两类独立事实", () => {
    const items = buildFundWatchlist({
      watches: [{ code: "110022", name: "易方达消费行业股票", createdAt: "2026-12-29T00:00:00.000Z" }],
      positions: [pos("110022", "2026-12-28T00:00:00.000Z"), pos("000001", "2026-12-27T00:00:00.000Z")],
      names: new Map([["000001", "华夏成长混合"]]),
    });
    expect(items.map((i) => i.code)).toEqual(["110022", "000001"]);
    expect(items[0]).toMatchObject({ name: "易方达消费行业股票", watched: true, position: { code: "110022" } });
    expect(items[1]).toMatchObject({ name: "华夏成长混合", watched: false, position: { code: "000001" } });
  });

  it("按关注或持仓的较新时间倒序，同时间按代码稳定排序", () => {
    const items = buildFundWatchlist({
      watches: [
        { code: "000001", name: "", createdAt: "2026-12-25T00:00:00.000Z" },
        { code: "000002", name: "", createdAt: "2026-12-26T00:00:00.000Z" },
      ],
      positions: [pos("000003", "2026-12-28T00:00:00.000Z")],
    });
    expect(items.map((i) => i.code)).toEqual(["000003", "000002", "000001"]);
    const tied = buildFundWatchlist({
      watches: [
        { code: "000002", name: "", createdAt: "2026-12-26T00:00:00.000Z" },
        { code: "000001", name: "", createdAt: "2026-12-26T00:00:00.000Z" },
      ],
      positions: [],
    });
    expect(tied.map((i) => i.code)).toEqual(["000001", "000002"]);
  });

  it("名称优先关注项、其次产品名称、最后代码", () => {
    const items = buildFundWatchlist({
      watches: [{ code: "110022", name: "  关注名  ", createdAt: "2026-12-26T00:00:00.000Z" }],
      positions: [pos("000001", "2026-12-26T00:00:00.000Z")],
      names: new Map([["110022", "产品名"], ["000001", "产品名二"]]),
    });
    expect(items.find((i) => i.code === "110022")?.name).toBe("关注名");
    expect(items.find((i) => i.code === "000001")?.name).toBe("产品名二");
  });

  it("行情缺失时价格为 null 且 quoted=false，不伪造成 0", () => {
    const items = buildFundWatchlist({
      watches: [{ code: "110022", name: "A", createdAt: "2026-12-26T00:00:00.000Z" }],
      positions: [],
      quotes: new Map([["fund:110022", { price: null, changePct: null }]]),
    });
    expect(items[0]).toMatchObject({ price: null, changePct: null, quoted: false });
  });

  it("有行情时保留价格、涨跌幅和币种", () => {
    const items = buildFundWatchlist({
      watches: [{ code: "110022", name: "A", createdAt: "2026-12-26T00:00:00.000Z" }],
      positions: [],
      quotes: new Map([["fund:110022", { price: 2.1234, changePct: -1.2, currency: "CNY" }]]),
    });
    expect(items[0]).toMatchObject({ price: 2.1234, changePct: -1.2, currency: "CNY", quoted: true });
  });
});
