// @vitest-environment jsdom

// R24 / 批1：最新资讯区块——北京时间、未知时间、多来源、分页、SSE 仅第 1 页刷新、
// 与简报区错误隔离、卸载 abort。零出网：fetch 与 EventSource 全替身。
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { NewsLatest } from "@/lib/news-latest";
import LatestNews from "./LatestNews";

function response(body: unknown, ok = true, status = ok ? 200 : 500): Response {
  return { ok, status, json: async () => body } as Response;
}

class EventSourceMock {
  static instances: EventSourceMock[] = [];
  listeners = new Map<string, Set<() => void>>();
  constructor(public url: string) {
    EventSourceMock.instances.push(this);
  }
  addEventListener(type: string, fn: () => void) {
    const set = this.listeners.get(type) ?? new Set();
    set.add(fn);
    this.listeners.set(type, set);
  }
  removeEventListener(type: string, fn: () => void) {
    this.listeners.get(type)?.delete(fn);
  }
  close() {}
  emit(type: string) {
    for (const fn of this.listeners.get(type) ?? []) fn();
  }
}

const item = (over: Partial<NewsLatest["items"][number]> = {}) => ({
  id: "n1",
  title: "晶圆代工涨价",
  summary: "多家厂商调整报价",
  source: "cls",
  publishedAt: "2026-12-11T07:30:00.000Z",
  lastSeenAt: "2026-12-11T07:30:00.000Z",
  sources: [{ source: "cls", url: "https://example.com/a" }],
  tags: [{ slug: "foundry", name: "晶圆制造", category: "domain" }],
  ...over,
});

const latest = (over: Partial<NewsLatest> = {}): NewsLatest => ({
  items: [item()],
  page: 1,
  limit: 20,
  total: 1,
  hasMore: false,
  retentionDays: 90,
  ...over,
});

let fetchMock: ReturnType<typeof vi.fn>;
let requests: { url: string; signal?: AbortSignal }[] = [];

// fetch 替身要按请求的 page 回显，否则 `setPage(body.page)` 会把页码打回 1 ——
// 那是桩的错，不是组件的错（真实路由会 echo 请求的 page）。
function pageEcho(url: string): NewsLatest {
  const p = Number(new URL(url, "http://x").searchParams.get("page") ?? "1");
  return latest({
    page: p,
    total: 45,
    hasMore: p * 20 < 45,
    items: p === 1 ? [item()] : [item({ id: `n${p}`, title: `标题-第${p}页` })],
  });
}

