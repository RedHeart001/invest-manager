// @vitest-environment node

import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  watchFindMany: vi.fn(),
  productFindMany: vi.fn(),
  listFundPositions: vi.fn(),
  fetchQuotesByType: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: { watchlist: { findMany: mocks.watchFindMany }, product: { findMany: mocks.productFindMany } } }));
vi.mock("@/lib/fund-positions", () => ({ listFundPositions: mocks.listFundPositions }));
vi.mock("@/lib/quote-enrich", () => ({ fetchQuotesByType: mocks.fetchQuotesByType }));
vi.mock("./FundWatchlistClient", () => ({
  default: (props: Record<string, unknown>) => <div data-client="true" data-props={JSON.stringify(props)} />,
}));

import WatchlistPage, { dynamic as routeDynamic } from "./page";

const position = {
  id: "p1", code: "000001", shares: 100, avgCost: 1.5,
  confirmedAt: "2026-12-20T00:00:00.000Z", note: null, updatedAt: "2026-12-28T16:00:00.000Z",
};
function propsOf(markup: string): Record<string, any> {
  const m = markup.match(/data-props="([^"]+)"/);
  if (!m) throw new Error("missing client props");
  return JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, "&"));
}
async function load() {
  return propsOf(renderToStaticMarkup(await WatchlistPage()));
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.watchFindMany.mockResolvedValue([]);
  mocks.productFindMany.mockResolvedValue([]);
  mocks.listFundPositions.mockResolvedValue([]);
  mocks.fetchQuotesByType.mockResolvedValue(new Map());
});

describe("自选基金页 /watchlist", () => {
  it("只读取基金关注行，与手动持仓按代码合并并补全名称和行情", async () => {
    expect(routeDynamic).toBe("force-dynamic");
    mocks.watchFindMany.mockResolvedValue([{ code: "110022", name: "易方达消费", createdAt: new Date("2026-12-29T00:00:00Z") }]);
    mocks.listFundPositions.mockResolvedValue([position]);
    mocks.productFindMany.mockResolvedValue([{ code: "000001", name: "华夏成长混合" }]);
    mocks.fetchQuotesByType.mockResolvedValue(new Map([["fund:110022", { price: 2.1, changePct: 0.5 }]]));
    const props = await load();
    expect(mocks.watchFindMany).toHaveBeenCalledWith({
      where: { type: "fund" }, orderBy: { createdAt: "desc" }, select: { code: true, name: true, createdAt: true },
    });
    expect(mocks.fetchQuotesByType).toHaveBeenCalledWith([{ type: "fund", code: "110022" }, { type: "fund", code: "000001" }]);
    expect(props.initialItems).toEqual([
      { code: "110022", name: "易方达消费", watched: true, position: null, price: 2.1, changePct: 0.5, currency: null, quoted: true },
      { code: "000001", name: "华夏成长混合", watched: false, position, price: null, changePct: null, currency: null, quoted: false },
    ]);
    expect(props.quotesAllMissing).toBe(false);
    expect(props.watchError).toBeNull();
    expect(props.positionsError).toBeNull();
  });

  it("关注读取失败仍展示手动持仓并明确告警", async () => {
    mocks.watchFindMany.mockRejectedValue(new Error("关注表不可用"));
    mocks.listFundPositions.mockResolvedValue([position]);
    const props = await load();
    expect(props.watchError).toBe("关注表不可用");
    expect(props.positionsError).toBeNull();
    expect(props.initialItems).toHaveLength(1);
    expect(props.initialItems[0]).toMatchObject({ code: "000001", watched: false });
  });

  it("持仓读取失败仍展示自选关注并明确告警", async () => {
    mocks.watchFindMany.mockResolvedValue([{ code: "110022", name: "易方达消费", createdAt: new Date("2026-12-29T00:00:00Z") }]);
    mocks.listFundPositions.mockRejectedValue(new Error("持仓表不可用"));
    const props = await load();
    expect(props.positionsError).toBe("持仓表不可用");
    expect(props.watchError).toBeNull();
    expect(props.initialItems).toHaveLength(1);
    expect(props.initialItems[0]).toMatchObject({ code: "110022", watched: true, position: null });
  });

  it("名称或行情读取失败降级为基金代码与 --，不误报整批行情失败", async () => {
    mocks.watchFindMany.mockResolvedValue([{ code: "110022", name: "", createdAt: new Date("2026-12-29T00:00:00Z") }]);
    mocks.productFindMany.mockRejectedValue(new Error("产品表不可用"));
    mocks.fetchQuotesByType.mockRejectedValue(new Error("数据服务不可用"));
    const props = await load();
    expect(props.initialItems[0]).toMatchObject({ code: "110022", name: "110022", price: null, quoted: false });
    expect(props.quotesAllMissing).toBe(true);
    expect(props.watchError).toBeNull();
  });

  it("没有任何基金时不请求名称和行情", async () => {
    const props = await load();
    expect(props.initialItems).toEqual([]);
    expect(mocks.productFindMany).not.toHaveBeenCalled();
    expect(mocks.fetchQuotesByType).not.toHaveBeenCalled();
    expect(props.quotesAllMissing).toBe(false);
  });
});
