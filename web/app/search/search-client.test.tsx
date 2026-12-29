// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { SearchResult } from "@/lib/search";
import { getCachedSearch, saveLastSearch, setCachedSearch } from "@/lib/search-cache";
import SearchClient from "./search-client";

const nav = vi.hoisted(() => {
  const replace = vi.fn();
  const push = vi.fn();
  return {
    replace,
    push,
    // 真实 useRouter 返回稳定对象；测试也必须稳定，否则 effect 的 router 依赖会每渲染都变。
    router: { replace, push },
    params: new URLSearchParams(),
  };
});

vi.mock("next/navigation", () => ({
  useRouter: () => nav.router,
  useSearchParams: () => nav.params,
}));

function response(body: unknown) {
  return Promise.resolve({ ok: true, status: 200, json: async () => body } as Response);
}

function fund(code: string, name = `基金-${code}`): SearchResult {
  return { type: "fund", code, name, exchange: null, tags: [], score: 1, price: 1.2, changePct: 1.5 };
}

function stock(code: string): SearchResult {
  return { type: "stock", code, name: `股票-${code}`, exchange: null, tags: [], score: 1, price: 10, changePct: 2 };
}

function browseBody(items: SearchResult[]) {
  return { items, total: items.length, pages: 1, stale: [], staleMore: 0, snapshot: null };
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  window.sessionStorage.clear();
  nav.replace.mockReset();
  nav.push.mockReset();
  nav.params = new URLSearchParams();
  fetchMock = vi.fn((url: string) => {
    if (url === "/api/search/click") return response({ ok: true });
    if (url.includes("browse-sort=")) return response(browseBody([]));
    return response({ results: [] });
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function firstUrl(): string {
  return String(fetchMock.mock.calls[0]?.[0] ?? "");
}

function lastUrl(): string {
  return String(fetchMock.mock.calls.at(-1)?.[0] ?? "");
}

async function waitForSearchCall(count = 1) {
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(count), { timeout: 1500 });
}

describe("智能搜索只面向基金", () => {
  it("没有分类按钮；深链保留页码和排序，旧 type 被忽略且规范 URL 去掉它", async () => {
    nav.params = new URLSearchParams("type=stock&sort=changePct:desc&page=2");
    render(<SearchClient />);
    await waitForSearchCall();

    expect(firstUrl()).toBe("/api/funds/search?browse-sort=changePct&order=desc&page=2&pageSize=20");
    for (const label of ["全部", "股票", "基金", "债券", "虚拟币", "港股", "美股"]) {
      expect(screen.queryByRole("button", { name: label })).toBeNull();
    }
    await waitFor(() => expect(nav.replace).toHaveBeenCalled());
    expect(nav.replace.mock.calls.at(-1)?.[0]).toBe("/search?sort=changePct:desc&page=2");
  });

  it("查询默认按贴合度，只请求基金入口，URL 不写 type", async () => {
    nav.params = new URLSearchParams("q=默认查询样例&type=all");
    render(<SearchClient />);
    await waitForSearchCall();

    expect(firstUrl()).toMatch(/^\/api\/funds\/search\?q=.*&limit=30$/);
    expect(firstUrl()).not.toContain("type=");
    expect((screen.getByRole("combobox") as HTMLSelectElement).value).toBe("relevance");
    await waitFor(() => expect(nav.replace).toHaveBeenCalled());
    expect(String(nav.replace.mock.calls.at(-1)?.[0])).toBe(
      "/search?q=%E9%BB%98%E8%AE%A4%E6%9F%A5%E8%AF%A2%E6%A0%B7%E4%BE%8B&sort=relevance",
    );
  });

  it("浏览换排序重新取基金，查询模式不接受浏览专用的按代码排序", async () => {
    nav.params = new URLSearchParams("type=all&sort=code:asc");
    render(<SearchClient />);
    await waitForSearchCall();
    expect(firstUrl()).toContain("browse-sort=code");

    fireEvent.change(screen.getByRole("textbox"), { target: { value: "模式切换样例" } });
    await waitForSearchCall(2);
    expect(lastUrl()).toMatch(/^\/api\/funds\/search\?q=/);
    expect(lastUrl()).not.toContain("sort=code");
    expect(lastUrl()).not.toContain("type=");
    expect((screen.getByRole("combobox") as HTMLSelectElement).value).toBe("relevance");
  });

  it("只复用基金缓存；切换排序不复用另一排序，旧的全类型缓存不命中", async () => {
    nav.params = new URLSearchParams("q=缓存排序样例&type=stock");
    setCachedSearch("缓存排序样例", "fund", "relevance", [fund("110022", "基金缓存")]);
    setCachedSearch("缓存排序样例", "all", "relevance", [stock("600519")]);
    render(<SearchClient />);

    expect(await screen.findByText("基金缓存")).toBeTruthy();
    await waitFor(() => expect(fetchMock).not.toHaveBeenCalled());
    expect(screen.queryByText("股票-600519")).toBeNull();

    fireEvent.change(screen.getByRole("combobox"), { target: { value: "changePct:desc" } });
    await waitForSearchCall(1);
    expect(firstUrl()).toMatch(/^\/api\/funds\/search\?q=/);
    expect(firstUrl()).toContain("sort=changePct");
    expect(firstUrl()).toContain("order=desc");
  });

  it("恢复上次查询但忽略旧类型；旧全类型缓存不会阻止基金取数", async () => {
    saveLastSearch("旧缓存样例", "stock", "relevance");
    setCachedSearch("旧缓存样例", "all", "relevance", [stock("600519")]);
    render(<SearchClient />);

    await waitFor(() => {
      expect(fetchMock.mock.calls.some(([url]) => String(url).startsWith("/api/funds/search?q="))).toBe(true);
    }, { timeout: 1500 });
    const queryCall = fetchMock.mock.calls.find(([url]) => String(url).startsWith("/api/funds/search?q="));
    expect(String(queryCall?.[0])).toContain(encodeURIComponent("旧缓存样例"));
    expect(String(queryCall?.[0])).not.toContain("type=");
    expect(screen.queryByText("股票-600519")).toBeNull();
  });

  it("响应混入非基金条目时只显示基金，缓存也只保存基金", async () => {
    nav.params = new URLSearchParams("q=混入样例");
    fetchMock = vi.fn(() => response({ results: [fund("110022"), stock("600519")] }));
    vi.stubGlobal("fetch", fetchMock);
    render(<SearchClient />);
    await waitForSearchCall();

    expect(await screen.findByText("基金-110022")).toBeTruthy();
    expect(screen.queryByText("股票-600519")).toBeNull();
    expect(getCachedSearch("混入样例", "fund", "relevance")?.results.map((r) => r.code)).toEqual(["110022"]);
  });
});

describe("基金搜索结果落点", () => {
  it("浏览点击上报 browse:fund，并进入基金研究页而非旧产品页", async () => {
    nav.params = new URLSearchParams("type=fund");
    fetchMock = vi.fn((url: string) => {
      if (url === "/api/search/click") return response({ ok: true });
      return response(browseBody([fund("110022")]));
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<SearchClient />);
    await waitForSearchCall();

    fireEvent.click(await screen.findByRole("button", { name: /基金-110022/ }));
    const clickCall = fetchMock.mock.calls.find(([url]) => String(url) === "/api/search/click");
    expect(clickCall).toBeTruthy();
    expect(clickCall?.[1]).toMatchObject({ method: "POST", keepalive: true });
    expect(JSON.parse(String(clickCall?.[1]?.body))).toEqual({
      query: "browse:fund",
      type: "fund",
      code: "110022",
    });
    expect(nav.push).toHaveBeenCalledWith("/funds/110022");
    expect(nav.push.mock.calls.some(([href]) => String(href).startsWith("/product/"))).toBe(false);
  });

  it("关键词点击保留搜索词，仍只进入基金研究页", async () => {
    nav.params = new URLSearchParams("q=点击样例&type=all");
    fetchMock = vi.fn((url: string) => {
      if (url === "/api/search/click") return response({ ok: true });
      return response({ results: [fund("000001")] });
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<SearchClient />);
    await waitForSearchCall();

    fireEvent.click(await screen.findByRole("button", { name: /基金-000001/ }));
    const clickCall = fetchMock.mock.calls.find(([url]) => String(url) === "/api/search/click");
    expect(JSON.parse(String(clickCall?.[1]?.body))).toEqual({
      query: "点击样例",
      type: "fund",
      code: "000001",
    });
    expect(nav.push).toHaveBeenCalledWith("/funds/000001");
  });
});
