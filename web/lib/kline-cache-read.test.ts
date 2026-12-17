import { beforeEach, describe, expect, it, vi } from "vitest";

// P1-3（2026-12-17）：getKlineRange 暖缓存无写入时复用开头 cached，不重复 findMany。
// 覆盖：暖缓存无写入只读一次、冷缓存写入、头补成功、尾补成功、空响应、回源异常、upsert 异常保守重查。

const findMany = vi.fn();
const executeRawUnsafe = vi.fn();
const dsGet = vi.fn();

vi.mock("@/lib/prisma", () => ({
  prisma: {
    klineDaily: { findMany: (...a: unknown[]) => findMany(...a) },
    $executeRawUnsafe: (...a: unknown[]) => executeRawUnsafe(...a),
  },
}));
vi.mock("@/lib/data-service", () => ({ dsGet: (...a: unknown[]) => dsGet(...a) }));

import { getKlineRange } from "./kline";

type Row = {
  id: string;
  type: string;
  code: string;
  date: Date;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number | null;
  source: string;
};

let db = new Map<string, Row>();
let seq = 0;
let failExecute = false;

function nextCode(): string {
  seq += 1;
  return `P13-${Date.now()}-${seq}`;
}

function keyOf(type: string, code: string, iso: string): string {
  return `${type}:${code}:${iso}`;
}

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function seed(type: string, code: string, iso: string, close: number): void {
  db.set(keyOf(type, code, iso), {
    id: `${code}-${iso}`,
    type,
    code,
    date: new Date(`${iso}T00:00:00.000Z`),
    open: close - 1,
    high: close + 1,
    low: close - 2,
    close,
    volume: 100,
    source: "akshare",
  });
}

function candle(iso: string, close: number) {
  return {
    date: iso,
    open: close - 1,
    high: close + 1,
    low: close - 2,
    close,
    volume: 200,
  };
}

function rangeReads(): number {
  return findMany.mock.calls.filter((c) => !(c[0] as { select?: unknown } | undefined)?.select)
    .length;
}

beforeEach(() => {
  db = new Map();
  failExecute = false;
  findMany.mockReset();
  executeRawUnsafe.mockReset();
  dsGet.mockReset();

  findMany.mockImplementation(async (args: Record<string, unknown>) => {
    const where = args.where as {
      type: string;
      code: string;
      date: { gte?: Date; lte?: Date; in?: Date[] };
    };
    const select = args.select as { date?: boolean } | undefined;
    const rows = [...db.values()]
      .filter((r) => {
        if (r.type !== where.type || r.code !== where.code) return false;
        if (where.date.in) {
          return where.date.in.some((d) => d.getTime() === r.date.getTime());
        }
        return (
          r.date.getTime() >= (where.date.gte?.getTime() ?? -Infinity) &&
          r.date.getTime() <= (where.date.lte?.getTime() ?? Infinity)
        );
      })
      .sort((a, b) => a.date.getTime() - b.date.getTime());
    if (select?.date) return rows.map((r) => ({ date: r.date }));
    return rows.map((r) => ({ ...r }));
  });

  executeRawUnsafe.mockImplementation(async (sql: string, ...params: unknown[]) => {
    if (failExecute) throw new Error("sqlite busy");
    const isUpdate = String(sql).includes("DO UPDATE");
    for (let i = 0; i < params.length; i += 10) {
      const [id, type, code, ms, open, high, low, close, volume, source] = params.slice(i, i + 10) as [
        string,
        string,
        string,
        number,
        number,
        number,
        number,
        number,
        number | null,
        string,
      ];
      const date = new Date(ms);
      const iso = isoDate(date);
      const key = keyOf(type, code, iso);
      const existing = db.get(key);
      if (!existing) {
        db.set(key, { id, type, code, date, open, high, low, close, volume, source });
      } else if (isUpdate) {
        Object.assign(existing, { open, high, low, close, volume, source });
      }
    }
    return 0;
  });
});

