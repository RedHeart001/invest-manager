import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
  upsert: vi.fn(),
  deleteMany: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    fundPosition: {
      findMany: mocks.findMany,
      upsert: mocks.upsert,
      deleteMany: mocks.deleteMany,
    },
  },
}));

import { DELETE, GET, PUT } from "./route";

const ORIGINAL_ALLOWED_ORIGINS = process.env.ALLOWED_ORIGINS;

let jsonCalls = 0;

function req(body: unknown, headers: Record<string, string> = {}, opts: { badJson?: boolean } = {}) {
  return {
    headers: new Headers(headers),
    nextUrl: { origin: "http://localhost:3000", searchParams: new URLSearchParams() },
    json: async () => {
      jsonCalls += 1;
      if (opts.badJson) throw new Error("invalid json");
      return body;
    },
  } as unknown as NextRequest;
}

function queryReq(query: string, headers: Record<string, string> = {}) {
  const url = new URL("http://localhost:3000/api/funds/positions" + query);
  return {
    headers: new Headers(headers),
    nextUrl: { origin: url.origin, searchParams: url.searchParams },
  } as unknown as NextRequest;
}

function validBody(over: Record<string, unknown> = {}) {
  return {
    code: "110022",
    shares: 1000,
    avgCost: 1.5,
    confirmedAt: "2026-12-01T00:00:00Z",
    note: " 定投 ",
    ...over,
  };
}

beforeEach(() => {
  jsonCalls = 0;
  delete process.env.ALLOWED_ORIGINS;
  mocks.findMany.mockReset().mockResolvedValue([]);
  mocks.upsert.mockReset().mockImplementation(async (args: { create: Record<string, unknown> }) => ({
    id: "pos-1",
    ...args.create,
    updatedAt: new Date("2026-12-29T10:01:00.000Z"),
  }));
  mocks.deleteMany.mockReset().mockResolvedValue({ count: 1 });
});

afterAll(() => {
  if (ORIGINAL_ALLOWED_ORIGINS === undefined) delete process.env.ALLOWED_ORIGINS;
  else process.env.ALLOWED_ORIGINS = ORIGINAL_ALLOWED_ORIGINS;
});

describe("/api/funds/positions GET", () => {
  it("成功：按确认日期/代码排序读取，并把日期映射为 ISO", async () => {
    mocks.findMany.mockResolvedValueOnce([
      {
        id: "p1",
        code: "110022",
        shares: 1000,
        avgCost: 1.5,
        confirmedAt: new Date("2026-12-01T00:00:00Z"),
        note: "定投",
        updatedAt: new Date("2026-12-02T00:00:00Z"),
      },
      {
        id: "p2",
        code: "000001",
        shares: 500,
        avgCost: null,
        confirmedAt: new Date("2026-11-01T00:00:00Z"),
        note: null,
        updatedAt: new Date("2026-11-02T00:00:00Z"),
      },
    ]);

    const res = await GET();

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      items: [
        {
          id: "p1",
          code: "110022",
          shares: 1000,
          avgCost: 1.5,
          confirmedAt: "2026-12-01T00:00:00.000Z",
          note: "定投",
          updatedAt: "2026-12-02T00:00:00.000Z",
        },
        {
          id: "p2",
          code: "000001",
          shares: 500,
          avgCost: null,
          confirmedAt: "2026-11-01T00:00:00.000Z",
          note: null,
          updatedAt: "2026-11-02T00:00:00.000Z",
        },
      ],
    });
    expect(mocks.findMany).toHaveBeenCalledWith({
      orderBy: [{ confirmedAt: "desc" }, { code: "asc" }],
    });
  });

  it("失败：数据库读取异常返回 500 通用错误，不泄漏底层细节", async () => {
    mocks.findMany.mockRejectedValueOnce(new Error("db read failed"));

    const res = await GET();

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "持仓读取失败，请稍后重试" });
  });

  it("失败：非 Error 异常使用兜底错误消息", async () => {
    mocks.findMany.mockRejectedValueOnce("db read failed");

    const res = await GET();

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "持仓读取失败，请稍后重试" });
  });
});

