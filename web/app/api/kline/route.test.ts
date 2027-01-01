import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";
import { DataServiceError } from "@/lib/data-service";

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

afterEach(() => {
  vi.restoreAllMocks();
});

describe("/api/kline 失败语义", () => {
  it("DataServiceError 502 保留状态码，返回固定文案且不回显/记录敏感细节", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    getKlineRange.mockReset().mockRejectedValue(
      new DataServiceError("upstream exploded sk-secret123456 http://user:pass@ds.test/x", 502),
    );
    const res = await GET(req("?type=stock&code=600519&interval=1d"));
    const body = (await res.json()) as { error: string };
    expect(res.status).toBe(502);
    expect(body.error).toBe("K 线数据暂不可用，请稍后重试");
    expect(JSON.stringify(body)).not.toContain("sk-secret123456");
    const logged = log.mock.calls.flat().join(" ");
    expect(logged).toContain("[kline]");
    expect(logged).not.toContain("sk-secret123456");
    expect(logged).not.toContain("user:pass");
  });

  it("DataServiceError 501 保留 501，其它状态归 503", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    getKlineRange.mockReset().mockRejectedValueOnce(new DataServiceError("unsupported", 501));
    const res501 = await GET(req("?type=stock&code=600519&interval=1d"));
    expect(res501.status).toBe(501);
    expect((await res501.json()).error).toBe("K 线数据暂不可用，请稍后重试");

    getKlineRange.mockRejectedValueOnce(new DataServiceError("upstream 500", 500));
    const res503 = await GET(req("?type=stock&code=600519&interval=1d"));
    expect(res503.status).toBe(503);
    expect((await res503.json()).error).toBe("K 线数据暂不可用，请稍后重试");
  });

  it("非 DataServiceError → 500 固定文案，不泄露内部异常", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    getKlineRange.mockReset().mockRejectedValue(new Error("SQLITE_ERROR: no such table"));
    const res = await GET(req("?type=stock&code=600519&interval=1d"));
    const body = (await res.json()) as { error: string };
    expect(res.status).toBe(500);
    expect(body.error).toBe("K 线数据加载失败，请稍后重试");
    expect(body.error).not.toContain("SQLITE");
  });
});
