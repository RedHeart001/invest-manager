// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import HotspotFeed from "./HotspotFeed";
import type { DigestRow } from "@/lib/hotspots";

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

function digest(id: string, title: string, date = "2026-11-13"): DigestRow {
  return {
    id, date, title, summary: "", boardTags: [], sourceUrls: [], related: [],
    newsSources: [], engine: null, degraded: false, note: null,
    createdAt: `${date}T01:00:00.000Z`, // 北京时间 09:00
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

const initialRows = [digest("initial", "初始热点", "2026-11-12")];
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
    render(<HotspotFeed initialDate="2026-11-12" initialRows={initialRows} />);
    const es = EventSourceMock.instances[0];
    await act(async () => { es.onopen?.(); });
    // 刷新 pending 时按钮禁用；重连 onopen 是现实存在的第二个刷新入口。
    await act(async () => { es.onopen?.(); });
    expect(requests).toHaveLength(2);
    expect(requests[0].signal?.aborted).toBe(true);

    await act(async () => {
      newer.resolve(response({ date: "2026-11-14", rows: [digest("new", "新日期热点", "2026-11-14")] }));
      await newer.promise;
    });
    expect(screen.getByText("新日期热点")).toBeTruthy();
    await act(async () => {
      older.resolve(response({ date: "2026-11-13", rows: [digest("old", "旧日期热点")] }));
      await older.promise;
    });
    expect(screen.queryByText("旧日期热点")).toBeNull();
    expect(screen.getByText("新日期热点")).toBeTruthy();
    expect(screen.getByText("最新 2026-11-14 09:00")).toBeTruthy();
  });

  it("同日期 digest 按 id 去重增量插入", async () => {
    const { container } = render(<HotspotFeed initialDate="2026-11-13" initialRows={[digest("old", "旧热点")]} />);
    await act(async () => {
      EventSourceMock.instances[0].emitDigest({
        date: "2026-11-13",
        rows: [digest("new", "新热点"), digest("old", "重复旧热点")],
      });
    });
    expect(screen.getByText("最新 2026-11-13 09:00")).toBeTruthy();
    expect(screen.getByText("新热点")).toBeTruthy();
    expect(screen.getAllByText("旧热点")).toHaveLength(1);
    expect(screen.queryByText("重复旧热点")).toBeNull();
    expect(container.querySelectorAll("li")).toHaveLength(2);
  });

  it("跨日期 digest 自动切换日期并整表替换", async () => {
    const { container } = render(<HotspotFeed initialDate="2026-11-12" initialRows={[digest("old", "昨日热点", "2026-11-12")]} />);
    await act(async () => {
      EventSourceMock.instances[0].emitDigest({ date: "2026-11-13", rows: [digest("new", "今日热点")] });
    });
    expect(screen.getByText("最新 2026-11-13 09:00")).toBeTruthy();
    expect(screen.getByText("今日热点")).toBeTruthy();
    expect(screen.queryByText("昨日热点")).toBeNull();
    expect(container.querySelectorAll("li")).toHaveLength(1);
  });

  it("空行的跨日期 digest 也切换日期并清空旧行", async () => {
    const { container } = render(<HotspotFeed initialDate="2026-11-12" initialRows={[digest("old", "昨日热点", "2026-11-12")]} />);
    await act(async () => {
      EventSourceMock.instances[0].emitDigest({ date: "2026-11-13", rows: [] });
    });
    expect(screen.getByText("暂无数据")).toBeTruthy();
    expect(screen.queryByText("昨日热点")).toBeNull();
    expect(container.querySelectorAll("li")).toHaveLength(0);
  });

  it("全重复的跨日期 digest 不沿用旧行内容", async () => {
    const { container } = render(<HotspotFeed initialDate="2026-11-12" initialRows={[digest("same", "昨日热点", "2026-11-12")]} />);
    await act(async () => {
      EventSourceMock.instances[0].emitDigest({ date: "2026-11-13", rows: [digest("same", "次日同 id 热点")] });
    });
    expect(screen.getByText("最新 2026-11-13 09:00")).toBeTruthy();
    expect(screen.getByText("次日同 id 热点")).toBeTruthy();
    expect(screen.queryByText("昨日热点")).toBeNull();
    expect(container.querySelectorAll("li")).toHaveLength(1);
  });

  it("SSE 重连补拉遵守同一刷新代次，新 digest 作废在途旧快照", async () => {
    const older = deferred<Response>();
    const newer = deferred<Response>();
    vi.stubGlobal("fetch", vi.fn((_url: string, init?: RequestInit) => {
      requests.push({ url: _url, signal: init?.signal ?? undefined });
      return requests.length === 1 ? older.promise : newer.promise;
    }));
    render(<HotspotFeed initialDate="2026-11-12" initialRows={initialRows} />);
    const es = EventSourceMock.instances[0];
    await act(async () => { es.onopen?.(); });
    await act(async () => { es.onopen?.(); });
    expect(requests).toHaveLength(2);
    expect(requests[0].signal?.aborted).toBe(true);

    await act(async () => {
      es.emitDigest({ date: "2026-11-15", rows: [digest("sse", "推送热点", "2026-11-15")] });
    });
    expect(requests[1].signal?.aborted).toBe(true);
    await act(async () => {
      older.resolve(response({ date: "2026-11-13", rows: [digest("old", "旧补拉")] }));
      newer.resolve(response({ date: "2026-11-14", rows: [digest("late", "迟到快照")] }));
      await Promise.all([older.promise, newer.promise]);
    });
    expect(screen.getByText("推送热点")).toBeTruthy();
    expect(screen.queryByText("旧补拉")).toBeNull();
    expect(screen.queryByText("迟到快照")).toBeNull();
    expect(screen.getByText("最新 2026-11-15 09:00")).toBeTruthy();
  });

  it("卸载中止 POST 和等待计时器，不再发起状态轮询", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      requests.push({ url, signal: init?.signal ?? undefined });
      return response({ accepted: true });
    }));
    const view = render(<HotspotFeed initialDate="2026-11-12" initialRows={initialRows} />);
    fireEvent.click(screen.getByRole("button", { name: "立即抓取热点" }));
    await act(async () => { await Promise.resolve(); });
    expect(requests.map((r) => r.url)).toEqual(["/api/hotspots/run"]);

    view.unmount();
    expect(requests[0].signal?.aborted).toBe(true);
    expect(EventSourceMock.instances[0].closed).toBe(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
    expect(requests.map((r) => r.url)).toEqual(["/api/hotspots/run"]);
  });

  it("StrictMode 重建后仍可刷新；accepted:false 保留原有提示", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      requests.push({ url });
      if (url === "/api/hotspots/run") return response({ accepted: false });
      return response({ date: "2026-11-13", rows: initialRows });
    }));
    render(<StrictMode><HotspotFeed initialDate="2026-11-12" initialRows={initialRows} /></StrictMode>);
    const live = EventSourceMock.instances.at(-1)!;
    await act(async () => { live.onopen?.(); });
    expect(requests.some((r) => r.url === "/api/hotspots?limit=30")).toBe(true);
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
      return response({ date: "2026-11-13", rows: initialRows });
    }));
    render(<HotspotFeed initialDate="2026-11-12" initialRows={initialRows} />);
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
      return response({ date: "2026-11-13", rows: initialRows });
    }));
    render(<HotspotFeed initialDate="2026-11-12" initialRows={initialRows} />);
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
    ...digest("r1", "创新药BD出海持续兑现", "2026-11-13"),
    boardTags: tags,
    related,
  });
  const fundsLinks = () => Array.from(document.querySelectorAll('a[href^="/funds/"]'));

  it("相关区只展示基金：口径标题、基金名+代码链接到 /funds/<code>，股票不混排", () => {
    render(
      <HotspotFeed
        initialDate="2026-11-13"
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
        initialDate="2026-11-13"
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

  it("无基金关联时仍显示口径标题与相关区，主按钮禁用并提示“暂未匹配到相关基金”", () => {
    render(
      <HotspotFeed
        initialDate="2026-11-13"
        initialRows={[
          rowWith([], ["创新药"]),
          { ...digest("r2", "仅历史股票关联的热点"), related: [{ type: "stock", code: "600056", name: "中国医药", board: "创新药" }] },
        ]}
      />,
    );

    expect(
      screen.getAllByText("相关基金（按基金名称关键词匹配，仅作研究线索）"),
    ).toHaveLength(2);
    const disabled = screen.getAllByRole("button", { name: "暂未匹配到相关基金" });
    expect(disabled).toHaveLength(2);
    for (const b of disabled) {
      expect((b as HTMLButtonElement).disabled).toBe(true);
      expect(b.getAttribute("title")).toBe("暂未匹配到相关基金");
    }
    expect(fundsLinks()).toHaveLength(0);
    expect(screen.queryByRole("link", { name: /^去分析/ })).toBeNull();
    expect(screen.queryByText("中国医药")).toBeNull();
  });

  it("单卡最多 8 只基金：默认展示前 6 只，可展开 +N 更多并收起", () => {
    const eight = Array.from({ length: 8 }, (_, i) =>
      fund(`F00${i}`, `主题基金${i}`, "AI算力"),
    );
    render(<HotspotFeed initialDate="2026-11-13" initialRows={[rowWith(eight)]} />);

    expect(fundsLinks()).toHaveLength(6);
    expect(screen.queryByRole("link", { name: /主题基金7/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "+2 更多" }));
    expect(fundsLinks()).toHaveLength(8);
    expect(screen.getByRole("link", { name: /主题基金7/ }).getAttribute("href")).toBe("/funds/F007");
    fireEvent.click(screen.getByRole("button", { name: "收起" }));
    expect(fundsLinks()).toHaveLength(6);
  });

  it("maxVisible 只限制渲染条数：刷新仍拉 30 条，SSE 新数据也受同一渲染上限约束", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        requests.push({ url });
        return response({
          date: "2026-11-13",
          rows: [digest("n1", "刷新热点A"), digest("n2", "刷新热点B"), digest("n3", "刷新热点C")],
        });
      }),
    );
    const initial = [
      digest("i1", "初始热点1"),
      digest("i2", "初始热点2"),
      digest("i3", "初始热点3"),
      digest("i4", "初始热点4"),
    ];
    render(<HotspotFeed initialDate="2026-11-13" initialRows={initial} maxVisible={2} />);

    expect(screen.getByText("初始热点1")).toBeTruthy();
    expect(screen.getByText("初始热点2")).toBeTruthy();
    expect(screen.queryByText("初始热点3")).toBeNull();
    expect(screen.queryByText("初始热点4")).toBeNull();

    await act(async () => { EventSourceMock.instances[0].onopen?.(); });
    expect(requests[0].url).toBe("/api/hotspots?limit=30");
    expect(screen.getByText("刷新热点A")).toBeTruthy();
    expect(screen.getByText("刷新热点B")).toBeTruthy();
    expect(screen.queryByText("刷新热点C")).toBeNull(); // 返回 3 条，只渲染前 2 条

    await act(async () => {
      EventSourceMock.instances[0].emitDigest({
        date: "2026-11-14",
        rows: [
          digest("s1", "推送热点1", "2026-11-14"),
          digest("s2", "推送热点2", "2026-11-14"),
          digest("s3", "推送热点3", "2026-11-14"),
        ],
      });
    });
    expect(screen.getByText("推送热点1")).toBeTruthy();
    expect(screen.getByText("推送热点2")).toBeTruthy();
    expect(screen.queryByText("推送热点3")).toBeNull();
    expect(screen.getByText("最新 2026-11-14 09:00")).toBeTruthy();
  });
});
