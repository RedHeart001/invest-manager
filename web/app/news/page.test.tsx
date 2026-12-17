// @vitest-environment jsdom

// R24 / 批1：`/news` 页两块数据各自 try/catch——任一失败不得让对方消失。
// 直接测页面组件：`getNewsFeed`／`getNewsLatest` 全替身，零数据库、零出网。
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getNewsFeed = vi.fn();
const getNewsLatest = vi.fn();

vi.mock("@/lib/news-feed", () => ({ getNewsFeed: (...a: unknown[]) => getNewsFeed(...a) }));
vi.mock("@/lib/news-latest", () => ({ getNewsLatest: (...a: unknown[]) => getNewsLatest(...a) }));

// 两个子组件都换成轻量标记，只验「谁在、谁不在」。
vi.mock("./NewsFeed", () => ({
  default: ({ initialError, latestSlot }: { initialError: string | null; latestSlot: unknown }) => (
    <div data-testid="feed-block">
      {initialError ? <p role="alert">{initialError}</p> : <p>简报区正常</p>}
      {latestSlot as never}
    </div>
  ),
}));
vi.mock("./LatestNews", () => ({
  default: ({ initialError }: { initialError: string | null }) => (
    <div data-testid="latest-block">
      {initialError ? <p role="alert">{initialError}</p> : <p>资讯流正常</p>}
    </div>
  ),
}));

import NewsPage from "./page";

beforeEach(() => {
  getNewsFeed.mockReset();
  getNewsLatest.mockReset();
});

afterEach(() => {
  cleanup();
});

describe("R24 / 批1：错误隔离", () => {
  it("两块都成功 ⇒ 简报区与资讯流同时渲染", async () => {
    getNewsFeed.mockResolvedValue({ subscriptions: [], windowEnd: null, digests: [], run: null });
    getNewsLatest.mockResolvedValue({ items: [], page: 1, limit: 20, total: 0, hasMore: false });

    render(await NewsPage());

    expect(screen.getByText("简报区正常")).toBeTruthy();
    expect(screen.getByText("资讯流正常")).toBeTruthy();
  });

  it("资讯流失败 ⇒ 简报区照常渲染（不连坐）", async () => {
    getNewsFeed.mockResolvedValue({ subscriptions: [], windowEnd: null, digests: [], run: null });
    getNewsLatest.mockRejectedValue(new Error("latest down"));

    render(await NewsPage());

    expect(screen.getByText("简报区正常")).toBeTruthy();
    expect(screen.getByText("latest down")).toBeTruthy();
  });

  it("简报失败 ⇒ 资讯流照常渲染（不连坐）", async () => {
    getNewsFeed.mockRejectedValue(new Error("feed down"));
    getNewsLatest.mockResolvedValue({ items: [], page: 1, limit: 20, total: 0, hasMore: false });

    render(await NewsPage());

    expect(screen.getByText("feed down")).toBeTruthy();
    expect(screen.getByText("资讯流正常")).toBeTruthy();
  });

  it("抛非 Error ⇒ 各自兜底文案，不把异常对象当消息", async () => {
    getNewsFeed.mockRejectedValue("boom");
    getNewsLatest.mockRejectedValue("boom2");

    render(await NewsPage());

    expect(screen.getByText("资讯加载失败")).toBeTruthy();
    expect(screen.getByText("最新资讯加载失败")).toBeTruthy();
  });

  it("资讯流在第 1 页被请求，且位置在简报区内部（覆盖区之前）", async () => {
    getNewsFeed.mockResolvedValue({ subscriptions: [], windowEnd: null, digests: [], run: null });
    getNewsLatest.mockResolvedValue({ items: [], page: 1, limit: 20, total: 0, hasMore: false });

    render(await NewsPage());

    expect(getNewsLatest).toHaveBeenCalledWith({ page: 1 });
    const feed = screen.getByTestId("feed-block");
    expect(feed.querySelector('[data-testid="latest-block"]')).toBeTruthy();
  });

  it("两段取数并行启动：任一路未返回前另一路已被调用", async () => {
    let resolveFeed!: (v: unknown) => void;
    let resolveLatest!: (v: unknown) => void;
    getNewsFeed.mockReturnValue(
      new Promise((r) => {
        resolveFeed = r;
      }),
    );
    getNewsLatest.mockReturnValue(
      new Promise((r) => {
        resolveLatest = r;
      }),
    );

    const pagePromise = NewsPage();
    await Promise.resolve();
    expect(getNewsFeed).toHaveBeenCalledTimes(1);
    expect(getNewsLatest).toHaveBeenCalledWith({ page: 1 });

    resolveFeed({ subscriptions: [], windowEnd: null, digests: [], run: null });
    resolveLatest({ items: [], page: 1, limit: 20, total: 0, hasMore: false });
    render(await pagePromise);
    expect(screen.getByText("简报区正常")).toBeTruthy();
    expect(screen.getByText("资讯流正常")).toBeTruthy();
  });
});
