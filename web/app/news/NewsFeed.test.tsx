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
  // 基线：本窗口没有采集账（老版本回调）。有账本的用例单独造 ——
  // 「没有」与「有但无失败」是两种状态，不能靠同一份固件表达。
  collection: null,
  coverage: {
    products: ["A股股票", "场内ETF"],
    domains: ["半导体"],
    note: "首期只承诺 A 股证券与已入库基金。",
  },
};

/** 与 `feed.windowEnd` 同源的一份采集账（taskKey 必须由同一 windowEnd 派生）。 */
const collection: NonNullable<Feed["collection"]> = {
  taskKey: "news-collect:2026-12-11T08:30:00.000Z",
  startedAt: "2026-12-11T08:30:02.000Z",
  finishedAt: "2026-12-11T08:33:10.000Z",
  rounds: 2,
  totalInserted: 7,
  lastInserted: 3,
  skipped: 5,
  invalid: 1,
  truncated: 0,
  byDomain: { semiconductor: 4, gold: 3 },
  sourceFailures: [],
  startedAtUnknown: false,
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

  it("简报摘要结构化呈现：要点独立成行、证据 ID 换成 [n] 徽标，缺口单列", async () => {
    const structured: Feed = {
      ...feed,
      digests: [
        {
          ...digest,
          summary: [
            "本期出现一条值得跟踪的变化",
            "- 晶圆代工涨价（证据：e1）",
            "缺口：缺少价格数据。；缺少库存数据。",
          ].join("\n"),
        },
      ],
    };
    render(<NewsFeed initialFeed={structured} />);
    await screen.findAllByText("半导体资讯");

    const card = screen.getByTestId("digest-card");
    expect(card.textContent).toContain("本期出现一条值得跟踪的变化");
    expect(card.textContent).toContain("晶圆代工涨价");
    expect(card.textContent).not.toContain("（证据：e1）"); // 原始 cuid 不再裸露
    expect(card.textContent).toContain("信息缺口");
    expect(card.textContent).toContain("缺少价格数据。");
    expect(card.textContent).toContain("缺少库存数据。");
    expect(screen.getByRole("button", { name: "查看证据 1" })).toBeTruthy();
  });

  it("点 [n] 徽标打开证据抽屉并高亮对应条目；关闭后清掉定位", async () => {
    const structured: Feed = {
      ...feed,
      digests: [{ ...digest, summary: "首句\n- 晶圆代工涨价（证据：e1）" }],
    };
    render(<NewsFeed initialFeed={structured} />);
    await screen.findAllByText("半导体资讯");

    fireEvent.click(screen.getByRole("button", { name: "查看证据 1" }));
    const dialog = screen.getByRole("dialog", { name: "证据抽屉" });
    const item = dialog.querySelector("li[data-focused='true']");
    expect(item?.textContent).toContain("晶圆代工涨价");
    expect(item?.textContent).toContain("[1]");

    fireEvent.click(screen.getByText("关闭"));
    expect(screen.queryByRole("dialog")).toBeNull();
    // 再按「查看证据（N）」总入口打开时不应残留上一次高亮。
    fireEvent.click(screen.getByText("查看证据（1）"));
    expect(screen.getByRole("dialog", { name: "证据抽屉" }).querySelector("li[data-focused='true']")).toBeNull();
  });

  it("无结构化前缀的旧摘要原样显示，不丢字", async () => {
    render(<NewsFeed initialFeed={feed} />);
    await screen.findAllByText("半导体资讯");
    expect(screen.getByTestId("digest-card").textContent).toContain("本期出现一条值得跟踪的变化");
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

describe("R23 批2：本期采集与分来源失败上屏", () => {
  it("有账本时渲染计数行与「来源无异常」，且不出现「未知」", async () => {
    render(<NewsFeed initialFeed={{ ...feed, collection }} />);
    await screen.findAllByText("半导体资讯");

    const counts = screen.getByTestId("collection-counts");
    expect(counts.textContent).toContain("入库 7 条");
    expect(counts.textContent).toContain("去重跳过 5 条");
    expect(counts.textContent).toContain("2 轮");
    // finishedAt 08:33:10 − startedAt 08:30:02 = 188 秒 ⇒ 3 分 8 秒
    expect(counts.textContent).toContain("3 分 8 秒");

    expect(screen.getByTestId("source-ok").textContent).toContain("本期来源无异常");
    expect(screen.queryByTestId("source-failures")).toBeNull();
  });

  it("有来源失败时逐条列出，且**不**出现「无异常」", async () => {
    const failed = {
      ...collection,
      sourceFailures: [
        { source: "tavily", reason: "未配置 SEARCH_API_KEY" },
        { source: "eastmoney-news", reason: "ProxyError: 拒绝连接" },
      ],
    };
    render(<NewsFeed initialFeed={{ ...feed, collection: failed }} />);
    await screen.findAllByText("半导体资讯");

    const list = screen.getByTestId("source-failures");
    expect(list.textContent).toContain("tavily：未配置 SEARCH_API_KEY");
    expect(list.textContent).toContain("eastmoney-news：ProxyError: 拒绝连接");
    expect(screen.queryByTestId("source-ok")).toBeNull();
    expect(screen.queryByText(/本期来源无异常/)).toBeNull();
  });

  it("没有账本时**不**说「无异常」——「不知道」和「没有」是两件事", async () => {
    render(<NewsFeed initialFeed={{ ...feed, collection: null }} />);
    await screen.findAllByText("半导体资讯");

    expect(screen.getByTestId("collection-missing")).toBeTruthy();
    expect(screen.getByTestId("source-unknown").textContent).toContain("来源状态未知");
    expect(screen.queryByTestId("source-ok")).toBeNull();
    expect(screen.queryByText(/本期来源无异常/)).toBeNull();
    expect(screen.queryByTestId("collection-counts")).toBeNull();
  });

  it("startedAtUnknown 时不出现「用时」（算不出来就不说）", async () => {
    render(
      <NewsFeed initialFeed={{ ...feed, collection: { ...collection, startedAtUnknown: true } }} />,
    );
    await screen.findAllByText("半导体资讯");
    expect(screen.getByTestId("collection-counts").textContent).not.toContain("用时");
    expect(screen.queryByText(/分 \d+ 秒/)).toBeNull();
  });

  it("账本与屏上窗口不同源时不拿它解释这一屏", async () => {
    const mismatched = {
      ...collection,
      taskKey: "news-collect:2026-12-11T00:30:00.000Z",
      sourceFailures: [{ source: "cls", reason: "timeout" }],
    };
    render(<NewsFeed initialFeed={{ ...feed, collection: mismatched }} />);
    await screen.findAllByText("半导体资讯");
    expect(screen.queryByTestId("collection-counts")).toBeNull();
    expect(screen.queryByTestId("source-failures")).toBeNull();
    expect(screen.getByTestId("source-unknown")).toBeTruthy();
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
