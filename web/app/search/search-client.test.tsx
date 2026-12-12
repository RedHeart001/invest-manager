// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { SearchResult } from "@/lib/search";
import { setCachedSearch } from "@/lib/search-cache";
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

function result(code: string): SearchResult {
  return { type: "stock", code, name: code, exchange: null, tags: [], score: 1 };
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  window.sessionStorage.clear();
  nav.replace.mockReset();
  nav.push.mockReset();
  nav.params = new URLSearchParams();
  fetchMock = vi.fn((url: string) => {
    if (url.includes("browse-sort=")) {
      return response({ items: [], total: 0, pages: 1, stale: [], staleMore: 0, snapshot: null });
    }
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

describe("搜索页状态", () => {
  it("深链页码保留，挂载后的首个请求直接取该页", async () => {
    nav.params = new URLSearchParams("type=fund&sort=changePct:desc&page=2");
    render(<SearchClient />);
    await waitForSearchCall();

    expect(firstUrl()).toContain("browse-sort=changePct");
    expect(firstUrl()).toContain("order=desc");
    expect(firstUrl()).toContain("page=2");
  });

  it("切换排序不复用另一排序的新鲜缓存，必须按新排序重新请求", async () => {
    nav.params = new URLSearchParams("q=缓存排序样例&type=all");
    setCachedSearch("缓存排序样例", "all", "relevance", [result("600519")]);
    render(<SearchClient />);

    const select = screen.getByRole("combobox") as HTMLSelectElement;
    expect(select.value).toBe("relevance");
    expect(fetchMock).not.toHaveBeenCalled();

    fireEvent.change(select, { target: { value: "changePct:desc" } });
    await waitForSearchCall();

    expect(lastUrl()).toContain("q=%E7%BC%93%E5%AD%98%E6%8E%92%E5%BA%8F%E6%A0%B7%E4%BE%8B");
    expect(lastUrl()).toContain("sort=changePct");
    expect(lastUrl()).toContain("order=desc");
  });

  it("查询模式默认按贴合度，并把排序写入 URL", async () => {
    nav.params = new URLSearchParams("q=默认贴合度样例&type=all");
    render(<SearchClient />);
    await waitForSearchCall();

    expect(firstUrl()).toContain("q=");
    expect(firstUrl()).not.toContain("sort=changePct");
    expect((screen.getByRole("combobox") as HTMLSelectElement).value).toBe("relevance");
    await waitFor(() => expect(nav.replace).toHaveBeenCalled());
    expect(String(nav.replace.mock.calls.at(-1)?.[0])).toContain("sort=relevance");
  });

  it("浏览模式默认按涨幅降序，并把排序写入 URL", async () => {
    nav.params = new URLSearchParams("type=fund");
    render(<SearchClient />);
    await waitForSearchCall();

    expect(firstUrl()).toContain("browse-sort=changePct");
    expect(firstUrl()).toContain("order=desc");
    expect((screen.getByRole("combobox") as HTMLSelectElement).value).toBe("changePct:desc");
    await waitFor(() => expect(nav.replace).toHaveBeenCalled());
    expect(String(nav.replace.mock.calls.at(-1)?.[0])).toContain("sort=changePct:desc");
  });

  it("URL 显式排序用于请求并在同步 URL 时保留", async () => {
    nav.params = new URLSearchParams("type=fund&sort=code:asc");
    render(<SearchClient />);
    await waitForSearchCall();

    expect(firstUrl()).toContain("browse-sort=code");
    expect(firstUrl()).toContain("order=asc");
    expect((screen.getByRole("combobox") as HTMLSelectElement).value).toBe("code:asc");
    await waitFor(() => expect(nav.replace).toHaveBeenCalled());
    expect(String(nav.replace.mock.calls.at(-1)?.[0])).toContain("sort=code:asc");
  });

  it("浏览模式的按代码排序在查询模式回退为贴合度", async () => {
    nav.params = new URLSearchParams("type=all&sort=code:asc");
    render(<SearchClient />);
    await waitForSearchCall();

    fireEvent.change(screen.getByRole("textbox"), { target: { value: "模式切换样例" } });
    await waitForSearchCall(2);

    expect(lastUrl()).toContain("q=");
    expect(lastUrl()).not.toContain("sort=code");
    expect((screen.getByRole("combobox") as HTMLSelectElement).value).toBe("relevance");
  });
});
