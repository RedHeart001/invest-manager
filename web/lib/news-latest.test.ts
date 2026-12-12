// R24 / 批1：最新资讯读取层——排序键、分页、重排、越界。
// 零真实数据库：`deps` 全部注入；只额外断言生 SQL 的字面形状。
import { describe, expect, it, vi } from "vitest";

vi.mock("./prisma", () => ({ prisma: {} }));

import { DEFAULT_LIMIT, MAX_LIMIT, getNewsLatest } from "./news-latest";
import { RETENTION_DAYS } from "./news-retention";

type Item = { id: string };

function row(id: string) {
  return {
    id,
    title: `标题-${id}`,
    summary: `摘录-${id}`,
    source: "cls",
    canonicalUrl: `https://example.test/${id}`,
    publishedAt: new Date("2026-12-11T08:30:00Z"),
    lastSeenAt: new Date("2026-12-11T09:00:00Z"),
    observations: [],
    tags: [],
  };
}

/** 造一个受控的 deps：rawIds 返回给定顺序，hydrate 故意乱序返回。 */
function deps(ids: string[], total = ids.length) {
  return {
    rawIds: vi.fn(async (limit: number, offset: number) => ids.slice(offset, offset + limit)),
    count: vi.fn(async () => total),
    // 故意反转，模拟 `in` 查询不保证顺序的真实行为。
    hydrate: vi.fn(async (want: string[]) => want.slice().reverse().map(row)),
  };
}

describe("getNewsLatest：分页与重排", () => {
  it("必须按 rawIds 的顺序重排（in 查询不保证返回顺序）", async () => {
    const d = deps(["a", "b", "c"]);
    const out = await getNewsLatest({ deps: d });
    expect(out.items.map((i) => i.id)).toEqual(["a", "b", "c"]);
  });

  it("offset 按 page／limit 推导：第 2 页取第二段", async () => {
    const ids = Array.from({ length: 30 }, (_, i) => `n${i}`);
    const d = deps(ids, 30);
    const out = await getNewsLatest({ page: 2, limit: 20, deps: d });
    expect(d.rawIds).toHaveBeenCalledWith(20, 20);
    expect(out.items.map((i) => i.id)).toEqual(ids.slice(20, 30));
  });

  it("hasMore：page*limit < total 才为 true", async () => {
    const d = deps(["a"], 45);
    expect((await getNewsLatest({ page: 1, limit: 20, deps: d })).hasMore).toBe(true);
    const d2 = deps(["a"], 20);
    expect((await getNewsLatest({ page: 1, limit: 20, deps: d2 })).hasMore).toBe(false);
  });

  it("缺省 page=1、limit=DEFAULT_LIMIT", async () => {
    const d = deps(["a"]);
    const out = await getNewsLatest({ deps: d });
    expect(out.page).toBe(1);
    expect(out.limit).toBe(DEFAULT_LIMIT);
    expect(d.rawIds).toHaveBeenCalledWith(DEFAULT_LIMIT, 0);
  });

  it("retentionDays 取自 RETENTION_DAYS，不写死 90", async () => {
    const out = await getNewsLatest({ deps: deps(["a"]) });
    expect(out.retentionDays).toBe(RETENTION_DAYS);
  });
});

describe("getNewsLatest：页码越界", () => {
  it("越界返回空列表 + 正确 total，不回落第 1 页、不报错", async () => {
    const d = deps([], 7);
    const out = await getNewsLatest({ page: 9, limit: 20, deps: d });
    expect(out.items).toEqual([]);
    expect(out.total).toBe(7);
    expect(out.page).toBe(9); // 不把用户点的页码悄悄改掉
    expect(out.hasMore).toBe(false);
    expect(d.hydrate).not.toHaveBeenCalled();
  });
});

describe("getNewsLatest：视图同源", () => {
  it("条目走 eventView（与简报证据链同一份映射）", async () => {
    const out = await getNewsLatest({ deps: deps(["a"]) });
    expect(out.items[0]).toEqual({
      id: "a",
      title: "标题-a",
      summary: "摘录-a",
      source: "cls",
      publishedAt: "2026-12-11T08:30:00.000Z",
      lastSeenAt: "2026-12-11T09:00:00.000Z",
      sources: [],
      tags: [],
    });
  });
});

describe("常量边界", () => {
  it("MAX_LIMIT 是 50，且 DEFAULT_LIMIT 不超过它", () => {
    expect(MAX_LIMIT).toBe(50);
    expect(DEFAULT_LIMIT).toBeLessThanOrEqual(MAX_LIMIT);
  });
});
