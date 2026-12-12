// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { NewsFeed as Feed } from "@/lib/news-feed";
import NewsFeed from "./NewsFeed";

const sub = {
  id: "s1",
  name: "半导体资讯",
  frequency: "daily",
  enabled: true,
  tags: [{ slug: "semiconductor", name: "半导体", category: "domain" as const }],
  coverage: "覆盖：A股股票、场内ETF",
  budget: {
    activeSubscriptionsMax: 10,
    eventsPerDomain: 20,
    eventsPerBatch: 60,
    subscriptionsPerBatch: 5,
    llmCallsPerWindow: 2,
    llmCallsPerDay: 4,
    retentionDays: 90,
    windows: ["08:30", "16:30"] as const,
  },
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-11T00:00:00.000Z",
};

const digest = {
  id: "d1",
  subscriptionId: "s1",
  subscriptionName: "半导体资讯",
  windowStart: "2026-12-10T20:30:00.000Z",
  windowEnd: "2026-12-11T08:30:00.000Z",
  summary: "本期出现一条值得跟踪的变化",
  degraded: false,
  note: null,
  evidence: [
    {
      id: "e1",
      title: "晶圆代工涨价",
      summary: "多家厂商调整报价",
      source: "cls",
      publishedAt: "2026-12-11T07:30:00.000Z",
      lastSeenAt: "2026-12-11T07:30:00.000Z",
      sources: [
        { source: "cls", url: "https://example.com/a" },
        { source: "eastmoney-news", url: "https://example.com/a" },
      ],
      tags: [{ slug: "foundry", name: "晶圆制造", category: "domain" }],
    },
  ],
};

const feed: Feed = {
  subscriptions: [sub],
  windowEnd: "2026-12-11T08:30:00.000Z",
  digests: [digest],
  run: {
    taskKey: "news-brief:2026-12-11T08:30:00.000Z",
    status: "done",
    windowEnd: "2026-12-11T08:30:00.000Z",
    eventCount: 1,
    generatedCount: 1,
    skippedCount: 0,
    llmCalls: 1,
    budgetReason: null,
    error: null,
  },
  coverage: {
    products: ["A股股票", "场内ETF"],
    domains: ["半导体"],
    note: "首期只承诺 A 股证券与已入库基金。",
  },
};

const tags = {
  domains: [
    { slug: "semiconductor", name: "半导体", children: [{ slug: "foundry", name: "晶圆制造" }] },
    { slug: "gold", name: "黄金", children: [] },
    { slug: "ai", name: "AI", children: [] },
    { slug: "rare_metals", name: "稀有金属", children: [] },
    { slug: "dividend", name: "红利", children: [] },
  ],
  productTypes: [{ slug: "etf", name: "场内ETF", supported: true }],
  events: [{ slug: "supply_demand", name: "供需" }],
  budget: sub.budget,
  coverage: { supported: ["A股股票"], notSupported: ["债券基金"], note: "首期覆盖说明" },
};

function response(body: unknown, ok = true, status = 200) {
  return Promise.resolve({
    ok,
    status,
    json: async () => body,
  } as Response);
}

let fetchMock: ReturnType<typeof vi.fn>;
let lastBody: Record<string, unknown> | null = null;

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

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  EventSourceMock.instances.length = 0;
  lastBody = null;
  vi.stubGlobal("EventSource", EventSourceMock);
  fetchMock = vi.fn((url: string, init?: RequestInit) => {
    if (url.startsWith("/api/news/feed")) return response(feed);
    if (url === "/api/news/tags") return response(tags);
    if (url.startsWith("/api/news/subscriptions")) {
      if (init?.body) lastBody = JSON.parse(String(init.body)) as Record<string, unknown>;
      return response({ ok: true, subscription: sub, created: 5, existing: 0 });
    }
    return response({ error: "unexpected" }, false, 500);
  });
  vi.stubGlobal("fetch", fetchMock);
});

async function open() {
  render(<NewsFeed initialFeed={feed} />);
  await screen.findAllByText("半导体资讯");
  await screen.findByLabelText("黄金");
}

function feedCalls(): string[] {
  return fetchMock.mock.calls
    .map((c) => String(c[0]))
    .filter((url) => url.startsWith("/api/news/feed"));
}

