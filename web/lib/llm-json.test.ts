import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// 批4：LLM 用量账本的读取面。全部用 mock fetch 构造受控响应，不触真实网络、
// 不调用真实 LLM。钉的是「我们怎么读上游 usage」——不钉「上游一定这么给」。

const mockFetch = vi.fn();

beforeEach(() => {
  process.env.LLM_API_KEY = "test-key";
  process.env.LLM_MODEL = "test-model";
  process.env.LLM_BASE_URL = "http://llm.test";
  mockFetch.mockReset();
  vi.stubGlobal("fetch", mockFetch);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  delete process.env.LLM_API_KEY;
  delete process.env.LLM_MODEL;
  delete process.env.LLM_BASE_URL;
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function completion(content: string, usage?: { prompt_tokens?: unknown; completion_tokens?: unknown }) {
  return jsonResponse({ choices: [{ message: { content } }], ...(usage ? { usage } : {}) });
}

async function load() {
  return import("./llm");
}

describe("chatJsonWithUsage（批4：用量账本读取面）", () => {
  it("① 合法 usage ⇒ 两列原样透出，model 与配置一致，data 是解析出的对象", async () => {
    mockFetch.mockResolvedValue(
      completion('{"keywords":["茅台"]}', { prompt_tokens: 123, completion_tokens: 45 }),
    );
    const { chatJsonWithUsage } = await load();
    const r = await chatJsonWithUsage("sys", "user");

    expect(r.data).toEqual({ keywords: ["茅台"] });
    expect(r.usage).toEqual({ inputTokens: 123, outputTokens: 45 });
    expect(r.model).toBe("test-model");
    expect(r.tookMs).toBeGreaterThanOrEqual(0);
  });

  it("② 上游不给 usage ⇒ 两列皆 null（不是 0）", async () => {
    mockFetch.mockResolvedValue(completion('{"ok":true}'));
    const { chatJsonWithUsage } = await load();
    const r = await chatJsonWithUsage("sys", "user");

    expect(r.data).toEqual({ ok: true });
    expect(r.usage).toEqual({ inputTokens: null, outputTokens: null });
    // 显式确认不是 0：`toBe(null)` 与 `>= 0` 是两种语义，这里必须钉死前一种。
    expect(r.usage.inputTokens).not.toBe(0);
  });

  it("③ 上游给负数／字符串／null ⇒ 归一为 null，不抛", async () => {
    mockFetch.mockResolvedValue(
      completion('{"ok":true}', { prompt_tokens: -5, completion_tokens: "四十五" }),
    );
    const { chatJsonWithUsage } = await load();
    const r = await chatJsonWithUsage("sys", "user");
    expect(r.usage).toEqual({ inputTokens: null, outputTokens: null });

    mockFetch.mockResolvedValue(completion('{"ok":true}', { prompt_tokens: null, completion_tokens: null }));
    const r2 = await chatJsonWithUsage("sys", "user");
    expect(r2.usage).toEqual({ inputTokens: null, outputTokens: null });
  });

  it("③b 上游给数值字符串 ⇒ 按数读（部分兼容端点如此），小数向下取整", async () => {
    mockFetch.mockResolvedValue(
      completion('{"ok":true}', { prompt_tokens: "120", completion_tokens: 45.9 }),
    );
    const { chatJsonWithUsage } = await load();
    const r = await chatJsonWithUsage("sys", "user");
    expect(r.usage).toEqual({ inputTokens: 120, outputTokens: 45 });
  });

  it("④ 未配置 LLM ⇒ data/usage/model 全 null，且一次 fetch 都不发", async () => {
    delete process.env.LLM_API_KEY;
    const { chatJsonWithUsage } = await load();
    const r = await chatJsonWithUsage("sys", "user");

    expect(r.data).toBeNull();
    expect(r.usage).toEqual({ inputTokens: null, outputTokens: null });
    expect(r.model).toBeNull();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("⑤ 内容不是 JSON ⇒ data: null，但 usage 照常透出（钱花了，产物没用上）", async () => {
    mockFetch.mockResolvedValue(
      completion("抱歉，我无法完成这个请求。", { prompt_tokens: 88, completion_tokens: 12 }),
    );
    const { chatJsonWithUsage } = await load();
    const r = await chatJsonWithUsage("sys", "user");

    expect(r.data).toBeNull();
    expect(r.usage).toEqual({ inputTokens: 88, outputTokens: 12 });
  });

  it("⑤b HTTP 非 2xx ⇒ data/usage 全 null，不把错误响应当成功账", async () => {
    mockFetch.mockResolvedValue(jsonResponse({ error: "boom" }, 500));
    const { chatJsonWithUsage } = await load();
    const r = await chatJsonWithUsage("sys", "user");
    expect(r.data).toBeNull();
    expect(r.usage).toEqual({ inputTokens: null, outputTokens: null });
    // model 仍透出：请求确实发给了这个模型，只是失败了。
    expect(r.model).toBe("test-model");
  });

  it("⑤c fetch 抛异常 ⇒ 不抛出去，降级为全 null", async () => {
    mockFetch.mockRejectedValue(new Error("network down"));
    const { chatJsonWithUsage } = await load();
    const r = await chatJsonWithUsage("sys", "user");
    expect(r.data).toBeNull();
    expect(r.usage).toEqual({ inputTokens: null, outputTokens: null });
  });

  it("⑥ chatJson 是薄壳：三种情形下返回值与 chatJsonWithUsage().data 逐例同值", async () => {
    const { chatJson, chatJsonWithUsage } = await load();
    const cases: Response[] = [
      completion('{"a":1}', { prompt_tokens: 1, completion_tokens: 2 }),
      completion("不是 JSON"),
      jsonResponse({ error: "boom" }, 500),
    ];
    for (const res of cases) {
      mockFetch.mockResolvedValue(res.clone());
      const viaShell = await chatJson("sys", "user");
      mockFetch.mockResolvedValue(res);
      const viaUsage = await chatJsonWithUsage("sys", "user");
      expect(viaShell).toEqual(viaUsage.data);
    }
  });

  it("⑥b chatJson 传 signal 仍走同一条路径（薄壳不丢参数）", async () => {
    mockFetch.mockResolvedValue(completion('{"ok":true}', { prompt_tokens: 3, completion_tokens: 4 }));
    const { chatJson } = await load();
    const ac = new AbortController();
    expect(await chatJson("sys", "user", 5_000, ac.signal)).toEqual({ ok: true });
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
});
