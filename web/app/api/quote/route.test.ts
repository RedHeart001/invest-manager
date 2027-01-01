/**
 * #63（2026-10-12）离线单测：`/api/quote` 这条 BFF 腿的**预算与失败语义**。
 *
 * 为什么单独一个文件：本仓库既有 route 测试只覆盖 `research/ingest`／`watchlist`／
 * `market/refresh`，而 `/api/quote` 是**全局最热**的一条代理腿，此前：
 *   ① 预算写死 15s，与 ds 侧一条 stock `get_quote` 的最坏路径（`_em_request` 的
 *      `acquire()` 默认 20s ＋ 多 host 两轮 × 每发 15s）差一个量级 ⇒ 上游抖动时
 *      多 host 降级还没跑完就被掐断；
 *   ② 裸 `catch {}` 把「超时」与「连不上」压成同一句「服务没启动」（违 R16；
 *      10-11 夜 R13 实测字面 `code=600519 503 in 15792ms`，ds 侧同发 12 次全 200）。
 *
 * ⚠️ 断言打在**接线面**（真的传给 `fetch` 的那个毫秒数、真的回给调用方的文案），
 * 而不是只调纯函数——#38 那一课：纯函数绿不等于循环用了它。
 *
 * 运行方式（零出网、不起服务）：
 *     npx vitest run app/api/quote/route.test.ts
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import type { NextRequest } from "next/server";

import { QUOTE_TIMEOUT_MS } from "@/lib/data-service";

import { GET } from "./route";

const realFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = realFetch;
  vi.restoreAllMocks();
});

/** 只带 `searchParams` 的最小请求（与 market/refresh 的 route 测试同构） */
function req(query: string) {
  const url = new URL(`http://localhost:3000/api/quote${query}`);
  return { nextUrl: { searchParams: url.searchParams } } as unknown as NextRequest;
}

/** 记下 `AbortSignal.timeout(ms)` 实际收到的毫秒数——预算的**接线面**读数 */
function spyTimeout(): number[] {
  const seen: number[] = [];
  vi.spyOn(AbortSignal, "timeout").mockImplementation((ms?: number) => {
    seen.push(ms as number);
    return new AbortController().signal;
  });
  return seen;
}

describe("/api/quote BFF 预算（#63）", () => {
  it("传给 fetch 的超时 ≥ 30000ms（≥ ds acquire 的 20s 默认，留出多 host 余量）", async () => {
    const seen = spyTimeout();
    globalThis.fetch = vi.fn(async () =>
      new Response(JSON.stringify({ type: "stock", code: "600519", price: 1 }), {
        status: 200,
      }),
    ) as unknown as typeof fetch;

    const res = await GET(req("?type=stock&code=600519"));

    expect(res.status).toBe(200);
    expect(seen).toHaveLength(1);
    // 🔁（C34）：把 route 里这处退回 `15_000` ⇒ 恰好这一枚红（15000 < 30000）。
    expect(seen[0]).toBeGreaterThanOrEqual(30_000);
    // 与导出的单一来源常量锁步：改常量而忘改 route 也会红。
    expect(seen[0]).toBe(QUOTE_TIMEOUT_MS);
  });
});

describe("/api/quote BFF 失败语义（#63，R16）", () => {
  it("超时 → 503 固定安全文案，不向客户端暴露传输层细节", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    spyTimeout();
    globalThis.fetch = vi.fn(() => {
      const e = new Error("The operation was aborted due to timeout");
      e.name = "TimeoutError";
      return Promise.reject(e);
    }) as unknown as typeof fetch;

    const res = await GET(req("?type=stock&code=600519"));
    const body = (await res.json()) as { error: string };

    expect(res.status).toBe(503);
    expect(body.error).toBe("行情查询失败，请稍后重试");
    expect(body.error).not.toMatch(/timeout|unreachable/);
    expect(log).toHaveBeenCalled();
  });

  it("连接被拒 → 503 同一安全文案", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    spyTimeout();
    globalThis.fetch = vi.fn(() => Promise.reject(new TypeError("fetch failed"))) as unknown as typeof fetch;

    const res = await GET(req("?type=stock&code=600519"));
    const body = (await res.json()) as { error: string };

    expect(res.status).toBe(503);
    expect(body.error).toBe("行情查询失败，请稍后重试");
    expect(body.error).not.toMatch(/timeout|unreachable|fetch failed/);
  });
});

