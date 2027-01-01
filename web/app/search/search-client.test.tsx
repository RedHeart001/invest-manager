// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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

function browseBody(items: SearchResult[], pages = 1, total = items.length) {
  return { items, total, pages, stale: [], staleMore: 0, snapshot: null };
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  window.sessionStorage.clear();
  nav.replace.mockReset();
  nav.push.mockReset();
  nav.params = new URLSearchParams();
  fetchMock = vi.fn((url: string) => {
    if (url === "/api/search/click") return response({ ok: true });
    if (url.includes("browse-sort=")) {
      const page = Number(new URLSearchParams(url.split("?")[1] ?? "").get("page") ?? "1") || 1;
      return response({ ...browseBody([]), pages: Math.max(1, page) });
    }
    return response({ results: [] });
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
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

describe("查询竞态与加载态", () => {
  it("旧请求先失败、新查询仍在途时保持 loading，最终只落最新结果", async () => {
    vi.useFakeTimers();
    const pending: Array<{
      url: string;
      resolve: (res: Response) => void;
      reject: (err: unknown) => void;
    }> = [];
    fetchMock = vi.fn(
      (url: string) =>
        new Promise<Response>((resolve, reject) => {
          pending.push({ url, resolve, reject });
        }),
    );
    vi.stubGlobal("fetch", fetchMock);
    nav.params = new URLSearchParams("q=旧查询");
    render(<SearchClient />);

    expect(screen.getByLabelText("搜索结果加载中")).toBeTruthy();
    await act(async () => {
      vi.advanceTimersByTime(250);
    });
    expect(pending).toHaveLength(1);
    expect(pending[0]!.url).toContain(encodeURIComponent("旧查询"));

    fireEvent.change(screen.getByRole("textbox"), { target: { value: "新查询" } });
    // 旧请求已被 cleanup abort，但其拒绝微任务仍会在新查询防抖结束前执行
    await act(async () => {
      pending[0]!.reject(new Error("旧请求失败"));
      for (let i = 0; i < 6; i++) await Promise.resolve();
    });
    expect(screen.getByLabelText("搜索结果加载中")).toBeTruthy();
    expect(screen.queryByText("旧请求失败")).toBeNull();

    await act(async () => {
      vi.advanceTimersByTime(250);
    });
    expect(pending).toHaveLength(2);
    expect(pending[1]!.url).toContain(encodeURIComponent("新查询"));
    expect(screen.getByLabelText("搜索结果加载中")).toBeTruthy();

    await act(async () => {
      pending[1]!.resolve({
        ok: true,
        status: 200,
        json: async () => ({ results: [fund("330001", "最新基金")] }),
      } as Response);
      for (let i = 0; i < 6; i++) await Promise.resolve();
    });
    expect(screen.getByText("最新基金")).toBeTruthy();
    expect(screen.queryByText("旧请求失败")).toBeNull();
    expect(screen.queryByLabelText("搜索结果加载中")).toBeNull();
  });

  it("旧请求晚到的成功响应不得覆盖新查询结果", async () => {
    vi.useFakeTimers();
    const pending: Array<{ url: string; resolve: (res: Response) => void }> = [];
    fetchMock = vi.fn((url: string) => new Promise<Response>((resolve) => pending.push({ url, resolve })));
    vi.stubGlobal("fetch", fetchMock);
    // 使用与上一用例不同的查询词，避开其写入内存缓存的“新查询”。
    nav.params = new URLSearchParams("q=旧查询二");
    render(<SearchClient />);

    await act(async () => {
      vi.advanceTimersByTime(250);
    });
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "新查询二" } });
    await act(async () => {
      for (let i = 0; i < 6; i++) await Promise.resolve();
    });
    await act(async () => {
      vi.advanceTimersByTime(250);
    });
    expect(pending).toHaveLength(2);

    await act(async () => {
      pending[1]!.resolve({
        ok: true,
        status: 200,
        json: async () => ({ results: [fund("330002", "新结果")] }),
      } as Response);
      for (let i = 0; i < 6; i++) await Promise.resolve();
    });
    expect(screen.getByText("新结果")).toBeTruthy();

    await act(async () => {
      pending[0]!.resolve({
        ok: true,
        status: 200,
        json: async () => ({ results: [fund("110022", "旧结果")] }),
      } as Response);
      for (let i = 0; i < 6; i++) await Promise.resolve();
    });
    expect(screen.queryByText("旧结果")).toBeNull();
    expect(screen.getByText("新结果")).toBeTruthy();
    expect(screen.queryByLabelText("搜索结果加载中")).toBeNull();
  });
});

