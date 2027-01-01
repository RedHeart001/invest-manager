import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  evaluateFund: vi.fn(),
  getFundEvaluationById: vi.fn(),
}));

vi.mock("@/lib/fund-evaluation", () => ({
  evaluateFund: mocks.evaluateFund,
  getFundEvaluationById: mocks.getFundEvaluationById,
}));

import { POST } from "./route";

const ORIGINAL_ALLOWED_ORIGINS = process.env.ALLOWED_ORIGINS;

let jsonCalls = 0;

function req(body: unknown, headers: Record<string, string> = {}) {
  return {
    nextUrl: { origin: "http://localhost:3000", searchParams: new URLSearchParams() },
    headers: new Headers(headers),
    json: async () => {
      jsonCalls += 1;
      return body;
    },
  } as unknown as NextRequest;
}

const VIEW = {
  id: "snap-1",
  code: "110022",
  methodologyVersion: "fund-facts-v1",
  inputHash: "hash-1",
  createdAt: "2026-12-29T07:00:00.000Z",
  verifiedAt: "2026-12-29T08:00:00.000Z",
  assessment: { status: "ok" },
  suitability: { status: "can_discuss_conditions" },
};

beforeEach(() => {
  jsonCalls = 0;
  delete process.env.ALLOWED_ORIGINS;
  mocks.evaluateFund.mockReset().mockResolvedValue({
    snapshotId: "snap-1",
    reused: false,
    outcome: "created",
  });
  mocks.getFundEvaluationById.mockReset().mockResolvedValue(VIEW);
});

afterAll(() => {
  if (ORIGINAL_ALLOWED_ORIGINS === undefined) delete process.env.ALLOWED_ORIGINS;
  else process.env.ALLOWED_ORIGINS = ORIGINAL_ALLOWED_ORIGINS;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("/api/funds/evaluate 的来源守卫", () => {
  it("跨站 Origin ⇒ 403，body 不解析、评估服务零调用", async () => {
    const res = await POST(
      req({ code: "110022" }, { host: "localhost:3000", origin: "http://evil.example" }),
    );

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: "cross-site request blocked (origin=evil.example)",
    });
    expect(jsonCalls).toBe(0);
    expect(mocks.evaluateFund).not.toHaveBeenCalled();
    expect(mocks.getFundEvaluationById).not.toHaveBeenCalled();
  });

  it("无 Origin（本机脚本/同源 fetch 形态）⇒ 放行", async () => {
    const res = await POST(req({ code: "110022" }));

    expect(res.status).toBe(200);
    expect(jsonCalls).toBe(1);
    expect(mocks.evaluateFund).toHaveBeenCalledTimes(1);
  });

  it("同源 Origin ⇒ 放行", async () => {
    const res = await POST(
      req({ code: "110022" }, { host: "localhost:3000", origin: "http://localhost:3000" }),
    );

    expect(res.status).toBe(200);
    expect(mocks.evaluateFund).toHaveBeenCalledTimes(1);
  });
});

