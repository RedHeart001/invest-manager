import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  dsPost: vi.fn(),
  backfillHotspotFundRelations: vi.fn(),
}));

vi.mock("@/lib/data-service", () => {
  class DataServiceError extends Error {
    status?: number;
    constructor(message: string, status?: number) {
      super(message);
      this.name = "DataServiceError";
      this.status = status;
    }
  }
  return {
    dsPost: (...args: unknown[]) => mocks.dsPost(...args),
    DataServiceError,
  };
});
vi.mock("@/lib/hotspots", () => ({
  backfillHotspotFundRelations: (...args: unknown[]) => mocks.backfillHotspotFundRelations(...args),
}));

import { DataServiceError } from "@/lib/data-service";
import { POST } from "./route";

function req(headers: Record<string, string> = {}): NextRequest {
  return {
    headers: new Headers(headers),
    nextUrl: { origin: "http://localhost:3000" },
  } as unknown as NextRequest;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.backfillHotspotFundRelations.mockResolvedValue({ scanned: 0, updated: 0 });
  mocks.dsPost.mockResolvedValue({ accepted: true, trigger: "manual-ui" });
});

afterEach(() => {
  delete process.env.ALLOWED_ORIGINS;
  vi.restoreAllMocks();
});

describe("POST /api/hotspots/run 抓取前回填基金关联", () => {
  it("顺序：抓取前先 await 回填，再调用 dsPost；参数与响应原样透传", async () => {
    const log: string[] = [];
    mocks.backfillHotspotFundRelations.mockImplementation(async () => {
      log.push("backfill");
      return { scanned: 1, updated: 1 };
    });
    mocks.dsPost.mockImplementation(async () => {
      log.push("run");
      return { accepted: true, trigger: "manual-ui", note: "started" };
    });

    const res = await POST(req());

    expect(res.status).toBe(200);
    expect(log).toEqual(["backfill", "run"]);
    expect(mocks.backfillHotspotFundRelations).toHaveBeenCalledWith();
    expect(mocks.dsPost).toHaveBeenCalledWith("/hotspots/run?trigger=manual-ui", {}, 240_000);
    expect(await res.json()).toEqual({ accepted: true, trigger: "manual-ui", note: "started" });
  });

  it("回填完成前不会发起抓取（backfill 是 await 的）", async () => {
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const log: string[] = [];
    mocks.backfillHotspotFundRelations.mockImplementation(async () => {
      await gate;
      log.push("backfill-done");
      return { scanned: 0, updated: 0 };
    });
    mocks.dsPost.mockImplementation(async () => {
      log.push("run");
      return { accepted: true };
    });

    const pending = POST(req());
    await Promise.resolve();
    expect(mocks.dsPost).not.toHaveBeenCalled();
    release?.();
    const res = await pending;
    expect(res.status).toBe(200);
    expect(log).toEqual(["backfill-done", "run"]);
  });

  it("跨站来源被拒绝 403：不回填、不抓取", async () => {
    const res = await POST(req({ origin: "https://evil.example", host: "localhost:3000" }));

    expect(res.status).toBe(403);
    expect(mocks.backfillHotspotFundRelations).not.toHaveBeenCalled();
    expect(mocks.dsPost).not.toHaveBeenCalled();
    expect((await res.json()).error).toContain("cross-site request blocked");
  });

  it("回填抛错时不发起抓取，显式返回 502 与固定安全文案，日志脱敏", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.backfillHotspotFundRelations.mockRejectedValue(
      new Error("db locked sk-secret123456 http://user:pass@db.test/x"),
    );

    const res = await POST(req());

    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body).toEqual({ error: "热点抓取失败，请稍后重试" });
    expect(JSON.stringify(body)).not.toContain("db locked");
    const logged = log.mock.calls.flat().join(" ");
    expect(logged).toContain("[hotspots-run]");
    expect(logged).not.toContain("sk-secret123456");
    expect(logged).not.toContain("user:pass");
    expect(mocks.dsPost).not.toHaveBeenCalled();
  });

  it("dsPost 失败保留原错误状态码，但返回固定安全文案（回填仍已执行）", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.dsPost.mockRejectedValue(new DataServiceError("upstream busy", 503));

    const res = await POST(req());

    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "热点抓取失败，请稍后重试" });
    expect(mocks.backfillHotspotFundRelations).toHaveBeenCalledTimes(1);
  });
});
