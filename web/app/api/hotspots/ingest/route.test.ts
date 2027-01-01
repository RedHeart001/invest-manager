import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  ingestDigests: vi.fn(),
  countDigests: vi.fn(),
  backfillHotspotFundRelations: vi.fn(),
  broadcast: vi.fn(),
}));

vi.mock("@/lib/hotspots", () => ({
  ingestDigests: (...args: unknown[]) => mocks.ingestDigests(...args),
  countDigests: (...args: unknown[]) => mocks.countDigests(...args),
  backfillHotspotFundRelations: (...args: unknown[]) => mocks.backfillHotspotFundRelations(...args),
}));
vi.mock("@/lib/sse", () => ({
  broadcast: (...args: unknown[]) => mocks.broadcast(...args),
}));

import { GET, POST } from "./route";

const TOKEN = "hotspot-ingest-secret";

function req(
  body: unknown,
  headers: Record<string, string> = { "x-ingest-token": TOKEN },
): NextRequest {
  return {
    headers: new Headers(headers),
    nextUrl: new URL("http://localhost:3000/api/hotspots/ingest"),
    json: async () => body,
  } as unknown as NextRequest;
}

function digestRow() {
  return {
    id: "d1",
    date: "2026-12-30",
    title: "AI 算力景气",
    summary: "摘要",
    boardTags: ["AI"],
    sourceUrls: [],
    related: [{ type: "fund", code: "008888", name: "人工智能主题", board: "AI" }],
    newsSources: [],
    engine: "llm",
    degraded: false,
    note: null,
    createdAt: "2026-12-30T00:00:00.000Z",
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  process.env.INGEST_TOKEN = TOKEN;
  mocks.ingestDigests.mockResolvedValue({ inserted: 0, skipped: 0, rows: [] });
  mocks.countDigests.mockResolvedValue(3);
  mocks.backfillHotspotFundRelations.mockResolvedValue({ scanned: 0, updated: 0 });
});

afterEach(() => {
  delete process.env.INGEST_TOKEN;
  vi.restoreAllMocks();
});

describe("POST /api/hotspots/ingest 落库后回填基金关联", () => {
  it("顺序：落库 → 广播 → 回填 → 返回计数；响应字段形状不变", async () => {
    const log: string[] = [];
    mocks.ingestDigests.mockImplementation(async () => {
      log.push("ingest");
      return { inserted: 1, skipped: 0, rows: [digestRow()] };
    });
    mocks.broadcast.mockImplementation(() => log.push("broadcast"));
    mocks.backfillHotspotFundRelations.mockImplementation(async () => {
      log.push("backfill");
      return { scanned: 2, updated: 1 };
    });
    mocks.countDigests.mockImplementation(async () => {
      log.push("count");
      return 4;
    });

    const payload = { date: "2026-12-30", trigger: "manual", items: [{ title: "AI 算力景气", boardTags: ["AI"] }] };
    const res = await POST(req(payload));

    expect(res.status).toBe(200);
    expect(log).toEqual(["ingest", "broadcast", "backfill", "count"]);
    expect(mocks.broadcast).toHaveBeenCalledWith("digest", {
      date: "2026-12-30",
      trigger: "manual",
      rows: [digestRow()],
    });
    expect(mocks.backfillHotspotFundRelations).toHaveBeenCalledWith();
    expect(await res.json()).toEqual({ date: "2026-12-30", inserted: 1, skipped: 0, count: 4 });
  });

  it("空 items 请求被接受并触发回填：不广播、不报错，返回原响应形状", async () => {
    const payload = { date: "2026-12-30", items: [] };
    const res = await POST(req(payload));

    expect(res.status).toBe(200);
    expect(mocks.ingestDigests).toHaveBeenCalledWith(payload);
    expect(mocks.backfillHotspotFundRelations).toHaveBeenCalledTimes(1);
    expect(mocks.broadcast).not.toHaveBeenCalled();
    expect(mocks.countDigests).toHaveBeenCalledWith("2026-12-30");
    expect(await res.json()).toEqual({ date: "2026-12-30", inserted: 0, skipped: 0, count: 3 });
  });

  it("即使全部 item 因重复被跳过（rows 为空）也仍触发回填且不广播", async () => {
    mocks.ingestDigests.mockResolvedValue({ inserted: 0, skipped: 2, rows: [] });
    const res = await POST(req({ date: "2026-12-30", items: [{ title: "重复" }, { title: "重复" }] }));

    expect(res.status).toBe(200);
    expect(mocks.backfillHotspotFundRelations).toHaveBeenCalledTimes(1);
    expect(mocks.broadcast).not.toHaveBeenCalled();
    expect((await res.json()).skipped).toBe(2);
  });

  it("无 token/错误 token 返回 401，不落库、不广播、不回填", async () => {
    const noToken = await POST(req({ date: "2026-12-30", items: [] }, {}));
    const wrong = await POST(req({ date: "2026-12-30", items: [] }, { "x-ingest-token": "wrong" }));

    expect(noToken.status).toBe(401);
    expect(wrong.status).toBe(401);
    expect(await noToken.json()).toEqual({ error: "invalid ingest token" });
    expect(mocks.ingestDigests).not.toHaveBeenCalled();
    expect(mocks.broadcast).not.toHaveBeenCalled();
    expect(mocks.backfillHotspotFundRelations).not.toHaveBeenCalled();
  });

  it("非法 JSON 或落库失败时回填不执行，错误显式返回 400", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const badJson = {
      headers: new Headers({ "x-ingest-token": TOKEN }),
      json: async () => {
        throw new SyntaxError("bad json");
      },
    } as unknown as NextRequest;
    const badRes = await POST(badJson);
    expect(badRes.status).toBe(400);
    expect(mocks.backfillHotspotFundRelations).not.toHaveBeenCalled();

    mocks.ingestDigests.mockRejectedValue(new Error("invalid date (expect YYYY-MM-DD)"));
    const badDate = await POST(req({ date: "bad", items: [] }));
    expect(badDate.status).toBe(400);
    expect(await badDate.json()).toEqual({ error: "invalid date (expect YYYY-MM-DD)" });
    expect(mocks.backfillHotspotFundRelations).not.toHaveBeenCalled();
  });

  it("回填失败时显式返回 400 与固定安全文案，不误报为已落库成功", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.backfillHotspotFundRelations.mockRejectedValue(
      new Error("backfill failed sk-secret123456 http://user:pass@db.test/x"),
    );
    const res = await POST(req({ date: "2026-12-30", items: [] }));

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body).toEqual({ error: "热点入库失败" });
    expect(JSON.stringify(body)).not.toContain("backfill failed");
    const logged = log.mock.calls.flat().join(" ");
    expect(logged).toContain("[hotspots-ingest]");
    expect(logged).not.toContain("sk-secret123456");
    expect(logged).not.toContain("user:pass");
    expect(mocks.countDigests).not.toHaveBeenCalled();
  });
});

describe("GET /api/hotspots/ingest 计数契约不变", () => {
  it("合法 date 返回当天计数；非法 date 返回 400", async () => {
    const ok = await GET({
      nextUrl: new URL("http://localhost:3000/api/hotspots/ingest?date=2026-12-30"),
    } as unknown as NextRequest);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ date: "2026-12-30", count: 3 });

    const bad = await GET({
      nextUrl: new URL("http://localhost:3000/api/hotspots/ingest?date=bad"),
    } as unknown as NextRequest);
    expect(bad.status).toBe(400);
  });
});