describe("/api/funds/evaluate 的参数校验", () => {
  it.each([undefined, null, "", "12345", "abcdef", "1100227", "  "])(
    "非法 code %j ⇒ 400 且不调用服务",
    async (badCode) => {
      const body = badCode === undefined ? {} : { code: badCode };
      const res = await POST(req(body));

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "基金代码必须是 6 位数字" });
      expect(jsonCalls).toBe(1);
      expect(mocks.evaluateFund).not.toHaveBeenCalled();
      expect(mocks.getFundEvaluationById).not.toHaveBeenCalled();
    },
  );

  it("请求体为 null ⇒ 400 且不调用服务", async () => {
    const res = await POST(req(null));

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "基金代码必须是 6 位数字" });
    expect(mocks.evaluateFund).not.toHaveBeenCalled();
  });

  it.each([
    ["字符串", "true"],
    ["数字", 1],
    ["null", null],
    ["对象", {}],
  ])("refresh 非布尔（%s）⇒ 400 且不调用服务", async (_label, refresh) => {
    const res = await POST(req({ code: "110022", refresh }));

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "refresh 必须是布尔值" });
    expect(mocks.evaluateFund).not.toHaveBeenCalled();
    expect(mocks.getFundEvaluationById).not.toHaveBeenCalled();
  });

  it.each([
    [undefined, false],
    [false, false],
    [true, true],
  ] as const)("合法 code 去首尾空白，refresh=%s ⇒ 传 %s 给 evaluateFund", async (refresh, expected) => {
    const body = refresh === undefined ? { code: " 110022 " } : { code: " 110022 ", refresh };
    const res = await POST(req(body));

    expect(res.status).toBe(200);
    expect(mocks.evaluateFund).toHaveBeenCalledWith("110022", { refresh: expected });
  });
});

describe("/api/funds/evaluate 的成功响应", () => {
  it.each([
    ["reused", true, "reused"],
    ["created", false, "created"],
    ["verified", false, "verified"],
  ] as const)(
    "outcome=%s ⇒ 200 并返回 ok/snapshotId/reused/outcome/view",
    async (_label, reused, outcome) => {
      const snapshotId = `snap-${outcome}`;
      const view = { ...VIEW, id: snapshotId };
      mocks.evaluateFund.mockResolvedValueOnce({ snapshotId, reused, outcome });
      mocks.getFundEvaluationById.mockResolvedValueOnce(view);

      const res = await POST(req({ code: "110022" }));

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true, snapshotId, reused, outcome, view });
      expect(mocks.evaluateFund).toHaveBeenCalledWith("110022", { refresh: false });
      expect(mocks.getFundEvaluationById).toHaveBeenCalledWith(snapshotId);
    },
  );

  it("快照写入后回读不到 ⇒ 500", async () => {
    mocks.getFundEvaluationById.mockResolvedValueOnce(null);

    const res = await POST(req({ code: "110022" }));

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "评估快照写入后无法读取" });
  });
});

describe("/api/funds/evaluate 的错误映射", () => {
  it("取数失败前缀 ⇒ 502 并返回固定安全文案", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.evaluateFund.mockRejectedValueOnce(
      new Error("基金事实取数失败：data-service timeout after 180000ms"),
    );

    const res = await POST(req({ code: "110022" }));

    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body).toEqual({ error: "基金评估取数失败，请稍后重试" });
    expect(JSON.stringify(body)).not.toContain("timeout");
    expect(log).toHaveBeenCalled();
  });

  it("前缀不在消息开头 ⇒ 不当作取数失败，返回 500", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.evaluateFund.mockRejectedValueOnce(
      new Error("包装错误：基金事实取数失败：上游异常"),
    );

    const res = await POST(req({ code: "110022" }));

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "基金评估失败，请稍后重试" });
  });

  it("其他 Error（如事实格式校验失败、数据库异常、回读异常）⇒ 500 固定文案且不泄露", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const messages = [
      "基金事实响应状态无法识别",
      "数据库写入失败",
      "评估快照读取失败",
    ];

    for (const message of messages) {
      if (message === "评估快照读取失败") {
        mocks.getFundEvaluationById.mockRejectedValueOnce(new Error(message));
      } else {
        mocks.evaluateFund.mockRejectedValueOnce(new Error(message));
      }
      const res = await POST(req({ code: "110022" }));
      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body).toEqual({ error: "基金评估失败，请稍后重试" });
      expect(JSON.stringify(body)).not.toContain(message);
    }
    expect(log).toHaveBeenCalled();
  });

  it("非 Error 异常 ⇒ 500 且使用兜底消息", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.evaluateFund.mockRejectedValueOnce("db down");

    const res = await POST(req({ code: "110022" }));

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "基金评估失败，请稍后重试" });
  });
});