describe("浏览页码规范化", () => {
  it("负数页码初始化为 1 并同步 URL", async () => {
    nav.params = new URLSearchParams("sort=changePct:desc&page=-3");
    fetchMock = vi.fn(() => response(browseBody([fund("110022")], 3, 60)));
    vi.stubGlobal("fetch", fetchMock);
    render(<SearchClient />);
    await waitForSearchCall();

    expect(firstUrl()).toContain("&page=1&pageSize=20");
    expect(firstUrl()).not.toContain("page=-3");
    await waitFor(() => expect(nav.replace).toHaveBeenCalled());
    expect(nav.replace.mock.calls.at(-1)?.[0]).toBe("/search?sort=changePct:desc&page=1");
  });

  it("小数页码向下取整并同步 URL", async () => {
    nav.params = new URLSearchParams("sort=changePct:desc&page=2.9");
    fetchMock = vi.fn(() => response(browseBody([fund("110022")], 5, 100)));
    vi.stubGlobal("fetch", fetchMock);
    render(<SearchClient />);

    await waitForSearchCall();
    expect(firstUrl()).toContain("&page=2&pageSize=20");
    await waitFor(() => expect(nav.replace).toHaveBeenCalled());
    expect(nav.replace.mock.calls.at(-1)?.[0]).toBe("/search?sort=changePct:desc&page=2");
  });

  it("超大越界页码自动钳制到有效页并重取，不误报暂无数据", async () => {
    nav.params = new URLSearchParams("sort=changePct:desc&page=999");
    const pending: Array<{ url: string; resolve: (res: Response) => void }> = [];
    fetchMock = vi.fn((url: string) => new Promise<Response>((resolve) => pending.push({ url, resolve })));
    vi.stubGlobal("fetch", fetchMock);
    render(<SearchClient />);

    await waitFor(() => expect(pending).toHaveLength(1));
    expect(pending[0]!.url).toContain("&page=999&pageSize=20");

    await act(async () => {
      pending[0]!.resolve({
        ok: true,
        status: 200,
        json: async () => browseBody([], 3, 60),
      } as Response);
      for (let i = 0; i < 6; i++) await Promise.resolve();
    });

    await waitFor(() => expect(pending).toHaveLength(2));
    expect(pending[1]!.url).toContain("&page=3&pageSize=20");
    expect(screen.getByLabelText("搜索结果加载中")).toBeTruthy();
    expect(screen.queryByText(/暂无可浏览的基金数据/)).toBeNull();
    expect(nav.replace.mock.calls.at(-1)?.[0]).toBe("/search?sort=changePct:desc&page=3");
    expect(nav.replace.mock.calls.some(([href]) => String(href).includes("page=999"))).toBe(false);

    await act(async () => {
      pending[1]!.resolve({
        ok: true,
        status: 200,
        json: async () => browseBody([fund("110022")], 3, 60),
      } as Response);
      for (let i = 0; i < 6; i++) await Promise.resolve();
    });

    expect(await screen.findByText("基金-110022")).toBeTruthy();
    expect(screen.queryByText(/暂无可浏览的基金数据/)).toBeNull();
    expect(nav.replace.mock.calls.at(-1)?.[0]).toBe("/search?sort=changePct:desc&page=3");
  });

  it("pages=0 时保持第 1 页并显示无数据提示", async () => {
    nav.params = new URLSearchParams("sort=changePct:desc&page=7");
    fetchMock = vi.fn(() => response(browseBody([], 0, 0)));
    vi.stubGlobal("fetch", fetchMock);
    render(<SearchClient />);

    await waitForSearchCall(2);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("&page=7&pageSize=20");
    expect(lastUrl()).toContain("&page=1&pageSize=20");
    expect(await screen.findByText(/暂无可浏览的基金数据/)).toBeTruthy();
    expect(nav.replace.mock.calls.at(-1)?.[0]).toBe("/search?sort=changePct:desc&page=1");
  });

  it("后端空库返回 pages=1/items=[] 时仍显示无数据提示", async () => {
    nav.params = new URLSearchParams("sort=changePct:desc&page=1");
    fetchMock = vi.fn(() => response(browseBody([], 1, 0)));
    vi.stubGlobal("fetch", fetchMock);
    render(<SearchClient />);
    await waitForSearchCall();
    expect(await screen.findByText(/暂无可浏览的基金数据/)).toBeTruthy();
    expect(String(nav.replace.mock.calls.at(-1)?.[0])).toBe("/search?sort=changePct:desc&page=1");
  });
});
