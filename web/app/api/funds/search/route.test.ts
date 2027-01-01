import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  browseProducts: vi.fn(),
  searchProducts: vi.fn(),
}));

vi.mock("@/lib/browse", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/browse")>();
  return { ...actual, browseProducts: mocks.browseProducts };
});
vi.mock("@/lib/search", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/search")>();
  return { ...actual, searchProducts: mocks.searchProducts };
});

import { GET } from "./route";

const browsePayload = {
  items: [{ type: "fund", code: "110022", name: "基金甲", exchange: null, tags: [], price: 1.2, changePct: 1 }],
  total: 1,
  page: 1,
  pageSize: 20,
  pages: 1,
  stale: [],
  staleMore: 0,
  snapshot: null,
};

function request(path: string) {
  return new NextRequest(`http://localhost:3000${path}`);
}

beforeEach(() => {
  mocks.browseProducts.mockReset().mockResolvedValue(browsePayload);
  mocks.searchProducts.mockReset().mockResolvedValue([
    { type: "fund", code: "110022", name: "基金甲", exchange: null, tags: [], score: 1 },
  ]);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("/api/funds/search 固定基金契约", () => {
  it("浏览忽略请求里的其他类型，只按 fund 取数", async () => {
    const res = await GET(request("/api/funds/search?type=stock&browse-sort=name&order=asc&page=2&pageSize=5"));
    expect(res.status).toBe(200);
    expect(mocks.browseProducts).toHaveBeenCalledWith({
      type: "fund",
      sort: "name",
      order: "asc",
      page: 2,
      pageSize: 5,
    });
    const body = await res.json();
    expect(body.browse).toBe(true);
    expect(body.type).toBe("fund");
    expect(body.items.map((item: { type: string }) => item.type)).toEqual(["fund"]);
  });

  it("关键词查询忽略 type=all/stock，只按 fund 查询并保留排序", async () => {
    mocks.searchProducts.mockResolvedValue([
      { type: "fund", code: "000001", name: "乙基金", exchange: null, tags: [], score: 1, changePct: 1 },
      { type: "fund", code: "110022", name: "甲基金", exchange: null, tags: [], score: 1, changePct: 2 },
    ]);
    const res = await GET(request("/api/funds/search?q=基金&type=stock&limit=30&sort=changePct&order=desc"));
    expect(res.status).toBe(200);
    expect(mocks.searchProducts).toHaveBeenCalledWith({ q: "基金", type: "fund", limit: 30 });
    const body = await res.json();
    expect(body.type).toBe("fund");
    expect(body.count).toBe(2);
    expect(body.results.map((item: { code: string }) => item.code)).toEqual(["110022", "000001"]);
  });

  it("查询失败返回固定 500 文案且不泄露内部错误", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.searchProducts.mockRejectedValue(new Error("SQLITE_ERROR: no such table: secret"));
    const res = await GET(request("/api/funds/search?q=基金"));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body).toEqual({ error: "搜索失败，请稍后重试" });
    expect(JSON.stringify(body)).not.toContain("SQLITE_ERROR");
    expect(log).toHaveBeenCalled();
  });
});
