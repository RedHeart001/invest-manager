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
    mocks.listDigests.mockRejectedValueOnce(new Error("db down"));
    const res = await GET(request("/api/hotspots?days=7"));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "db down" });
  });
});
