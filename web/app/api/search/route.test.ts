import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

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

function request(path: string) {
  return new NextRequest(`http://localhost:3000${path}`);
}

beforeEach(() => {
  mocks.browseProducts.mockReset().mockResolvedValue({
    items: [], total: 0, page: 1, pageSize: 20, pages: 0, stale: [], staleMore: 0, snapshot: null,
  });
  mocks.searchProducts.mockReset().mockResolvedValue([]);
});

describe("/api/search 旧接口兼容契约", () => {
  it("浏览未带 type 时仍查全部类型", async () => {
    const res = await GET(request("/api/search?browse-sort=changePct&order=desc"));
    expect(res.status).toBe(200);
    expect(mocks.browseProducts).toHaveBeenCalledWith({
      type: "all", sort: "changePct", order: "desc", page: 1, pageSize: 20,
    });
    expect((await res.json()).type).toBe("all");
  });

  it("查询仍按请求的 stock 类型透传，不被基金入口收窄影响", async () => {
    const res = await GET(request("/api/search?q=样例&type=stock&limit=8"));
    expect(res.status).toBe(200);
    expect(mocks.searchProducts).toHaveBeenCalledWith({ q: "样例", type: "stock", limit: 8 });
    expect((await res.json()).type).toBe("stock");
  });
});
