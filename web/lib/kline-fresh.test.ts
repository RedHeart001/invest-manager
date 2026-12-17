import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// P1-1（2026-12-17）：详情页 fresh 取数层。
// 覆盖：暖缓存每次强制尾刷新、超时/失败回退与 10 秒短退避、宽窄并行与回退、
// 切片重算、单飞、陈旧响应保护、历史终点不强制、头部缺口空响应不判失败。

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

import { detectPhases } from "./phases";
import {
  FRESH_BACKOFF_MS,
  FRESH_WAIT_MS,
  getFreshKlineRange,
  getFreshKlineSnapshot,
  getKlineRange,
} from "./kline";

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

const FIXED_NOW = Date.parse("2026-12-17T04:00:00.000Z"); // 北京时间 2026-12-17 12:00
let now = FIXED_NOW;
let db = new Map<string, Row>();
let seq = 0;

function nextCode(): string {
  seq += 1;
  return `FRESH-TEST-${seq}`;
}

function keyOf(type: string, code: string, iso: string): string {
  return `${type}:${code}:${iso}`;
}

function seed(
  type: string,
  code: string,
  iso: string,
  close = 10,
  opts: Partial<Pick<Row, "open" | "high" | "low" | "volume" | "source">> = {},
): void {
  db.set(keyOf(type, code, iso), {
    id: `${code}-${iso}`,
    type,
    code,
    date: new Date(`${iso}T00:00:00.000Z`),
    open: opts.open ?? close - 1,
    high: opts.high ?? close + 1,
    low: opts.low ?? close - 2,
    close,
    volume: opts.volume === undefined ? 100 : opts.volume,
    source: opts.source ?? "akshare",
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

function flatCandle(iso: string, close: number) {
  return { date: iso, open: close, high: close, low: close, close, volume: null };
}

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

beforeEach(() => {
  db = new Map();
  now = FIXED_NOW;
  vi.spyOn(Date, "now").mockImplementation(() => now);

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

afterEach(() => {
  vi.restoreAllMocks();
});

describe("P1-1 fresh 取数层", () => {
  it("暖缓存二次加载仍强制尾刷新（不再受 30 分钟复查窗口压制）", async () => {
    const code = nextCode();
    seed("stock", code, "2026-12-15", 10);
    seed("stock", code, "2026-12-16", 11);
    dsGet.mockResolvedValue({ source: "tencent", candles: [candle("2026-12-17", 12)] });

    const r1 = await getFreshKlineRange("stock", code, "2026-12-15", "2026-12-17");
    const r2 = await getFreshKlineRange("stock", code, "2026-12-15", "2026-12-17");

    expect(dsGet).toHaveBeenCalledTimes(2);
    expect(dsGet.mock.calls[0][2]).toBe(FRESH_WAIT_MS);
    expect(dsGet.mock.calls[1][2]).toBe(FRESH_WAIT_MS);
    expect(r1.candles.map((c) => c.date)).toEqual(["2026-12-15", "2026-12-16", "2026-12-17"]);
    expect(r2.candles.map((c) => c.date)).toEqual(["2026-12-15", "2026-12-16", "2026-12-17"]);
    expect(r2.note).toBeNull();
  });

  it("同日尾刷新：缓存末日已是今天也从缓存末日（含同日）回源并更新", async () => {
    const code = nextCode();
    seed("stock", code, "2026-12-16", 11);
    seed("stock", code, "2026-12-17", 12);
    dsGet.mockResolvedValue({ source: "tencent", candles: [candle("2026-12-17", 12.5)] });

    const r = await getFreshKlineRange("stock", code, "2026-12-16", "2026-12-17");

    expect(dsGet).toHaveBeenCalledTimes(1);
    expect(dsGet.mock.calls[0][1].start).toBe("20261217");
    expect(dsGet.mock.calls[0][1].end).toBe("20261217");
    expect(r.candles.find((c) => c.date === "2026-12-17")?.close).toBe(12.5);
  });

  it("失败隔离：fresh 失败不写默认 30 分钟 lastFailed，默认失败也不压制 fresh", async () => {
    const freshCode = nextCode();
    dsGet.mockRejectedValueOnce(new Error("data-service timeout after 5000ms"));
    const freshFail = await getFreshKlineRange("stock", freshCode, "2026-12-15", "2026-12-17");
    expect(freshFail.candles).toEqual([]);
    expect(freshFail.note).toContain("超时");

    // fresh 只写自己的 10 秒退避，默认 getKlineRange 立即仍会回源
    dsGet.mockResolvedValueOnce({ source: "akshare", candles: [candle("2026-12-15", 10)] });
    const defaultAfterFresh = await getKlineRange(
      "stock",
      freshCode,
      "2026-12-15",
      "2026-12-17",
    );
    expect(dsGet).toHaveBeenCalledTimes(2);
    expect(defaultAfterFresh.candles).toHaveLength(1);

    // 反向：默认路径失败写 lastFailed 后，fresh 立即加载仍会回源
    const defaultCode = nextCode();
    dsGet.mockRejectedValueOnce(new Error("data-service unreachable"));
    const defaultFail = await getKlineRange("stock", defaultCode, "2026-12-15", "2026-12-17");
    expect(defaultFail.note).toContain("失败");
    dsGet.mockResolvedValueOnce({ source: "akshare", candles: [candle("2026-12-15", 11)] });
    const freshAfterDefault = await getFreshKlineRange(
      "stock",
      defaultCode,
      "2026-12-15",
      "2026-12-17",
    );
    expect(dsGet).toHaveBeenCalledTimes(4);
    expect(freshAfterDefault.candles).toHaveLength(1);
  });

  it("超时回退缓存并标注截至日期；10 秒内不重试、过期立即重试、成功清除退避", async () => {
    const code = nextCode();
    seed("stock", code, "2026-12-15", 10);
    seed("stock", code, "2026-12-16", 11);
    dsGet
      .mockRejectedValueOnce(new Error("data-service timeout after 5000ms"))
      .mockResolvedValueOnce({ source: "tencent", candles: [candle("2026-12-17", 12)] });

    const r1 = await getFreshKlineRange("stock", code, "2026-12-15", "2026-12-17");
    expect(r1.candles).toHaveLength(2);
    expect(r1.note).toContain("超时");
    expect(r1.note).toContain("数据截至 2026-12-16");
    expect(dsGet).toHaveBeenCalledTimes(1);

    const r2 = await getFreshKlineRange("stock", code, "2026-12-15", "2026-12-17");
    expect(dsGet).toHaveBeenCalledTimes(1);
    expect(r2.note).toContain("退避");
    expect(r2.candles).toHaveLength(2);

    now += FRESH_BACKOFF_MS + 1;
    const r3 = await getFreshKlineRange("stock", code, "2026-12-15", "2026-12-17");
    expect(dsGet).toHaveBeenCalledTimes(2);
    expect(r3.candles).toHaveLength(3);
    expect(r3.note).toBeNull();

    // 成功清除退避：紧接着再加载仍强制刷新
    dsGet.mockResolvedValueOnce({ source: "tencent", candles: [candle("2026-12-17", 13)] });
    const r4 = await getFreshKlineRange("stock", code, "2026-12-15", "2026-12-17");
    expect(dsGet).toHaveBeenCalledTimes(3);
    expect(r4.candles[2].close).toBe(13);
  });

  it("冷缓存 stock 快照：宽窄并行 2 发，宽成功时图表与 PE 共用宽快照", async () => {
    const code = nextCode();
    const start = "2026-12-15";
    const end = "2026-12-17";
    const peStart = "2023-12-18";
    const peEnd = "2026-12-17";
    const wideStart = peStart.replaceAll("-", "");
    const narrowStart = start.replaceAll("-", "");

    dsGet.mockImplementation(async (_path: string, params: Record<string, string>) => {
      if (params.start === wideStart) {
        return {
          source: "akshare",
          candles: [
            candle("2024-01-02", 5),
            candle("2026-12-15", 10),
            candle("2026-12-16", 11),
            candle("2026-12-17", 12),
          ],
        };
      }
      return {
        source: "akshare",
        candles: [
          candle("2026-12-15", 10),
          candle("2026-12-16", 11),
          candle("2026-12-17", 12),
        ],
      };
    });

    const snap = await getFreshKlineSnapshot("stock", code, start, end, peStart, peEnd);

    expect(dsGet).toHaveBeenCalledTimes(2);
    expect(dsGet.mock.calls.map((c) => c[1].start).sort()).toEqual(
      [narrowStart, wideStart].sort(),
    );
    expect(snap.kline.candles.map((c) => c.date)).toEqual(["2026-12-15", "2026-12-16", "2026-12-17"]);
    expect(snap.peCandles.map((c) => c.date)).toEqual([
      "2024-01-02",
      "2026-12-15",
      "2026-12-16",
      "2026-12-17",
    ]);
    expect(snap.kline.cachedDays).toBe(0);
    expect(snap.kline.fetchedDays).toBe(0);
  });

  it("冷缓存宽失败/超时、窄成功：用窄结果出图，PE 为空", async () => {
    const code = nextCode();
    const start = "2026-12-15";
    const end = "2026-12-17";
    const peStart = "2023-12-18";
    const peEnd = "2026-12-17";
    const wideStart = peStart.replaceAll("-", "");

    dsGet.mockImplementation(async (_path: string, params: Record<string, string>) => {
      if (params.start === wideStart) {
        throw new Error("data-service timeout after 5000ms");
      }
      return {
        source: "akshare",
        candles: [candle("2026-12-15", 10), candle("2026-12-16", 11)],
      };
    });

    const snap = await getFreshKlineSnapshot("stock", code, start, end, peStart, peEnd);

    expect(dsGet).toHaveBeenCalledTimes(2);
    expect(snap.kline.candles.map((c) => c.date)).toEqual(["2026-12-15", "2026-12-16"]);
    expect(snap.peCandles).toEqual([]);
  });

  it("冷缓存宽窄都失败：显式空态并带失败说明", async () => {
    const code = nextCode();
    dsGet.mockRejectedValue(new Error("data-service unreachable"));

    const snap = await getFreshKlineSnapshot(
      "stock",
      code,
      "2026-12-15",
      "2026-12-17",
      "2023-12-18",
      "2026-12-17",
    );

    expect(snap.kline.candles).toEqual([]);
    expect(snap.peCandles).toEqual([]);
    expect(snap.kline.note).toContain("失败");
  });

  it("暖缓存 stock 快照只发 1 发 3 年宽刷新，切片重算 phases 且不泄露宽窗口计数", async () => {
    const code = nextCode();
    seed("stock", code, "2024-01-02", 5);
    seed("stock", code, "2026-12-15", 10);
    seed("stock", code, "2026-12-16", 11);
    dsGet.mockResolvedValue({ source: "tencent", candles: [candle("2026-12-17", 12)] });

    const snap = await getFreshKlineSnapshot(
      "stock",
      code,
      "2026-12-15",
      "2026-12-17",
      "2024-01-02",
      "2026-12-17",
    );

    expect(dsGet).toHaveBeenCalledTimes(1);
    // 从缓存末日（含同日）回源到 end，而不是重拉整个 3 年
    expect(dsGet.mock.calls[0][1].start).toBe("20261216");
    expect(dsGet.mock.calls[0][1].end).toBe("20261217");
    expect(snap.kline.candles.map((c) => c.date)).toEqual([
      "2026-12-15",
      "2026-12-16",
      "2026-12-17",
    ]);
    expect(snap.peCandles.map((c) => c.date)).toEqual([
      "2024-01-02",
      "2026-12-15",
      "2026-12-16",
      "2026-12-17",
    ]);
    expect(snap.kline.cachedDays).toBe(0);
    expect(snap.kline.fetchedDays).toBe(0);
    expect(snap.kline.phases).toEqual(
      detectPhases(snap.kline.candles.map((c) => ({ ...c, volume: c.volume ?? 0 }))),
    );
  });

  it("暖缓存 stock 宽刷新超时：仍用缓存宽快照出图与 PE，并标注数据截至日期", async () => {
    const code = nextCode();
    seed("stock", code, "2024-01-02", 5);
    seed("stock", code, "2026-12-15", 10);
    seed("stock", code, "2026-12-16", 11);
    dsGet.mockRejectedValueOnce(new Error("data-service timeout after 5000ms"));

    const snap = await getFreshKlineSnapshot(
      "stock",
      code,
      "2026-12-15",
      "2026-12-17",
      "2024-01-02",
      "2026-12-17",
    );

    expect(dsGet).toHaveBeenCalledTimes(1);
    expect(snap.kline.candles.map((c) => c.date)).toEqual(["2026-12-15", "2026-12-16"]);
    expect(snap.peCandles.map((c) => c.date)).toEqual([
      "2024-01-02",
      "2026-12-15",
      "2026-12-16",
    ]);
    expect(snap.kline.note).toContain("超时");
    expect(snap.kline.note).toContain("数据截至 2026-12-16");
  });

  it("切片重算 flatOhlc/valueOnly：宽窗口旧数据有波动，但图表切片四值相等", async () => {
    const code = nextCode();
    seed("stock", code, "2024-01-02", 6, { open: 5, high: 8, low: 4 });
    seed("stock", code, "2026-12-15", 10, { open: 10, high: 10, low: 10, volume: null });
    seed("stock", code, "2026-12-16", 10, { open: 10, high: 10, low: 10, volume: null });
    dsGet.mockResolvedValue({
      source: "tencent",
      candles: [flatCandle("2026-12-17", 10)],
    });

    const snap = await getFreshKlineSnapshot(
      "stock",
      code,
      "2026-12-15",
      "2026-12-17",
      "2024-01-02",
      "2026-12-17",
    );

    expect(snap.kline.flatOhlc).toBe(true);
    expect(snap.kline.valueOnly).toBe(true);
  });

  it("同范围并发 fresh 请求单飞：只发 1 次上游", async () => {
    const code = nextCode();
    seed("stock", code, "2026-12-15", 10);
    seed("stock", code, "2026-12-16", 11);
    let resolveDs!: (v: unknown) => void;
    dsGet.mockReturnValue(
      new Promise((resolve) => {
        resolveDs = resolve;
      }),
    );

    const p1 = getFreshKlineRange("stock", code, "2026-12-15", "2026-12-17");
    const p2 = getFreshKlineRange("stock", code, "2026-12-15", "2026-12-17");
    await new Promise((r) => setTimeout(r, 0));
    expect(dsGet).toHaveBeenCalledTimes(1);

    resolveDs({ source: "akshare", candles: [candle("2026-12-17", 12)] });
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1.candles).toHaveLength(3);
    expect(r2.candles).toHaveLength(3);
  });

  it("陈旧响应不覆盖缓存：回源最大日期早于缓存最大日期时保留缓存并标注", async () => {
    const code = nextCode();
    seed("stock", code, "2026-12-15", 10);
    seed("stock", code, "2026-12-16", 11);
    dsGet.mockResolvedValue({ source: "tencent", candles: [candle("2026-12-15", 99)] });

    const r = await getFreshKlineRange("stock", code, "2026-12-15", "2026-12-17");

    expect(executeRawUnsafe).not.toHaveBeenCalled();
    expect(r.candles.map((c) => c.close)).toEqual([10, 11]);
    expect(r.note).toContain("陈旧");

    const r2 = await getFreshKlineRange("stock", code, "2026-12-15", "2026-12-17");
    expect(dsGet).toHaveBeenCalledTimes(1);
    expect(r2.note).toContain("退避");
  });

  it("历史自定义终点不强制每次重刷：仍按默认 30 分钟窗口", async () => {
    const code = nextCode();
    seed("stock", code, "2026-11-09", 9);
    seed("stock", code, "2026-11-10", 10);
    seed("stock", code, "2026-11-11", 11);
    dsGet.mockResolvedValue({ source: "akshare", candles: [candle("2026-11-11", 11)] });

    const r1 = await getFreshKlineRange("stock", code, "2026-11-09", "2026-11-11");
    const r2 = await getFreshKlineRange("stock", code, "2026-11-09", "2026-11-11");

    expect(dsGet).toHaveBeenCalledTimes(1);
    expect(r1.candles).toHaveLength(3);
    expect(r2.candles).toHaveLength(3);
    expect(r2.note).toContain("增量复查窗口内");
  });

  it("头部缺口空响应按没有更早交易日处理，不写失败；30 分钟内不重复头补", async () => {
    const code = nextCode();
    seed("stock", code, "2026-12-15", 10);
    seed("stock", code, "2026-12-16", 11);
    dsGet.mockImplementation(async (_path: string, params: Record<string, string>) => {
      if (params.start === "20261201") {
        return { source: "akshare", candles: [] };
      }
      return { source: "akshare", candles: [candle("2026-12-17", 12)] };
    });

    const r1 = await getFreshKlineRange("stock", code, "2026-12-01", "2026-12-17");
    expect(dsGet).toHaveBeenCalledTimes(2);
    expect(r1.note).toContain("无更早交易日");
    expect(r1.note).not.toContain("失败");

    const r2 = await getFreshKlineRange("stock", code, "2026-12-01", "2026-12-17");
    expect(dsGet).toHaveBeenCalledTimes(3);
    expect(dsGet.mock.calls.filter((c) => c[1].start === "20261201")).toHaveLength(1);
    expect(r2.candles.map((c) => c.date)).toContain("2026-12-17");
  });
});
