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

function request(path: string) {
  return new NextRequest(`http://localhost:3000${path}`);
}

beforeEach(() => {
  mocks.browseProducts.mockReset().mockResolvedValue({
    items: [], total: 0, page: 1, pageSize: 20, pages: 0, stale: [], staleMore: 0, snapshot: null,
  });
  mocks.searchProducts.mockReset().mockResolvedValue([]);
});

afterEach(() => {
  vi.restoreAllMocks();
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

  it("查询与浏览失败均返回固定安全文案，不泄露内部异常与密钥", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.searchProducts.mockRejectedValue(new Error("FTS5 error sk-secret123456"));
    const res = await GET(request("/api/search?q=样例"));
    const body = await res.json();
    expect(res.status).toBe(500);
    expect(body).toEqual({ error: "搜索失败，请稍后重试" });
    expect(JSON.stringify(body)).not.toContain("FTS5");
    expect(JSON.stringify(body)).not.toContain("sk-secret123456");

    mocks.browseProducts.mockRejectedValue(new Error("SQLITE_BUSY database locked"));
    const resBrowse = await GET(request("/api/search?type=fund"));
    const bodyBrowse = await resBrowse.json();
    expect(resBrowse.status).toBe(500);
    expect(bodyBrowse).toEqual({ error: "搜索失败，请稍后重试" });
    expect(JSON.stringify(bodyBrowse)).not.toContain("SQLITE_BUSY");
    const logged = log.mock.calls.flat().join(" ");
    expect(logged).not.toContain("sk-secret123456");
  });
});