describe("R23 / B6 资讯页", () => {
  it("展示订阅、频率与覆盖范围，并加载标签字典", async () => {
    await open();
    expect(screen.getAllByText(/覆盖：A股股票/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/每日/).length).toBeGreaterThan(0);
    expect(screen.getByText(/首期覆盖说明/)).toBeTruthy();
  });

  it("创建订阅：名称与受控标签一起提交，成功后刷新", async () => {
    await open();
    fireEvent.change(screen.getByPlaceholderText("订阅名称"), { target: { value: "黄金资讯" } });
    fireEvent.click(screen.getByLabelText("黄金"));
    fireEvent.click(screen.getByText("创建订阅"));
    await screen.findByText("订阅已创建");
    expect(lastBody).toMatchObject({ name: "黄金资讯", tags: ["gold"] });
    await waitFor(() =>
      expect(fetchMock.mock.calls.filter((c) => String(c[0]).startsWith("/api/news/feed")).length).toBe(1),
    );
  });

  it("只勾产品类型时表单直接拦下，不发保存请求", async () => {
    await open();
    fireEvent.change(screen.getByPlaceholderText("订阅名称"), { target: { value: "ETF 观察" } });
    fireEvent.click(screen.getByLabelText("场内ETF"));
    fireEvent.click(screen.getByText("创建订阅"));
    await screen.findByText("产品类型只是覆盖声明，请至少再选一个领域或主题事件");
    expect(lastBody).toBeNull();
  });

  it("编辑订阅走 PATCH，并回填名称与标签", async () => {
    await open();
    fireEvent.click(screen.getByText("编辑"));
    expect((screen.getByPlaceholderText("订阅名称") as HTMLInputElement).value).toBe("半导体资讯");
    fireEvent.change(screen.getByPlaceholderText("订阅名称"), { target: { value: "半导体观察" } });
    fireEvent.click(screen.getByText("保存修改"));
    await screen.findByText("订阅已更新");
    expect(lastBody).toMatchObject({ id: "s1", name: "半导体观察", tags: ["semiconductor"] });
  });

  it("停用与删除订阅分别调用 PATCH / DELETE", async () => {
    await open();
    fireEvent.click(screen.getByText("停用"));
    await screen.findByText("订阅已停用");
    expect(lastBody).toMatchObject({ id: "s1", enabled: false });

    fireEvent.click(screen.getByText("删除"));
    await screen.findByText("订阅已删除");
    const del = fetchMock.mock.calls.find((c) => c[1] && (c[1] as RequestInit).method === "DELETE");
    expect(String(del?.[0])).toContain("/api/news/subscriptions?id=s1");
  });

  it("一键创建五领域调用 seedDomains", async () => {
    await open();
    fireEvent.click(screen.getByText("一键创建五领域"));
    await screen.findByText(/五领域订阅已就绪/);
    expect(lastBody).toMatchObject({ seedDomains: true });
  });

  it("证据抽屉显示标题、来源与原文链接，多来源不隐藏", async () => {
    await open();
    fireEvent.click(screen.getByText("查看证据（1）"));
    const dialog = screen.getByRole("dialog", { name: "证据抽屉" });
    expect(dialog.textContent).toContain("晶圆代工涨价");
    expect(dialog.textContent).toContain("多来源：cls、eastmoney-news");
    expect(dialog.querySelector("a")?.getAttribute("href")).toBe("https://example.com/a");
    fireEvent.click(screen.getByText("关闭"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("降级与无新增资讯有不同文案，不显示空白趋势卡", async () => {
    const degraded: Feed = {
      ...feed,
      digests: [{ ...digest, degraded: true, note: "摘要降级：模型输出不可用；以下为客观摘录" }],
      run: { ...feed.run!, budgetReason: "no-new-events", status: "done" },
    };
    render(<NewsFeed initialFeed={degraded} />);
    await screen.findAllByText("半导体资讯");
    expect(screen.getByText("本窗口无新增资讯，未调用模型")).toBeTruthy();
    expect(screen.getAllByText(/降级：仅客观摘录/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/趋势正在增强/)).toBeNull();
  });

  it("SSE news-brief 触发按当前窗口补拉", async () => {
    await open();
    const es = EventSourceMock.instances[0];
    const before = fetchMock.mock.calls.length;
    await act(async () => {
      es.emit("news-brief");
    });
    await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(before));
  });

  it("加载失败显示可读错误，不伪装成空资讯", async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url === "/api/news/tags") return response(tags);
      return response({ error: "db down" }, false, 500);
    });
    render(<NewsFeed initialFeed={null} />);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("db down");
  });

  it("窗口与证据时间按北京时间显示，不打印 UTC ISO", async () => {
    await open();
    expect(screen.queryByText(/2026-12-11T08:30:00/)).toBeNull();
    expect(screen.getAllByText(/12-11 16:30/).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByText("查看证据（1）"));
    expect(screen.getByRole("dialog", { name: "证据抽屉" }).textContent).toContain("12-11 15:30");
  });

  it("run 与当前窗口不同源时不显示该 run 的状态", async () => {
    const mismatched: Feed = {
      ...feed,
      windowEnd: "2026-12-11T00:30:00.000Z",
      run: {
        ...feed.run!,
        windowEnd: "2026-12-11T08:30:00.000Z",
        status: "failed",
        error: "16:30 失败",
      },
    };
    render(<NewsFeed initialFeed={mismatched} />);
    await screen.findAllByText("半导体资讯");
    expect(screen.queryByTestId("run-status")).toBeNull();
  });

  it("日期视图的 SSE 刷新仍带 date，回到最新后不再带", async () => {
    await open();
    fireEvent.change(screen.getByLabelText("历史日期"), { target: { value: "2026-12-10" } });
    fireEvent.click(screen.getByText("查看该日"));
    await waitFor(() => expect(feedCalls().some((url) => url.includes("date=2026-12-10"))).toBe(true));

    // 日期变化会让 SSE effect 重建连接，必须用最新那个实例。
    const es = EventSourceMock.instances.at(-1)!;
    const before = feedCalls().length;
    await act(async () => {
      es.emit("news-brief");
    });
    await waitFor(() => expect(feedCalls().length).toBeGreaterThan(before));
    expect(feedCalls().at(-1)).toContain("date=2026-12-10");

    fireEvent.click(screen.getByText("回到最新"));
    await waitFor(() => expect(feedCalls().at(-1)).not.toContain("date="));
    const afterBack = feedCalls().length;
    await act(async () => {
      EventSourceMock.instances.at(-1)!.emit("news-brief");
    });
    await waitFor(() => expect(feedCalls().length).toBeGreaterThan(afterBack));
    expect(feedCalls().at(-1)).not.toContain("date=");
  });

  it("双击停用只发一次 PATCH，按钮显示处理中", async () => {
    let release: (() => void) | undefined;
    fetchMock.mockImplementation((url: string) => {
      if (url.startsWith("/api/news/feed")) return response(feed);
      if (url === "/api/news/tags") return response(tags);
      if (url.startsWith("/api/news/subscriptions")) {
        return new Promise<Response>((resolve) => {
          release = () =>
            resolve({ ok: true, status: 200, json: async () => ({ ok: true }) } as Response);
        });
      }
      return response({ error: "unexpected" }, false, 500);
    });

    await open();
    const button = screen.getByText("停用").closest("button") as HTMLButtonElement;
    fireEvent.click(button);
    expect(button.textContent).toBe("处理中…");
    expect(button.disabled).toBe(true);
    fireEvent.click(button);

    release?.();
    await screen.findByText("订阅已停用");
    const patches = fetchMock.mock.calls.filter(
      (c) => c[1] && (c[1] as RequestInit).method === "PATCH",
    );
    expect(patches).toHaveLength(1);
  });
});