describe("P1-3 getKlineRange 暖缓存复用 cached", () => {
  it("暖缓存无写入时 findMany 只调用一次，结果与回源后一致", async () => {
    const code = nextCode();
    seed("stock", code, "2026-11-11", 10);
    dsGet.mockResolvedValueOnce({ source: "akshare", candles: [candle("2026-11-11", 11)] });

    const first = await getKlineRange("stock", code, "2026-11-11", "2026-11-11");
    expect(first.candles[0].close).toBe(11);

    findMany.mockClear();
    executeRawUnsafe.mockClear();
    dsGet.mockClear();

    const second = await getKlineRange("stock", code, "2026-11-11", "2026-11-11");
    expect(dsGet).not.toHaveBeenCalled();
    expect(executeRawUnsafe).not.toHaveBeenCalled();
    expect(findMany).toHaveBeenCalledTimes(1);
    expect(second.candles.map((c) => c.date)).toEqual(["2026-11-11"]);
    expect(second.candles[0].close).toBe(11);
    expect(second.note).toContain("增量复查窗口内");
  });

  it("冷缓存整段回源写入后仍重查并返回写入行", async () => {
    const code = nextCode();
    dsGet.mockResolvedValue({
      source: "akshare",
      candles: [candle("2026-11-10", 10), candle("2026-11-11", 11)],
    });

    const r = await getKlineRange("stock", code, "2026-11-10", "2026-11-11");

    expect(rangeReads()).toBe(2);
    expect(r.candles.map((c) => c.date)).toEqual(["2026-11-10", "2026-11-11"]);
    expect(r.fetchedDays).toBe(2);
    expect(r.cachedDays).toBe(0);
  });

  it("头部缺口补全成功后重查并返回补齐后的行", async () => {
    const code = nextCode();
    seed("stock", code, "2026-11-10", 10);
    seed("stock", code, "2026-11-11", 11);
    dsGet.mockResolvedValue({ source: "akshare", candles: [candle("2026-11-05", 5)] });

    const r = await getKlineRange("stock", code, "2026-11-01", "2026-11-11");

    expect(dsGet).toHaveBeenCalledTimes(1);
    expect(rangeReads()).toBe(2);
    expect(r.candles.map((c) => c.date)).toEqual(["2026-11-05", "2026-11-10", "2026-11-11"]);
    expect(r.fetchedDays).toBe(1);
  });

  it("尾部复查成功后重查并返回新增/更新后的行", async () => {
    const code = nextCode();
    seed("stock", code, "2026-11-10", 10);
    seed("stock", code, "2026-11-11", 11);
    dsGet.mockResolvedValue({ source: "akshare", candles: [candle("2026-11-12", 12)] });

    const r = await getKlineRange("stock", code, "2026-11-10", "2026-11-12");

    expect(dsGet).toHaveBeenCalledTimes(1);
    expect(rangeReads()).toBe(2);
    expect(String(executeRawUnsafe.mock.calls[0][0])).toContain("DO UPDATE");
    expect(r.candles.map((c) => c.date)).toEqual(["2026-11-10", "2026-11-11", "2026-11-12"]);
    expect(r.fetchedDays).toBe(1);
  });

  it("冷缓存空响应不重查，仍进入 30 分钟失败窗口", async () => {
    const code = nextCode();
    dsGet.mockResolvedValue({ source: "akshare", candles: [] });

    const r1 = await getKlineRange("stock", code, "2026-11-10", "2026-11-11");
    expect(findMany).toHaveBeenCalledTimes(1);
    findMany.mockClear();
    const r2 = await getKlineRange("stock", code, "2026-11-10", "2026-11-11");

    expect(findMany).toHaveBeenCalledTimes(1);
    expect(dsGet).toHaveBeenCalledTimes(1);
    expect(r1.candles).toEqual([]);
    expect(r1.note).toContain("空数据");
    expect(r2.note).toContain("近期回源失败");
  });

  it("冷缓存回源异常不重查，返回空态并写失败窗口", async () => {
    const code = nextCode();
    dsGet.mockRejectedValue(new Error("upstream down"));

    const r = await getKlineRange("stock", code, "2026-11-10", "2026-11-11");

    expect(findMany).toHaveBeenCalledTimes(1);
    expect(r.candles).toEqual([]);
    expect(r.note).toContain("回源失败");
  });

  it("upsert 抛错保守重查（可能已部分写入）", async () => {
    const code = nextCode();
    dsGet.mockResolvedValue({ source: "akshare", candles: [candle("2026-11-10", 10)] });
    failExecute = true;

    const r = await getKlineRange("stock", code, "2026-11-10", "2026-11-11");

    expect(rangeReads()).toBe(2);
    expect(r.candles).toEqual([]);
    expect(r.note).toContain("回源失败");
  });
});
