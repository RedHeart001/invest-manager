// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import HotspotFeed from "./HotspotFeed";
import type { DigestRow } from "@/lib/hotspots";
import { shiftIsoDate } from "@/lib/hotspot-window";
import { beijingToday } from "@/lib/time";

vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>{children}</a>
  ),
}));

type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void };

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

const daysAgo = (n: number) => shiftIsoDate(beijingToday(), -n);

function digest(id: string, title: string, date = beijingToday(), over: Partial<DigestRow> = {}): DigestRow {
  return {
    id, date, title, summary: "", boardTags: [], sourceUrls: [], related: [],
    newsSources: [], engine: null, degraded: false, note: null,
    publishedAt: null,
    createdAt: `${date}T01:00:00.000Z`, // 北京时间 09:00
    ...over,
  };
}

function response(body: unknown, ok = true): Response {
  return { ok, statusText: ok ? "OK" : "Bad Request", json: async () => body } as Response;
}

class EventSourceMock {
  static instances: EventSourceMock[] = [];
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  private listeners = new Map<string, (event: MessageEvent) => void>();

  constructor(public url: string) {
    EventSourceMock.instances.push(this);
  }

  addEventListener(name: string, listener: (event: MessageEvent) => void) {
    this.listeners.set(name, listener);
  }

  emitDigest(body: unknown) {
    this.listeners.get("digest")?.({ data: JSON.stringify(body) } as MessageEvent);
  }

  close() { this.closed = true; }
}

const initialRows = [digest("initial", "初始热点")];
let requests: { url: string; signal?: AbortSignal }[];

