import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";

// P1-1：`/api/kline` 只识别内部 `fresh=1`；默认调用仍走 getKlineRange。
const getKlineRange = vi.fn();
const getFreshKlineRange = vi.fn();

vi.mock("@/lib/kline", () => ({
  getKlineRange: (...a: unknown[]) => getKlineRange(...a),
  getFreshKlineRange: (...a: unknown[]) => getFreshKlineRange(...a),
  normalizeRange: (start: string | null, end: string | null) =>
    start || end
      ? { start: start ?? "2026-09-01", end: end ?? "2026-12-17" }
      : { start: "2026-09-18", end: "2026-12-17" },
}));

import { GET } from "./route";

function req(query: string) {
  const url = new URL(`http://localhost:3000/api/kline${query}`);
  return { nextUrl: { searchParams: url.searchParams } } as unknown as NextRequest;
}

describe("/api/kline fresh 分派（P1-1）", () => {
  beforeEach(() => {
    getKlineRange.mockReset();
    getFreshKlineRange.mockReset();
    getKlineRange.mockResolvedValue({ candles: [], note: "default" });
    getFreshKlineRange.mockResolvedValue({ candles: [], note: "fresh" });
  });

  it("不带 fresh 走 getKlineRange（默认 30 分钟路径不变）", async () => {
    const res = await GET(req("?type=stock&code=600519&interval=1d"));

    expect(getKlineRange).toHaveBeenCalledWith(
      "stock",
      "600519",
      "2026-09-18",
      "2026-12-17",
      "1d",
    );
    expect(getFreshKlineRange).not.toHaveBeenCalled();
    expect(res.status).toBe(200);
    expect((await res.json()).note).toBe("default");
  });

  it("fresh=1 走 getFreshKlineRange", async () => {
    const res = await GET(req("?type=stock&code=600519&interval=1d&fresh=1"));

    expect(getFreshKlineRange).toHaveBeenCalledWith(
      "stock",
      "600519",
      "2026-09-18",
      "2026-12-17",
      "1d",
    );
    expect(getKlineRange).not.toHaveBeenCalled();
    expect(res.status).toBe(200);
    expect((await res.json()).note).toBe("fresh");
  });

  it("fresh 其他值不触发 fresh 分派", async () => {
    await GET(req("?type=stock&code=600519&interval=1d&fresh=0"));

    expect(getKlineRange).toHaveBeenCalledTimes(1);
    expect(getFreshKlineRange).not.toHaveBeenCalled();
  });
});
