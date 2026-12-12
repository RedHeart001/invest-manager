// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { SearchResult } from "./search";
import { getCachedSearch, getLastSearch, saveLastSearch, setCachedSearch } from "./search-cache";

function result(code: string): SearchResult {
  return { type: "stock", code, name: code, exchange: null, tags: [], score: 1 };
}

beforeEach(() => {
  window.sessionStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("搜索结果缓存", () => {
  it("同一 q/type、不同排序不共享缓存", () => {
    setCachedSearch("排序隔离", "all", "relevance", [result("600519")]);

    expect(getCachedSearch("排序隔离", "all", "changePct:desc")).toBeNull();
    expect(getCachedSearch("排序隔离", "all", "relevance")?.results[0]?.code).toBe("600519");
  });

  it("新鲜／过期语义保持不变", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-12T00:00:00.000Z"));
    setCachedSearch("新鲜度", "all", "relevance", [result("000001")]);

    vi.setSystemTime(new Date("2026-12-12T00:00:59.000Z"));
    expect(getCachedSearch("新鲜度", "all", "relevance")?.fresh).toBe(true);

    vi.setSystemTime(new Date("2026-12-12T00:01:01.000Z"));
    expect(getCachedSearch("新鲜度", "all", "relevance")?.fresh).toBe(false);
  });

  it("最近一次搜索条件可一并保留排序", () => {
    saveLastSearch("茅台", "stock", "name:asc");
    expect(getLastSearch()).toEqual({ q: "茅台", type: "stock", sort: "name:asc" });
  });
});
