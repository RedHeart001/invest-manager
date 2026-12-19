import { beforeEach, describe, expect, it, vi } from "vitest";

// 2026-12-19：首页热点列表改「按 createdAt 最近 N 条（跨日）」；显式 date 仍按日过滤。
const findMany = vi.fn();

vi.mock("@/lib/prisma", () => ({
  prisma: {
    hotspotDigest: { findMany: (...a: unknown[]) => findMany(...a) },
  },
}));

import { listDigests } from "./hotspots";

const row = (id: string, date: string, createdAt: string) => ({
  id,
  date: new Date(`${date}T00:00:00.000Z`),
  title: `标题 ${id}`,
  summary: "",
  boardTags: "[]",
  sourceUrls: "[]",
  relatedCodes: "[]",
  newsSource: null,
  engine: null,
  degraded: false,
  note: null,
  createdAt: new Date(createdAt),
});

beforeEach(() => {
  findMany.mockReset();
});

describe("listDigests（默认按时间取最近 N 条，跨日）", () => {
  it("不传 date：按 createdAt 倒序取 take=limit，无 date 过滤；返回最新一行日期", async () => {
    findMany.mockResolvedValue([
      row("d2", "2026-12-19", "2026-12-19T08:30:00.000Z"),
      row("d1", "2026-12-18", "2026-12-18T08:30:00.000Z"),
    ]);
    const res = await listDigests({ limit: 30 });

    const args = findMany.mock.calls[0][0];
    expect(args.where).toBeUndefined();
    expect(args.orderBy).toEqual([{ createdAt: "desc" }, { id: "desc" }]);
    expect(args.take).toBe(30);

    expect(res.date).toBe("2026-12-19");
    expect(res.rows.map((r) => r.id)).toEqual(["d2", "d1"]);
    expect(res.rows.map((r) => r.date)).toEqual(["2026-12-19", "2026-12-18"]);
  });

  it("空库：返回 date=null 与空行", async () => {
    findMany.mockResolvedValue([]);
    const res = await listDigests({});
    expect(res).toEqual({ date: null, rows: [] });
    expect(findMany.mock.calls[0][0].take).toBe(30);
  });

  it("显式 date：仍按当日过滤（历史查询兼容）", async () => {
    findMany.mockResolvedValue([row("d1", "2026-12-18", "2026-12-18T08:30:00.000Z")]);
    const res = await listDigests({ date: "2026-12-18", limit: 10 });

    const args = findMany.mock.calls[0][0];
    expect(args.where).toEqual({ date: new Date("2026-12-18T00:00:00.000Z") });
    expect(args.take).toBe(10);
    expect(res.date).toBe("2026-12-18");
    expect(res.rows).toHaveLength(1);
  });

  it("limit 夹取到 1..100", async () => {
    findMany.mockResolvedValue([]);
    await listDigests({ limit: 999 });
    expect(findMany.mock.calls[0][0].take).toBe(100);
    findMany.mockReset();
    findMany.mockResolvedValue([]);
    await listDigests({ limit: 0 });
    expect(findMany.mock.calls[0][0].take).toBe(1);
  });
});