describe("R24 / 批1：C32 在途请求可取消（C5 后半）", () => {
  it("重新加载会 abort 上一次的 feed 请求（不只靠序号丢弃响应）", async () => {
    const signals: (AbortSignal | undefined)[] = [];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.startsWith("/api/news/feed")) {
        signals.push(init?.signal ?? undefined);
        return response(feed);
      }
      if (url === "/api/news/tags") return response(tags);
      return response({ error: "unexpected" }, false, 500);
    });

    await open();
    fireEvent.change(screen.getByLabelText("历史日期"), { target: { value: "2026-12-10" } });
    fireEvent.click(screen.getByText("查看该日"));
    await waitFor(() => expect(signals.length).toBe(1));

    fireEvent.click(screen.getByText("回到最新"));
    await waitFor(() => expect(signals.length).toBe(2));

    expect(signals[0]?.aborted).toBe(true); // 第一次已被取消
    expect(signals.at(-1)?.aborted).toBe(false); // 最新一次仍在途
  });

  it("卸载时 abort 在途 feed 请求", async () => {
    const signals: (AbortSignal | undefined)[] = [];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.startsWith("/api/news/feed")) {
        signals.push(init?.signal ?? undefined);
        return response(feed);
      }
      if (url === "/api/news/tags") return response(tags);
      return response({ error: "unexpected" }, false, 500);
    });

    // 不带 initialFeed ⇒ 挂载即发起请求。
    const { unmount } = render(<NewsFeed initialFeed={null} />);
    await waitFor(() => expect(signals.length).toBeGreaterThan(0));

    unmount();
    expect(signals.at(-1)?.aborted).toBe(true);
  });
});