describe("/api/quote 复用 dsGet（去重接线）", () => {
  const src = readFileSync(new URL("./route.ts", import.meta.url), "utf-8");

  it("路由调用 dsGet 且显式带 QUOTE_TIMEOUT_MS，不再自建裸 fetch", () => {
    expect(src).toContain('dsGet<Quote>("/quote"');
    expect(src).toContain("QUOTE_TIMEOUT_MS");
    expect(src).not.toContain("fetch(");
  });
});

describe("/api/quote 上游状态码映射（CR5-P2）", () => {
  it("上游 400 → 保留 400，返回固定校验文案而非上游 detail", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    globalThis.fetch = vi.fn(async () =>
      new Response(JSON.stringify({ detail: "unsupported type: option" }), { status: 400 }),
    ) as unknown as typeof fetch;

    const res = await GET(req("?type=stock&code=600519"));
    const body = (await res.json()) as { error: string };

    expect(res.status).toBe(400);
    expect(body.error).toBe("行情查询参数不合法");
    expect(body.error).not.toContain("unsupported type");
    expect(log).toHaveBeenCalled();
  });

  it("上游 501 → 保留 501，返回固定不支持文案", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    globalThis.fetch = vi.fn(async () =>
      new Response(JSON.stringify({ detail: "quote not supported" }), { status: 501 }),
    ) as unknown as typeof fetch;

    const res = await GET(req("?type=stock&code=600519"));
    const body = (await res.json()) as { error: string };

    expect(res.status).toBe(501);
    expect(body.error).toBe("行情查询暂不支持");
    expect(body.error).not.toContain("quote not supported");
  });

  it("其余非 2xx（如 500）→ 502，固定安全文案", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    globalThis.fetch = vi.fn(async () =>
      new Response(JSON.stringify({ detail: "provider exploded" }), { status: 500 }),
    ) as unknown as typeof fetch;

    const res = await GET(req("?type=stock&code=600519"));
    const body = (await res.json()) as { error: string };

    expect(res.status).toBe(502);
    expect(body.error).toBe("行情查询失败，请稍后重试");
    expect(body.error).not.toContain("provider exploded");
  });

  it("上游非 2xx 且响应体不是 JSON → 502 与固定安全文案", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    globalThis.fetch = vi.fn(async () => new Response("oops", { status: 503 })) as unknown as typeof fetch;

    const res = await GET(req("?type=stock&code=600519"));
    const body = (await res.json()) as { error: string };

    expect(res.status).toBe(502);
    expect(body.error).toBe("行情查询失败，请稍后重试");
    expect(body.error).not.toContain("data-service returned");
  });

  it("上游错误正文含密钥/凭据时不回显且日志脱敏", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    globalThis.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({ detail: "upstream exploded key=sk-secret123456 url=http://user:pass@llm.test/x" }),
        { status: 500 },
      ),
    ) as unknown as typeof fetch;

    const res = await GET(req("?type=stock&code=600519"));
    const body = (await res.json()) as { error: string };

    expect(res.status).toBe(502);
    expect(body.error).toBe("行情查询失败，请稍后重试");
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain("sk-secret123456");
    expect(serialized).not.toContain("user:pass");
    const logged = log.mock.calls.flat().join(" ");
    expect(logged).toContain("[quote]");
    expect(logged).not.toContain("sk-secret123456");
    expect(logged).not.toContain("user:pass");
  });
});

describe("/api/quote 入参守卫（C5/C7-6，零出网）", () => {
  it("非法 type → 400 且不调用 fetch", async () => {
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const res = await GET(req("?type=option&code=600519"));

    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("非法 code 字符集 → 400 且不调用 fetch", async () => {
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const res = await GET(req("?type=stock&code=..%2Fetc"));

    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