beforeEach(() => {
  EventSourceMock.instances.length = 0;
  requests = [];
  vi.stubGlobal("EventSource", EventSourceMock);
  fetchMock = vi.fn((url: string, init?: RequestInit) => {
    requests.push({ url, signal: init?.signal ?? undefined });
    return Promise.resolve(response(pageEcho(url)));
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
});

describe("渲染：时间与来源", () => {
  it("发布时间按北京时间显示（不是 UTC 原样）", () => {
    render(<LatestNews initialLatest={latest()} />);
    // 07:30Z ⇒ 北京 15:30
    expect(screen.getByText(/15:30/)).toBeTruthy();
  });

  it("publishedAt 为 null 显示「发布时间未知」，不拿 fetchedAt 冒充", () => {
    render(<LatestNews initialLatest={latest({ items: [item({ publishedAt: null })] })} />);
    expect(screen.getByText(/发布时间未知/)).toBeTruthy();
    expect(screen.queryByText(/23:30/)).toBeNull();
  });

  it("多来源单列一行，不隐藏", () => {
    render(
      <LatestNews
        initialLatest={latest({
          items: [
            item({
              sources: [
                { source: "cls", url: "https://a" },
                { source: "tavily", url: "https://b" },
              ],
            }),
          ],
        })}
      />,
    );
    expect(screen.getByText(/多来源：cls、tavily/)).toBeTruthy();
  });

  it("有 url 时标题是外链，无 url 时是纯文本", () => {
    const { unmount } = render(<LatestNews initialLatest={latest()} />);
    const a = screen.getByText("晶圆代工涨价");
    expect(a.tagName).toBe("A");
    expect(a.getAttribute("target")).toBe("_blank");
    expect(a.getAttribute("rel")).toBe("noreferrer");
    unmount();

    render(<LatestNews initialLatest={latest({ items: [item({ sources: [] })] })} />);
    const p = screen.getByText("晶圆代工涨价");
    expect(p.tagName).not.toBe("A");
  });

  it("空态写「留存期内还没有资讯」，不写「没有消息」", () => {
    render(<LatestNews initialLatest={latest({ items: [], total: 0 })} />);
    expect(screen.getByText("留存期内还没有资讯。")).toBeTruthy();
    expect(screen.queryByText(/没有消息/)).toBeNull();
  });

  it("文案写明不随日期切换并标出保留天数", () => {
    render(<LatestNews initialLatest={latest({ retentionDays: 90 })} />);
    expect(screen.getByText(/不随上方日期切换/)).toBeTruthy();
    expect(screen.getByText(/保留 90/)).toBeTruthy();
  });
});

describe("分页", () => {
  it("page 1 且 hasMore ⇒ 上一页禁用、下一页可用，显示总数", () => {
    render(<LatestNews initialLatest={latest({ total: 45, hasMore: true })} />);
    expect((screen.getByText("上一页") as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByText("下一页") as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByText(/第 1 页 · 共 45 条/)).toBeTruthy();
  });

  it("点下一页请求 page=2", async () => {
    render(<LatestNews initialLatest={latest({ total: 45, hasMore: true })} />);
    await act(async () => {
      fireEvent.click(screen.getByText("下一页"));
    });
    expect(requests.at(-1)?.url).toBe("/api/news/latest?page=2&limit=20");
  });

  it("页码越界时后端返回空列表，前端显示空态而不报错", async () => {
    fetchMock.mockResolvedValue(response(latest({ items: [], page: 9, total: 7 })));
    render(<LatestNews initialLatest={latest({ total: 45, hasMore: true })} />);
    await act(async () => {
      fireEvent.click(screen.getByText("下一页"));
    });
    expect(screen.getByText("留存期内还没有资讯。")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("SSE 刷新策略", () => {
  it("page 1 收到 news-event ⇒ 自动重拉第 1 页", async () => {
    render(<LatestNews initialLatest={latest()} />);
    const before = requests.length;
    await act(async () => {
      EventSourceMock.instances[0].emit("news-event");
    });
    expect(requests.length).toBeGreaterThan(before);
    expect(requests.at(-1)?.url).toBe("/api/news/latest?page=1&limit=20");
  });

  it("page>1 收到事件 ⇒ 只立提示，不自动拉", async () => {
    render(<LatestNews initialLatest={latest({ total: 45, hasMore: true })} />);
    await act(async () => {
      fireEvent.click(screen.getByText("下一页"));
    });
    const before = requests.length;
    await act(async () => {
      EventSourceMock.instances[0].emit("news-event");
    });
    expect(requests.length).toBe(before); // 没有新请求
    expect(screen.getByText("有新资讯，回到最新")).toBeTruthy();
  });

  it("点「回到最新」回第 1 页并重拉", async () => {
    render(<LatestNews initialLatest={latest({ total: 45, hasMore: true })} />);
    await act(async () => {
      fireEvent.click(screen.getByText("下一页"));
    });
    await act(async () => {
      EventSourceMock.instances[0].emit("news-event");
    });
    expect(screen.getByText("有新资讯，回到最新")).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByText("有新资讯，回到最新"));
    });
    expect(requests.at(-1)?.url).toBe("/api/news/latest?page=1&limit=20");
  });
});

describe("错误与取消", () => {
  it("首次加载失败显示 role=alert 与重试", async () => {
    fetchMock.mockResolvedValue(response({ error: "db down" }, false, 500));
    render(<LatestNews initialLatest={null} />);
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByText(/db down/)).toBeTruthy();
    expect(screen.getByText("重试")).toBeTruthy();
  });

  it("重试成功后恢复列表", async () => {
    fetchMock.mockResolvedValueOnce(response({ error: "db down" }, false, 500));
    render(<LatestNews initialLatest={null} />);
    await screen.findByRole("alert");
    fetchMock.mockResolvedValue(response(latest()));
    await act(async () => {
      fireEvent.click(screen.getByText("重试"));
    });
    expect(screen.getByText("晶圆代工涨价")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("卸载时 abort 在途请求", async () => {
    const { unmount } = render(<LatestNews initialLatest={null} />);
    expect(requests.at(-1)?.signal?.aborted).toBe(false);
    unmount();
    expect(requests.at(-1)?.signal?.aborted).toBe(true);
  });

  it("SSR 有数据时不重复拉", () => {
    render(<LatestNews initialLatest={latest()} />);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
