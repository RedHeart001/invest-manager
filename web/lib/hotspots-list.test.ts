import { beforeEach, describe, expect, it, vi } from "vitest";

// 2026-12-19：首页热点列表改「按 createdAt 最近 N 条（跨日）」；显式 date 仍按日过滤。
const findMany = vi.fn();

vi.mock("@/lib/prisma", () => ({
  prisma: {
    hotspotDigest: { findMany: (...a: unknown[]) => findMany(...a) },
  },
}));

import { listDigests } from "./hotspots";
import { shiftIsoDate } from "./hotspot-window";
import { beijingToday } from "./time";

const row = (id: string, date: string, createdAt: string, publishedAt: Date | null = null) => ({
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
  publishedAt,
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

  it("limit 夹取到 1..200", async () => {
    findMany.mockResolvedValue([]);
    await listDigests({ limit: 999 });
    expect(findMany.mock.calls[0][0].take).toBe(200);
    findMany.mockReset();
    findMany.mockResolvedValue([]);
    await listDigests({ limit: 0 });
    expect(findMany.mock.calls[0][0].take).toBe(1);
    findMany.mockReset();
    findMany.mockResolvedValue([]);
    await listDigests({ limit: 1.5 });
    expect(findMany.mock.calls[0][0].take).toBe(1);
    findMany.mockReset();
    findMany.mockResolvedValue([]);
    await listDigests({ limit: Number.NaN });
    expect(findMany.mock.calls[0][0].take).toBe(30);
    findMany.mockReset();
    findMany.mockResolvedValue([]);
    await listDigests({ limit: Number.POSITIVE_INFINITY });
    expect(findMany.mock.calls[0][0].take).toBe(30);
  });

  it("非法日历 date 视为未传，不按进位后的日期查询", async () => {
    findMany.mockResolvedValue([]);
    const res = await listDigests({ date: "2026-02-31", limit: 10 });
    expect(findMany.mock.calls[0][0].where).toBeUndefined();
    expect(res.date).toBeNull();
  });

  it("合法 date 正常按当日过滤", async () => {
    findMany.mockResolvedValue([]);
    await listDigests({ date: "2024-02-29", limit: 10 });
    expect(findMany.mock.calls[0][0].where).toEqual({ date: new Date("2024-02-29T00:00:00.000Z") });
  });

  it("days=7：按北京时间今天起算 7 个自然日闭区间过滤，并保留 limit 截取", async () => {
    const today = beijingToday();
    const start = shiftIsoDate(today, -6);
    findMany.mockResolvedValue([row("d1", today, `${today}T08:30:00.000Z`)]);

    const res = await listDigests({ days: 7, limit: 200 });

    const args = findMany.mock.calls[0][0];
    expect(args.where).toEqual({
      date: {
        gte: new Date(`${start}T00:00:00.000Z`),
        lte: new Date(`${today}T00:00:00.000Z`),
      },
    });
    expect(args.orderBy).toEqual([{ createdAt: "desc" }, { id: "desc" }]);
    expect(args.take).toBe(200);
    expect(res.date).toBe(today);
  });

  it("date 优先于 days：显式 date 时只按当日过滤", async () => {
    findMany.mockResolvedValue([]);
    await listDigests({ date: "2026-12-18", days: 7 });
    expect(findMany.mock.calls[0][0].where).toEqual({
      date: new Date("2026-12-18T00:00:00.000Z"),
    });
  });

  it("order=message：不向数据库传 orderBy/take，取回后按消息时间倒序再截取 limit", async () => {
    const today = beijingToday();
    findMany.mockResolvedValue([
      row("missing", today, `${today}T09:00:00.000Z`),
      row("old", today, `${today}T01:00:00.000Z`, new Date(`${today}T01:00:00.000Z`)),
      row("new", today, `${today}T02:00:00.000Z`, new Date(`${today}T03:00:00.000Z`)),
    ]);

    const res = await listDigests({ date: today, limit: 2, order: "message" });

    const args = findMany.mock.calls[0][0];
    expect(args.orderBy).toBeUndefined();
    expect(args.take).toBeUndefined();
    expect(res.rows.map((r) => r.id)).toEqual(["new", "old"]);
    expect(res.rows[0].publishedAt).toBe(`${today}T03:00:00.000Z`);
  });

  it("publishedAt 读侧映射：Date 转 ISO，缺失/空值保持 null", async () => {
    findMany.mockResolvedValue([
      row("a", "2026-12-18", "2026-12-18T08:30:00.000Z", new Date("2026-12-18T07:00:00.000Z")),
      { ...row("b", "2026-12-18", "2026-12-18T08:30:00.000Z"), publishedAt: undefined },
      { ...row("c", "2026-12-18", "2026-12-18T08:30:00.000Z"), publishedAt: null },
    ]);
    const res = await listDigests({ date: "2026-12-18" });
    expect(res.rows.map((r) => r.publishedAt)).toEqual([
      "2026-12-18T07:00:00.000Z",
      null,
      null,
    ]);
  });
});
