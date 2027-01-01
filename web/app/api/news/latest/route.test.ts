// R24 / 批1：`/api/news/latest` 入参校验——非法 400，不静默兜底。
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getNewsLatest = vi.fn();

vi.mock("@/lib/news-latest", async () => {
  const actual = await vi.importActual<typeof import("@/lib/news-latest")>("@/lib/news-latest");
  return {
    DEFAULT_LIMIT: actual.DEFAULT_LIMIT,
    MAX_LIMIT: actual.MAX_LIMIT,
    getNewsLatest: (...a: unknown[]) => getNewsLatest(...a),
  };
});

import { GET } from "./route";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROUTE_SRC = readFileSync(path.join(HERE, "route.ts"), "utf-8");

function req(query = "") {
  return { nextUrl: new URL(`http://localhost:3000/api/news/latest${query}`) } as unknown as NextRequest;
}

beforeEach(() => {
  getNewsLatest.mockReset();
  getNewsLatest.mockResolvedValue({
    items: [],
    page: 1,
    limit: 20,
    total: 0,
    hasMore: false,
    retentionDays: 90,
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("参数校验", () => {
  it("缺省值 ⇒ page=1、limit=20", async () => {
    const res = await GET(req());
    expect(res.status).toBe(200);
    expect(getNewsLatest).toHaveBeenCalledWith({ page: 1, limit: 20 });
  });

  it("合法值透传", async () => {
    const res = await GET(req("?page=3&limit=50"));
    expect(res.status).toBe(200);
    expect(getNewsLatest).toHaveBeenCalledWith({ page: 3, limit: 50 });
  });

  it("page=0 ⇒ 400（页码从 1 起）", async () => {
    const res = await GET(req("?page=0"));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "invalid page" });
    expect(getNewsLatest).not.toHaveBeenCalled();
  });

  it("page 非数字／负数 ⇒ 400", async () => {
    for (const q of ["?page=abc", "?page=-1", "?page=1.5", "?page="]) {
      const res = await GET(req(q));
      expect(res.status).toBe(400);
    }
    expect(getNewsLatest).not.toHaveBeenCalled();
  });

  it("limit=51 超上限 ⇒ 400", async () => {
    const res = await GET(req("?limit=51"));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "invalid limit" });
  });

  it("limit=0／非数字 ⇒ 400", async () => {
    for (const q of ["?limit=0", "?limit=x", "?limit=2.5"]) {
      const res = await GET(req(q));
      expect(res.status).toBe(400);
    }
  });
});

describe("错误透出", () => {
  it("读取层抛错 ⇒ 500 + 固定安全文案，不泄露内部错误", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    getNewsLatest.mockRejectedValue(new Error("db down sk-secret123456"));
    const res = await GET(req());
    const body = await res.json();
    expect(res.status).toBe(500);
    expect(body).toEqual({ error: "资讯加载失败，请稍后重试" });
    expect(JSON.stringify(body)).not.toContain("db down");
    expect(JSON.stringify(body)).not.toContain("sk-secret123456");
    const logged = log.mock.calls.flat().join(" ");
    expect(logged).toContain("[news-latest]");
    expect(logged).not.toContain("sk-secret123456");
  });

  it("读取层抛非 Error ⇒ 500 + 同一安全文案", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    getNewsLatest.mockRejectedValue("boom");
    const res = await GET(req());
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "资讯加载失败，请稍后重试" });
  });
});

describe("源码判据", () => {
  it("排序键必须是 COALESCE（单按 publishedAt 会让无时间的新条目翻不到）", async () => {
    const { readFileSync } = await import("node:fs");
    const libSrc = readFileSync(
      path.join(HERE, "../../../../lib/news-latest.ts"),
      "utf-8",
    );
    expect(libSrc).toContain('COALESCE("publishedAt", "fetchedAt")');
    expect(libSrc).toContain('ORDER BY COALESCE("publishedAt", "fetchedAt") DESC, "id" DESC');
  });

  it("路由是 force-dynamic（资讯流不参与静态化）", () => {
    expect(ROUTE_SRC).toContain('export const dynamic = "force-dynamic"');
  });
});