beforeEach(() => {
  EventSourceMock.instances = [];
  requests = [];
  vi.stubGlobal("EventSource", EventSourceMock);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("HotspotFeed 请求生命周期（CR10-29）", () => {
  it("较晚完成的旧刷新不能覆盖新刷新", async () => {
    const older = deferred<Response>();
    const newer = deferred<Response>();
    vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
      requests.push({ url, signal: init?.signal ?? undefined });
      return requests.length === 1 ? older.promise : newer.promise;
    }));
    render(<HotspotFeed initialRows={initialRows} />);
    const es = EventSourceMock.instances[0];
    await act(async () => { es.onopen?.(); });
    // 刷新 pending 时按钮禁用；重连 onopen 是现实存在的第二个刷新入口。
    await act(async () => { es.onopen?.(); });
    expect(requests).toHaveLength(2);
    expect(requests[0].signal?.aborted).toBe(true);

    const today = beijingToday();
    await act(async () => {
      newer.resolve(response({ date: today, rows: [digest("new", "新日期热点", today)] }));
      await newer.promise;
    });
    expect(screen.getByText("新日期热点")).toBeTruthy();
    await act(async () => {
      older.resolve(response({ date: daysAgo(1), rows: [digest("old", "旧日期热点", daysAgo(1))] }));
      await older.promise;
    });
    expect(screen.queryByText("旧日期热点")).toBeNull();
    expect(screen.getByText("新日期热点")).toBeTruthy();
    expect(screen.getByText(`最新 ${today} 09:00`)).toBeTruthy();
  });

  it("同日期 digest 按 id 去重增量插入", async () => {
    const today = beijingToday();
    const { container } = render(<HotspotFeed initialRows={[digest("old", "旧热点", today)]} />);
    await act(async () => {
      EventSourceMock.instances[0].emitDigest({
        date: today,
        rows: [digest("new", "新热点", today), digest("old", "重复旧热点", today)],
      });
    });
    expect(screen.getByText(`最新 ${today} 09:00`)).toBeTruthy();
    expect(screen.getByText("新热点")).toBeTruthy();
    expect(screen.getAllByText("重复旧热点")).toHaveLength(1);
    expect(screen.queryByText("旧热点")).toBeNull();
    expect(container.querySelectorAll("li")).toHaveLength(2);
  });

  it("跨日期 digest 合并进 7 天窗口并保留窗口内历史，不整表替换", async () => {
    const today = beijingToday();
    const yesterday = daysAgo(1);
    const { container } = render(<HotspotFeed initialRows={[digest("old", "昨日热点", yesterday)]} />);
    await act(async () => {
      EventSourceMock.instances[0].emitDigest({ date: today, rows: [digest("new", "今日热点", today)] });
    });
    expect(screen.getByText("今日热点")).toBeTruthy();
    expect(screen.getByText("昨日热点")).toBeTruthy();
    expect(screen.getByRole("heading", { name: today })).toBeTruthy();
    expect(screen.getByRole("heading", { name: yesterday })).toBeTruthy();
    expect(container.querySelectorAll("li")).toHaveLength(2);
  });

  it("空行的跨日期 digest 不清空窗口内已有热点", async () => {
    const yesterday = daysAgo(1);
    const { container } = render(<HotspotFeed initialRows={[digest("old", "昨日热点", yesterday)]} />);
    await act(async () => {
      EventSourceMock.instances[0].emitDigest({ date: beijingToday(), rows: [] });
    });
    expect(screen.getByText("昨日热点")).toBeTruthy();
    expect(screen.queryByText("收到新热点")).toBeNull();
    expect(container.querySelectorAll("li")).toHaveLength(1);
  });

  it("同 id 跨日期更新覆盖旧行而不是保留两份", async () => {
    const today = beijingToday();
    const { container } = render(<HotspotFeed initialRows={[digest("same", "昨日热点", daysAgo(1))]} />);
    await act(async () => {
      EventSourceMock.instances[0].emitDigest({ date: today, rows: [digest("same", "次日同 id 热点", today)] });
    });
    expect(screen.getByText("次日同 id 热点")).toBeTruthy();
    expect(screen.queryByText("昨日热点")).toBeNull();
    expect(container.querySelectorAll("li")).toHaveLength(1);
    expect(screen.getByRole("heading", { name: today })).toBeTruthy();
  });

  it("SSE 重连补拉遵守同一刷新代次，新 digest 作废在途旧快照", async () => {
    const older = deferred<Response>();
    const newer = deferred<Response>();
    vi.stubGlobal("fetch", vi.fn((_url: string, init?: RequestInit) => {
      requests.push({ url: _url, signal: init?.signal ?? undefined });
      return requests.length === 1 ? older.promise : newer.promise;
    }));
    render(<HotspotFeed initialRows={initialRows} />);
    const es = EventSourceMock.instances[0];
    await act(async () => { es.onopen?.(); });
    await act(async () => { es.onopen?.(); });
    expect(requests).toHaveLength(2);
    expect(requests[0].signal?.aborted).toBe(true);

    const today = beijingToday();
    await act(async () => {
      es.emitDigest({ date: today, rows: [digest("sse", "推送热点", today)] });
    });
    expect(requests[1].signal?.aborted).toBe(true);
    await act(async () => {
      older.resolve(response({ date: daysAgo(1), rows: [digest("old", "旧补拉", daysAgo(1))] }));
      newer.resolve(response({ date: today, rows: [digest("late", "迟到快照", today)] }));
      await Promise.all([older.promise, newer.promise]);
    });
    expect(screen.getByText("推送热点")).toBeTruthy();
    expect(screen.queryByText("旧补拉")).toBeNull();
    expect(screen.queryByText("迟到快照")).toBeNull();
    expect(screen.getByText(`最新 ${today} 09:00`)).toBeTruthy();
  });

  it("卸载中止 POST 和等待计时器，不再发起状态轮询", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      requests.push({ url, signal: init?.signal ?? undefined });
      return response({ accepted: true });
    }));
    const view = render(<HotspotFeed initialRows={initialRows} />);
    fireEvent.click(screen.getByRole("button", { name: "立即抓取热点" }));
    await act(async () => { await Promise.resolve(); });
    expect(requests.map((r) => r.url)).toEqual(["/api/hotspots/run"]);

    view.unmount();
    expect(requests[0].signal?.aborted).toBe(true);
    expect(EventSourceMock.instances[0].closed).toBe(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
    expect(requests.map((r) => r.url)).toEqual(["/api/hotspots/run"]);
  });

  it("StrictMode 重建后仍可刷新（按 days=7 拉取）；accepted:false 保留原有提示", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      requests.push({ url });
      if (url === "/api/hotspots/run") return response({ accepted: false });
      return response({ date: beijingToday(), rows: initialRows });
    }));
    render(<StrictMode><HotspotFeed initialRows={initialRows} /></StrictMode>);
    const live = EventSourceMock.instances.at(-1)!;
    await act(async () => { live.onopen?.(); });
        expect(requests.some((r) => r.url === "/api/hotspots?days=7&limit=200")).toBe(true);
    expect(requests.some((r) => r.url.includes("date="))).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "立即抓取热点" }));
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByText(/已有热点任务在执行中/)).toBeTruthy();
    expect(requests.filter((r) => r.url === "/api/hotspots/run")).toHaveLength(1);
  });

  it("accepted:false 的提示不再 8 秒自动消失", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      requests.push({ url });
      if (url === "/api/hotspots/run") return response({ accepted: false });
      return response({ date: beijingToday(), rows: initialRows });
    }));
    render(<HotspotFeed initialRows={initialRows} />);
    fireEvent.click(screen.getByRole("button", { name: "立即抓取热点" }));
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByTestId("trigger-progress").textContent).toContain("已有热点任务在执行中");
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(screen.getByTestId("trigger-progress").textContent).toContain("已有热点任务在执行中");
  });

  it("抓取中进度行超 8 秒不消失且累计已用时，完成后收起并给结果提示", async () => {
    vi.useFakeTimers();
    let stillRunning = true;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      requests.push({ url });
      if (url === "/api/hotspots/run") return response({ accepted: true });
      if (url === "/api/hotspots/status") {
        return response(
          stillRunning
            ? { running: true }
            : { running: false, lastResult: { topics: 5, newsSources: ["cls"] } },
        );
      }
      return response({ rows: initialRows });
    }));
    render(<HotspotFeed initialRows={initialRows} />);
    fireEvent.click(screen.getByRole("button", { name: "立即抓取热点" }));
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByTestId("trigger-progress").textContent).toContain("后台抓取中");
    expect(screen.getByTestId("trigger-progress").textContent).toContain("已用时 0 秒");

    // 走满 9 秒（超过此前 flash 的 8 秒自动清除窗口）：进度行仍在，计时在涨。
    await act(async () => { await vi.advanceTimersByTimeAsync(9_000); });
    const during = screen.getByTestId("trigger-progress");
    expect(during.textContent).toContain("后台抓取中");
    expect(during.textContent).toContain("已用时 9 秒");

    // 任务完成：进度行收起，照旧给结果提示。
    stillRunning = false;
    await act(async () => { await vi.advanceTimersByTimeAsync(3_000); });
    expect(screen.queryByTestId("trigger-progress")).toBeNull();
    expect(screen.getByText(/抓取完成：5 条热点/)).toBeTruthy();
  });
});

