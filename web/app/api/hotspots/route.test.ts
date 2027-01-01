import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ listDigests: vi.fn() }));
vi.mock("@/lib/hotspots", () => ({ listDigests: mocks.listDigests }));

import { GET } from "./route";

function request(path: string) {
  return new NextRequest(`http://localhost:3000${path}`);
}

beforeEach(() => {
  mocks.listDigests.mockReset().mockResolvedValue({ date: "2026-12-31", rows: [] });
});

describe("/api/hotspots 时间窗参数", () => {
  it("days=7 透传天数并默认取 30 条", async () => {
    const res = await GET(request("/api/hotspots?days=7"));
    expect(res.status).toBe(200);
    expect(mocks.listDigests).toHaveBeenCalledWith({ days: 7, limit: 30 });
    expect(await res.json()).toEqual({ date: "2026-12-31", rows: [] });
  });

  it("days=7&limit=100 原样透传", async () => {
    const res = await GET(request("/api/hotspots?days=7&limit=100"));
    expect(res.status).toBe(200);
    expect(mocks.listDigests).toHaveBeenCalledWith({ days: 7, limit: 100 });
  });

  it("单日 date 保持兼容，不传 days", async () => {
    const res = await GET(request("/api/hotspots?date=2026-12-30&limit=10"));
    expect(res.status).toBe(200);
    expect(mocks.listDigests).toHaveBeenCalledWith({ date: "2026-12-30", limit: 10 });
  });

  it("无参数时保持旧默认 limit=30", async () => {
    const res = await GET(request("/api/hotspots"));
    expect(res.status).toBe(200);
    expect(mocks.listDigests).toHaveBeenCalledWith({ limit: 30 });
  });

  it("date 与 days 互斥：同时传入 400 且不查库", async () => {
    const res = await GET(request("/api/hotspots?date=2026-12-30&days=7"));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "date 与 days 不能同时传入" });
    expect(mocks.listDigests).not.toHaveBeenCalled();
  });

  it.each(["0", "31", "1.5", "abc", "-1", ""])(
    "非法 days=%s 返回 400 且不查库",
    async (bad) => {
      const res = await GET(request(`/api/hotspots?days=${bad}`));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "days 必须是 1–30 的整数" });
      expect(mocks.listDigests).not.toHaveBeenCalled();
    },
  );

  it("days 边界 1 与 30 可接受", async () => {
    expect((await GET(request("/api/hotspots?days=1"))).status).toBe(200);
    expect((await GET(request("/api/hotspots?days=30"))).status).toBe(200);
    expect(mocks.listDigests).toHaveBeenNthCalledWith(1, { days: 1, limit: 30 });
    expect(mocks.listDigests).toHaveBeenNthCalledWith(2, { days: 30, limit: 30 });
  });

  it("listDigests 抛错时返回 500 错误信息", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.listDigests.mockRejectedValueOnce(new Error("db down"));
    const res = await GET(request("/api/hotspots?days=7"));
    expect(res.status).toBe(500);
    const body = (await res.json()) as { error: string };
    expect(body).toEqual({ error: "热点列表加载失败，请稍后重试" });
    expect(body.error).not.toContain("db down");
    errSpy.mockRestore();
  });

  it.each(["0", "201", "1.5", "abc", "-1", ""]) (
    "非法 limit=%s 返回 400 且不查库",
    async (bad) => {
      const res = await GET(request(`/api/hotspots?limit=${bad}`));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "limit 必须是 1–200 的整数" });
      expect(mocks.listDigests).not.toHaveBeenCalled();
    },
  );

  it("limit 边界 1 与 200 可接受", async () => {
    expect((await GET(request("/api/hotspots?limit=1"))).status).toBe(200);
    expect((await GET(request("/api/hotspots?limit=200"))).status).toBe(200);
    expect(mocks.listDigests).toHaveBeenNthCalledWith(1, { limit: 1 });
    expect(mocks.listDigests).toHaveBeenNthCalledWith(2, { limit: 200 });
  });

  it.each(["2026-02-31", "2026-13-01", "2026-1-1", "abc", ""]) (
    "非法 date=%s 返回 400 且不查库",
    async (bad) => {
      const res = await GET(request(`/api/hotspots?date=${bad}`));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "date 必须是合法日期（YYYY-MM-DD）" });
      expect(mocks.listDigests).not.toHaveBeenCalled();
    },
  );

  it("date 存在（含空值）与 days 同时传入即 400", async () => {
    for (const qs of ["date=2026-12-30&days=7", "date=&days=7"]) {
      const res = await GET(request(`/api/hotspots?${qs}`));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "date 与 days 不能同时传入" });
    }
    expect(mocks.listDigests).not.toHaveBeenCalled();
  });
});
