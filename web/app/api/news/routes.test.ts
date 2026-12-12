import { beforeEach, describe, expect, it, vi } from "vitest";

const ingest = vi.fn(async () => ({ inserted: 1 }));
const brief = vi.fn(async () => ({ status: "done" }));
const feed = vi.fn(async () => ({ subscriptions: [] }));
const retention = vi.fn(async () => ({ evidenceLinks: 0 }));

vi.mock("@/lib/news-ingest", () => ({ ingestNewsItems: (...a: unknown[]) => ingest(...(a as [])) }));
vi.mock("@/lib/news-brief", () => ({ runNewsBriefs: (...a: unknown[]) => brief(...(a as [])) }));
vi.mock("@/lib/news-feed", () => ({ getNewsFeed: (...a: unknown[]) => feed(...(a as [])) }));
vi.mock("@/lib/news-retention", () => ({ cleanupNewsRetention: (...a: unknown[]) => retention(...(a as [])) }));

import { POST as ingestPost } from "./ingest/route";
import { POST as briefPost } from "./brief/route";
import { GET as feedGet } from "./feed/route";
import { POST as retentionPost } from "./retention/route";

function req(body: unknown, headers: Record<string, string> = {}, params = "") {
  return {
    json: async () => body,
    headers: new Headers(headers),
    nextUrl: {
      origin: "http://localhost:3000",
      searchParams: new URLSearchParams(params),
    },
  } as never;
}

beforeEach(() => {
  process.env.INGEST_TOKEN = "secret";
  ingest.mockClear();
  brief.mockClear();
  feed.mockClear();
  retention.mockClear();
});

describe("R23 / B4–B7 API 边界", () => {
  it("事件回调错误 token 被拒绝，正确 token 才落库", async () => {
    const bad = await ingestPost(req({ items: [{ title: "x" }] }, { "x-ingest-token": "wrong" }));
    expect(bad.status).toBe(401);
    expect(ingest).not.toHaveBeenCalled();

    const ok = await ingestPost(req({ items: [{ title: "x" }] }, { "x-ingest-token": "secret" }));
    expect(ok.status).toBe(200);
    expect(ingest).toHaveBeenCalledTimes(1);
  });

  it("事件回调把单批输入截到 500，防止无限 payload", async () => {
    await ingestPost(
      req({ items: Array.from({ length: 520 }, (_, i) => ({ title: `t${i}` })) }, { "x-ingest-token": "secret" }),
    );
    const payload = (ingest.mock.calls[0] as unknown[])[0] as { items: unknown[] };
    expect(payload.items).toHaveLength(500);
  });

  it("简报窗口越界被拒绝，合法窗口才生成", async () => {
    const bad = await briefPost(req({ windowEnd: "2020-01-01T00:00:00Z" }, { "x-ingest-token": "secret" }));
    expect(bad.status).toBe(400);
    expect(brief).not.toHaveBeenCalled();

    const ok = await briefPost(req({ windowEnd: new Date().toISOString() }, { "x-ingest-token": "secret" }));
    expect(ok.status).toBe(200);
    expect(brief).toHaveBeenCalledTimes(1);
  });

  it("feed 只接受 1..50 的 limit 与白名单游标", async () => {
    expect((await feedGet(req({}, {}, "limit=0"))).status).toBe(400);
    expect((await feedGet(req({}, {}, "limit=51"))).status).toBe(400);
    expect((await feedGet(req({}, {}, "cursor=bad cursor!"))).status).toBe(400);
    expect((await feedGet(req({}, {}, "limit=20&cursor=abc"))).status).toBe(200);
    expect(feed).toHaveBeenCalledTimes(1);
  });

  it("feed 的 date 严格校验，且不得与 windowEnd 同时出现", async () => {
    expect((await feedGet(req({}, {}, "date=2026/12/11"))).status).toBe(400);
    expect((await feedGet(req({}, {}, "date=2026-02-30"))).status).toBe(400);
    expect(
      (await feedGet(req({}, {}, "date=2026-12-11&windowEnd=2026-12-11T08:30:00Z"))).status,
    ).toBe(400);
    expect(feed).not.toHaveBeenCalled();
  });

  it("feed 的合法 date 透传给读取层", async () => {
    const res = await feedGet(req({}, {}, "date=2026-12-11"));
    expect(res.status).toBe(200);
    expect(feed).toHaveBeenCalledWith(expect.objectContaining({ date: "2026-12-11" }));
  });

  it("清理天数非法被拒绝", async () => {
    const r = await retentionPost(req({ days: 0 }, { "x-ingest-token": "secret" }));
    expect(r.status).toBe(400);
    expect(retention).not.toHaveBeenCalled();
  });
});