describe("HotspotFeed 热点基金化展示口径", () => {
  const fund = (code: string, name: string, board = "创新药") => ({ type: "fund", code, name, board });
  const rowWith = (related: DigestRow["related"], tags: string[] = []) => ({
    ...digest("r1", "创新药BD出海持续兑现"),
    boardTags: tags,
    related,
  });
  const fundsLinks = () => Array.from(document.querySelectorAll('a[href^="/funds/"]'));

  it("相关区只展示基金：口径标题、基金名+代码链接到 /funds/<code>，股票不混排", () => {
    render(
      <HotspotFeed
        initialRows={[
          rowWith(
            [
              { type: "stock", code: "600056", name: "中国医药", board: "创新药" },
              fund("012737", "广发创新药ETF联接A", "创新药"),
              { type: "stock", code: "600200", name: "退市苏吴", board: "创新药" },
              fund("012738", "创新药主题基金B", "创新药"),
            ],
            ["创新药"],
          ),
        ]}
      />,
    );

    expect(screen.getByText("相关基金（按基金名称关键词匹配，仅作研究线索）")).toBeTruthy();
    // 精确按 href 定位基金 chip（主按钮也含首只基金名，不能只按名称模糊查）。
    expect(fundsLinks()).toHaveLength(2);
    const fundA = fundsLinks().filter((a) => a.getAttribute("href") === "/funds/012737");
    expect(fundA).toHaveLength(1);
    expect(fundA[0].textContent).toContain("广发创新药ETF联接A");
    expect(fundA[0].textContent).toContain("012737");
    const fundB = fundsLinks().filter((a) => a.getAttribute("href") === "/funds/012738");
    expect(fundB).toHaveLength(1);
    expect(fundB[0].textContent).toContain("创新药主题基金B");
    expect(fundB[0].textContent).toContain("012738");

    // 股票（含退市股）即使被错误混入旧数据，也不得在相关区渲染成链接。
    expect(screen.queryByText("中国医药")).toBeNull();
    expect(screen.queryByText("退市苏吴")).toBeNull();
    const hrefs = Array.from(document.querySelectorAll("a")).map((a) => a.getAttribute("href") ?? "");
    expect(hrefs.some((h) => h.startsWith("/product/"))).toBe(false);
    expect(hrefs).not.toContain("/funds/600056");

    // 主题标签仍跳基金库搜索。
    expect(screen.getByRole("link", { name: "创新药" }).getAttribute("href")).toBe(
      `/search?q=${encodeURIComponent("创新药")}`,
    );
  });

  it("主按钮去分析首只基金（跳过前面的股票），而不是 /product/ 或股票名", () => {
    render(
      <HotspotFeed
        initialRows={[
          rowWith([
            { type: "stock", code: "600056", name: "中国医药", board: "创新药" },
            fund("012737", "广发创新药ETF联接A"),
            fund("012738", "创新药主题基金B"),
          ]),
        ]}
      />,
    );

    const analyze = screen.getByRole("link", { name: /^去分析 广发创新药ETF联接A$/ });
    expect(analyze.getAttribute("href")).toMatch(/^\/chat\?prompt=/);
    expect(screen.queryByRole("link", { name: /去分析 中国医药/ })).toBeNull();
    expect(screen.queryByRole("link", { name: /去分析 创新药主题基金B/ })).toBeNull();
  });

  it("无基金关联时保留口径与轻量说明，不出现禁用按钮或股票链接", () => {
    render(
      <HotspotFeed
        initialRows={[
          rowWith([], ["创新药"]),
          { ...digest("r2", "仅历史股票关联的热点"), related: [{ type: "stock", code: "600056", name: "中国医药", board: "创新药" }] },
        ]}
      />,
    );

    expect(
      screen.getAllByText("相关基金（按基金名称关键词匹配，仅作研究线索）"),
    ).toHaveLength(2);
    expect(screen.getAllByText("暂未匹配到相关基金，仅展示热点内容。")).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "暂未匹配到相关基金" })).toBeNull();
    expect(fundsLinks()).toHaveLength(0);
    expect(screen.queryByRole("link", { name: /^去分析/ })).toBeNull();
    expect(screen.queryByText("中国医药")).toBeNull();
  });

  it("单卡最多 8 只基金：默认展示前 6 只，可展开 +N 更多并收起", () => {
    const eight = Array.from({ length: 8 }, (_, i) =>
      fund(`F00${i}`, `主题基金${i}`, "AI算力"),
    );
    render(<HotspotFeed initialRows={[rowWith(eight)]} />);

    expect(fundsLinks()).toHaveLength(6);
    expect(screen.queryByRole("link", { name: /主题基金7/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "+2 更多" }));
    expect(fundsLinks()).toHaveLength(8);
    expect(screen.getByRole("link", { name: /主题基金7/ }).getAttribute("href")).toBe("/funds/F007");
    fireEvent.click(screen.getByRole("button", { name: "收起" }));
    expect(fundsLinks()).toHaveLength(6);
  });

  it("卡片展示消息/汇总时间，来源折叠且只保留安全链接与时间，不展示引擎/来源字段", () => {
    const today = beijingToday();
    const row = digest("r-src", "带来源的热点", today, {
      engine: "llm",
      newsSources: ["cls"],
      publishedAt: `${today}T02:30:00.000Z`,
      sourceUrls: [
        { url: "https://a/1", title: "报道一", publishedAt: `${today}T02:00:00.000Z` },
        { url: "javascript:alert(1)", title: "坏链接" },
        { url: "https://a/2", title: "" },
      ],
    });
    const { container } = render(<HotspotFeed initialRows={[row]} />);

    expect(screen.getByText(/消息 \d{2}-\d{2} \d{2}:\d{2} \/ 汇总 09:00/)).toBeTruthy();
    const details = container.querySelector("details") as HTMLDetailsElement;
    expect(details).toBeTruthy();
    expect(details.open).toBe(false);
    expect(details.querySelector("summary")?.textContent).toBe("相关报道（2）");
    const reportLinks = Array.from(details.querySelectorAll("a")).map((a) => ({
      href: a.getAttribute("href"),
      text: a.textContent,
    }));
    expect(reportLinks).toEqual([
      { href: "https://a/1", text: "报道一" },
      { href: "https://a/2", text: "原文" },
    ]);
    expect(container.textContent).not.toContain("坏链接");
    expect(screen.queryByText(/llm/i)).toBeNull();
    expect(screen.queryByText(/财联社电报/)).toBeNull();
  });

  it("折叠计数与可见来源一致：安全过滤后的 4 条来源全部渲染", () => {
    const today = beijingToday();
    const row = digest("r-src-4", "四条来源的热点", today, {
      sourceUrls: [
        { url: "https://a/1", title: "报道一", publishedAt: `${today}T02:00:00.000Z` },
        { url: "javascript:alert(4)", title: "坏链接" },
        { url: "https://a/2", title: "报道二" },
        { url: "https://a/3", title: "", publishedAt: `${today}T03:00:00.000Z` },
        { url: "https://a/4", title: "报道四" },
      ],
    });
    const { container } = render(<HotspotFeed initialRows={[row]} />);
    const details = container.querySelector("details") as HTMLDetailsElement;
    expect(details).toBeTruthy();
    expect(details.querySelector("summary")?.textContent).toBe("相关报道（4）");
    const reportLinks = Array.from(details.querySelectorAll("a")).map((a) => ({
      href: a.getAttribute("href"),
      text: a.textContent,
      target: a.getAttribute("target"),
      rel: a.getAttribute("rel"),
    }));
    expect(reportLinks).toEqual([
      { href: "https://a/1", text: "报道一", target: "_blank", rel: "noreferrer" },
      { href: "https://a/2", text: "报道二", target: "_blank", rel: "noreferrer" },
      { href: "https://a/3", text: "原文", target: "_blank", rel: "noreferrer" },
      { href: "https://a/4", text: "报道四", target: "_blank", rel: "noreferrer" },
    ]);
    expect(details.textContent).toContain(`${today.slice(5)} 10:00`);
    expect(details.textContent).toContain(`${today.slice(5)} 11:00`);
    expect(container.textContent).not.toContain("坏链接");
  });

  it("刷新按 7 天窗口合并：裁剪窗口外旧行，SSE 窗口外推送忽略、窗口内推送提示", async () => {
    const today = beijingToday();
    const yesterday = daysAgo(1);
    const expired = daysAgo(10);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        requests.push({ url });
        return response({
          date: today,
          rows: [
            digest("n1", "刷新热点A", today, { createdAt: `${today}T03:00:00.000Z` }),
            digest("n2", "刷新热点B", today, { createdAt: `${today}T02:00:00.000Z` }),
            digest("n3", "刷新热点C", yesterday),
            digest("n4", "刷新窗口外", expired),
          ],
        });
      }),
    );
    const initial = [
      digest("i1", "初始热点1", yesterday),
      digest("i2", "初始过期热点", expired),
    ];
    const { container } = render(<HotspotFeed initialRows={initial} />);

    await act(async () => { EventSourceMock.instances[0].onopen?.(); });
    expect(requests[0].url).toBe("/api/hotspots?days=7&limit=200");
    expect(screen.getByText("刷新热点A")).toBeTruthy();
    expect(screen.getByText("刷新热点B")).toBeTruthy();
    expect(screen.getByText("刷新热点C")).toBeTruthy();
    expect(screen.queryByText("刷新窗口外")).toBeNull();
    expect(screen.queryByText("初始热点1")).toBeNull();
    expect(screen.queryByText("初始过期热点")).toBeNull();
    expect(container.querySelectorAll("li")).toHaveLength(3);
    const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual([today, yesterday]);

    await act(async () => {
      EventSourceMock.instances[0].emitDigest({
        date: daysAgo(8),
        rows: [digest("s0", "窗口外推送", daysAgo(8))],
      });
    });
    expect(screen.queryByText("窗口外推送")).toBeNull();
    expect(screen.queryByText("收到新热点")).toBeNull();

    await act(async () => {
      EventSourceMock.instances[0].emitDigest({
        date: today,
        rows: [digest("s1", "窗口内推送", today)],
      });
    });
    expect(screen.getByText("窗口内推送")).toBeTruthy();
    expect(screen.getByText("收到新热点")).toBeTruthy();
  });
});