describe("/api/funds/positions PUT", () => {
  it("跨站 Origin ⇒ 403，不解析 body、不写库", async () => {
    const res = await PUT(
      req(validBody(), { host: "localhost:3000", origin: "http://evil.example" }),
    );

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: "cross-site request blocked (origin=evil.example)",
    });
    expect(jsonCalls).toBe(0);
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("同源 Origin ⇒ 放行", async () => {
    const res = await PUT(
      req(validBody(), { host: "localhost:3000", origin: "http://localhost:3000" }),
    );

    expect(res.status).toBe(200);
    expect(mocks.upsert).toHaveBeenCalledTimes(1);
  });

  it("无 Origin（本机脚本形态）且输入合法 ⇒ 200 透传保存结果，并规范化确认时间/备注", async () => {
    const res = await PUT(req(validBody()));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      item: {
        id: "pos-1",
        code: "110022",
        shares: 1000,
        avgCost: 1.5,
        confirmedAt: "2026-12-01T00:00:00.000Z",
        note: "定投",
        updatedAt: "2026-12-29T10:01:00.000Z",
      },
    });
    const confirmedAt = new Date("2026-12-01T00:00:00Z");
    expect(mocks.upsert).toHaveBeenCalledWith({
      where: { code: "110022" },
      create: { code: "110022", shares: 1000, avgCost: 1.5, confirmedAt, note: "定投" },
      update: { shares: 1000, avgCost: 1.5, confirmedAt, note: "定投" },
    });
  });

  const validationCases: [string, unknown, string][] = [
    ["null 请求体", null, "请求体必须是对象"],
    ["非法 code", { code: "12345", shares: 100 }, "基金代码必须是 6 位数字"],
    ["shares=0", { code: "110022", shares: 0 }, "持有份额必须是大于 0 的有限数字"],
    ["shares 非数字", { code: "110022", shares: "100" }, "持有份额必须是大于 0 的有限数字"],
    ["avgCost 负数", { code: "110022", shares: 100, avgCost: -1 }, "平均成本必须是大于 0 的有限数字"],
    ["confirmedAt 无效", { code: "110022", shares: 100, confirmedAt: "not-a-date" }, "确认日期无效"],
    [
      "confirmedAt 是未来时间",
      { code: "110022", shares: 100, confirmedAt: "2099-01-01T00:00:00Z" },
      "确认日期不能晚于当前时间",
    ],
  ];

  it.each(validationCases)(
    "非法输入（%s）⇒ 400 并返回真实校验消息，不写库",
    async (_label, body, error) => {
      const res = await PUT(req(body));

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error });
      expect(mocks.upsert).not.toHaveBeenCalled();
    },
  );

  it("非法 JSON ⇒ 400 校验错误且不写库", async () => {
    const res = await PUT(req(undefined, {}, { badJson: true }));

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "请求体必须是对象" });
    expect(jsonCalls).toBe(1);
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("数据库保存异常 ⇒ 500 通用错误，不泄漏底层细节", async () => {
    const secretMessage =
      "PrismaClientKnownRequestError: connect ECONNREFUSED db.internal:5432 password=swordfish";
    mocks.upsert.mockRejectedValueOnce(new Error(secretMessage));

    const res = await PUT(req(validBody()));

    expect(res.status).toBe(500);
    const body = (await res.json()) as { error: string };
    expect(body).toEqual({ error: "持仓保存失败，请稍后重试" });
    const raw = JSON.stringify(body);
    for (const fragment of ["Prisma", "ECONNREFUSED", "db.internal", "swordfish"]) {
      expect(raw).not.toContain(fragment);
    }
    expect(mocks.upsert).toHaveBeenCalledTimes(1);
  });

  it("非 Error 的保存异常也按 500 通用错误处理，不误判为 400", async () => {
    mocks.upsert.mockRejectedValueOnce({ code: "P2002", meta: { secret: "hidden" } });

    const res = await PUT(req(validBody()));

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "持仓保存失败，请稍后重试" });
  });
});

describe("/api/funds/positions DELETE", () => {
  it("跨站 Origin ⇒ 403 且不删除", async () => {
    const res = await DELETE(
      queryReq("?code=110022", { host: "localhost:3000", origin: "http://evil.example" }),
    );

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: "cross-site request blocked (origin=evil.example)",
    });
    expect(mocks.deleteMany).not.toHaveBeenCalled();
  });

  it.each([
    ["缺少 code", ""],
    ["空 code", "?code="],
    ["短码", "?code=12345"],
    ["字母", "?code=abcdef"],
    ["含空白", "?code=110022%20"],
  ])("非法 code（%s）⇒ 400 且不删除", async (_label, query) => {
    const res = await DELETE(queryReq(query));

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "基金代码必须是 6 位数字" });
    expect(mocks.deleteMany).not.toHaveBeenCalled();
  });

  it.each([
    ["首次删除", 1],
    ["重复删除/不存在（幂等）", 0],
  ] as const)(
    "无 Origin 放行，合法 code 删除（%s，count=%i）⇒ 200 返回 count",
    async (_label, count) => {
      mocks.deleteMany.mockResolvedValueOnce({ count });

      const res = await DELETE(queryReq("?code=110022"));

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true, count });
      expect(mocks.deleteMany).toHaveBeenCalledWith({ where: { code: "110022" } });
    },
  );

  it("删除服务异常 ⇒ 500 并保持现状返回错误消息", async () => {
    mocks.deleteMany.mockRejectedValueOnce(new Error("delete failed: database locked"));

    const res = await DELETE(queryReq("?code=110022"));

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "持仓删除失败，请稍后重试" });
  });

  it("删除服务抛非 Error ⇒ 500 使用兜底消息", async () => {
    mocks.deleteMany.mockRejectedValueOnce("database locked");

    const res = await DELETE(queryReq("?code=110022"));

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "持仓删除失败，请稍后重试" });
  });
});
