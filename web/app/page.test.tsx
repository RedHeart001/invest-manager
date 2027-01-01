// @vitest-environment node

import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ listDigests: vi.fn() }));

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children?: React.ReactNode }) => (
    <a href={href} {...rest}>{children}</a>
  ),
}));
vi.mock("@/lib/hotspots", () => ({ listDigests: mocks.listDigests }));

import { beijingToday } from "@/lib/time";
import { shiftIsoDate } from "@/lib/hotspot-window";
import Home, { dynamic as routeDynamic } from "./page";

const row = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  date: beijingToday(),
  title: `热点标题 ${id}`,
  summary: `热点摘要 ${id}`,
  boardTags: ["游戏", "传媒", "游戏"],
  sourceUrls: [],
  related: [],
  newsSources: [],
  engine: "llm",
  degraded: false,
  note: null,
  publishedAt: null,
  createdAt: `${beijingToday()}T09:00:00.000Z`,
  ...over,
});

async function html(): Promise<string> {
  return renderToStaticMarkup(await Home());
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.listDigests.mockResolvedValue({ date: beijingToday(), rows: [row("h1")] });
});

describe("首页只展示今天的最新热点摘要", () => {
  it("读取北京时间今天的最近 6 条（按消息时间），不混入昨天或更早", async () => {
    const today = beijingToday();
    const yesterday = shiftIsoDate(today, -1);
    expect(routeDynamic).toBe("force-dynamic");
    const todayRows = Array.from({ length: 10 }, (_, i) => {
      const n = i + 1;
      return row(`h${n}`, {
        publishedAt: new Date(`${today}T${String(n).padStart(2, "0")}:00:00.000Z`).toISOString(),
      });
    });
    mocks.listDigests.mockResolvedValue({
      date: today,
      rows: [
        row("old", { date: yesterday, publishedAt: `${yesterday}T23:59:00.000Z` }),
        ...todayRows,
      ],
    });
    const out = await html();
    expect(mocks.listDigests).toHaveBeenCalledWith({ date: today, limit: 6, order: "message" });
    expect(out).toContain("今天市场在关心什么");
    expect(out).toContain("今日热点");
    expect(out).not.toContain("近期热点");
    for (let n = 10; n >= 5; n--) expect(out).toContain(`热点摘要 h${n}`);
    expect(out).not.toContain("热点摘要 h4");
    expect(out).not.toMatch(/热点摘要 h1(?!\d)/);
    expect(out).not.toContain("热点摘要 old");
  });

  it("卡片显示消息/汇总时间、最多两个主题与关联基金数量，并深链热点页锚点", async () => {
    const today = beijingToday();
    mocks.listDigests.mockResolvedValue({
      date: today,
      rows: [row("h1", {
        createdAt: `${today}T09:06:00.000Z`,
        publishedAt: `${today}T08:00:00.000Z`,
        related: [
          { type: "fund", code: "000001", name: "华夏成长混合" },
          { type: "fund", code: "110022", name: "易方达消费" },
          { type: "stock", code: "600519", name: "贵州茅台" },
        ],
      })],
    });
    const out = await html();
    expect(out).toContain('href="/hotspots#hotspot-h1"');
    expect(out).toContain("游戏");
    expect(out).toContain("传媒");
    expect(out.match(/游戏/g)).toHaveLength(1);
    expect(out).toContain("消息 16:00 / 汇总 17:06");
    expect(out).toContain("关联 2 只基金");
    expect(out).not.toContain("华夏成长混合");
    expect(out).not.toContain("去分析");
    expect(out).not.toContain("相关文章");
    expect(out).not.toContain("data-hotspot-feed");
    expect(out).not.toContain("基金工作台");
    expect(out).toContain('href="/hotspots"');
    expect(out).toContain('href="/search"');
  });

  it("没有有效消息时间时显式显示消息时间未知，不拿汇总时间冒充", async () => {
    const today = beijingToday();
    mocks.listDigests.mockResolvedValue({
      date: today,
      rows: [row("h1", { createdAt: `${today}T09:06:00.000Z`, publishedAt: null })],
    });
    const out = await html();
    expect(out).toContain("消息时间未知 / 汇总 17:06");
  });

  it("跨日消息带日期展示，按北京时间而非 UTC 日期判定", async () => {
    const today = beijingToday();
    const yesterday = shiftIsoDate(today, -1);
    mocks.listDigests.mockResolvedValue({
      date: today,
      rows: [
        row("prev-day", {
          createdAt: `${today}T00:30:00.000Z`,
          publishedAt: `${yesterday}T14:00:00.000Z`,
        }),
        row("utc-boundary", {
          createdAt: `${today}T00:30:00.000Z`,
          publishedAt: `${yesterday}T17:30:00.000Z`,
        }),
      ],
    });
    const out = await html();
    expect(out).toContain(`消息 ${yesterday.slice(5)} 22:00 / 汇总 08:30`);
    expect(out).toContain("消息 01:30 / 汇总 08:30");
    expect(out).not.toContain("消息 22:00 / 汇总 08:30");
  });

  it("无匹配基金时明确显示暂未匹配", async () => {
    mocks.listDigests.mockResolvedValue({ date: beijingToday(), rows: [row("h1")] });
    const out = await html();
    expect(out).toContain("暂未匹配到相关基金");
    expect(out).not.toContain("关联 0 只基金");
  });

  it("今天无热点时给出空态并引导完整热点页，不误报失败", async () => {
    mocks.listDigests.mockResolvedValue({ date: null, rows: [] });
    const out = await html();
    expect(out).toContain("今日暂时没有热点数据");
    expect(out).toContain('href="/hotspots"');
    expect(out).not.toContain('role="alert"');
  });

  it("热点读取失败只影响首页内容，明确告警且不显示旧基金工作台", async () => {
    mocks.listDigests.mockResolvedValue(null as unknown as { rows: [] });
    const out = await html();
    expect(out).toContain('role="alert"');
    expect(out).toContain("今日热点读取失败：热点加载失败");
    expect(out).not.toContain("基金工作台");
  });
});
