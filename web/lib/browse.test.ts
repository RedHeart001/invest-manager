import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// CR10-55（12-07／12-08 自然复现）：分类浏览的陈旧说明必须与本次查询范围同源。
// 单类页只查了本类的 freshness 行；若 `staleNotes` 仍按全名单遍历，别的类今日失败时
// 会把"本页没查它"误判成"库里从未有过数据"，屏上凭空多出一条他类的 `unavailable`。
//
// 这条回归钉在 `browseProducts` 这一层，而不是只钉 `staleNotes` 的 `scope` 参数：
// 漏传作用域正是本次 bug 的形态，纯函数用例单独测不出。

const { count, findMany, groupBy, readSyncAttempt } = vi.hoisted(() => ({
  count: vi.fn(),
  findMany: vi.fn(),
  groupBy: vi.fn(),
  readSyncAttempt: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    product: {
      count: (...a: unknown[]) => count(...a),
      findMany: (...a: unknown[]) => findMany(...a),
      groupBy: (...a: unknown[]) => groupBy(...a),
    },
  },
}));

vi.mock("./sync-state", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./sync-state")>();
  return { ...actual, readSyncAttempt: () => readSyncAttempt() };
});

vi.mock("./quote-enrich", () => ({
  fetchQuotesByType: async () => new Map(),
}));

import { browseProducts } from "./browse";

const TODAY = "2026-10-02";

function bj(day: string, hhmm: string): Date {
  return new Date(`${day}T${hhmm}:00+08:00`);
}

/** `freshnessOfTypes` 拿到的 `groupBy` 原始行（`_max`／`_count` 形状与 Prisma 一致）。 */
function groupRow(type: string, day: string) {
  return {
    type,
    _max: { updatedAt: bj(day, "12:00"), snapshotAt: bj(day, "13:00"), lastPrice: 10 },
    _count: { _all: 1, snapshotAt: 1 },
  };
}

function syncAttempt() {
  return {
    date: TODAY,
    trigger: "daily",
    outcome: "partial_failed",
    at: `${TODAY}T02:31:00+08:00`,
    failed: { stock: { error: "boom" } },
    degraded: {},
    skipped: [],
    retry: null,
    source: "disk" as const,
    readError: null,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(bj(TODAY, "17:00"));
  count.mockReset();
  findMany.mockReset();
  groupBy.mockReset();
  readSyncAttempt.mockReset();
  readSyncAttempt.mockReturnValue(syncAttempt());
});

afterEach(() => vi.useRealTimers());

describe("CR10-55 分类浏览的陈旧说明按查询范围收窄", () => {
  it("单类页（hk）：stock 今日失败不得变成 hk 页上的 stock unavailable", async () => {
    count.mockResolvedValue(1);
    findMany.mockResolvedValue([
      {
        type: "hk",
        code: "00700",
        name: "腾讯控股",
        exchange: "HK",
        tags: "[]",
        lastPrice: 300,
        lastChangePct: 1.2,
      },
    ]);
    groupBy.mockResolvedValue([groupRow("hk", TODAY)]);

    const result = await browseProducts({
      type: "hk",
      sort: "changePct",
      order: "desc",
      page: 1,
      pageSize: 20,
    });

    expect(result.stale).toEqual([]);
    expect(result.staleMore).toBe(0);
    expect(groupBy).toHaveBeenCalledWith(expect.objectContaining({ where: { type: "hk" } }));
  });

  it("全量页（all）：同一轮 stock 失败仍要报 failed（收窄只发生在单类页）", async () => {
    count.mockResolvedValue(2);
    findMany.mockResolvedValue([
      {
        type: "stock",
        code: "600000",
        name: "浦发银行",
        exchange: "SH",
        tags: "[]",
        lastPrice: 10,
        lastChangePct: 0.5,
      },
      {
        type: "hk",
        code: "00700",
        name: "腾讯控股",
        exchange: "HK",
        tags: "[]",
        lastPrice: 300,
        lastChangePct: 1.2,
      },
    ]);
    groupBy.mockResolvedValue([groupRow("stock", "2026-10-01"), groupRow("hk", TODAY)]);

    const result = await browseProducts({
      type: "all",
      sort: "changePct",
      order: "desc",
      page: 1,
      pageSize: 20,
    });

    expect(result.stale).toEqual([
      {
        type: "stock",
        kind: "failed",
        since: "2026-10-01",
        dataAt: "2026-10-01",
        reason: "boom",
      },
    ]);
  });

  it("单类页本类真的 0 行：今日失败仍报 unavailable（不得连本类一起藏掉）", async () => {
    count.mockResolvedValue(0);
    findMany.mockResolvedValue([]);
    groupBy.mockResolvedValue([]);

    const result = await browseProducts({
      type: "stock",
      sort: "changePct",
      order: "desc",
      page: 1,
      pageSize: 20,
    });

    expect(result.stale).toEqual([
      { type: "stock", kind: "unavailable", since: "", reason: "boom" },
    ]);
  });
});
