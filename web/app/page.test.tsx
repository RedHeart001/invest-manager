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

import Home, { dynamic as routeDynamic } from "./page";

const row = (id: string, over: Record<string, unknown> = {}) => ({
  id, date: "2026-12-30", title: `热点标题 ${id}`, summary: `热点摘要 ${id}`, boardTags: ["游戏", "传媒", "游戏"],
  sourceUrls: [], related: [], newsSources: [], engine: "llm", degraded: false,
  note: null, createdAt: "2026-12-30T09:00:00.000Z", ...over,
});

async function html(): Promise<string> {
  return renderToStaticMarkup(await Home());
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.listDigests.mockResolvedValue({ date: "2026-12-30", rows: [row("h1")] });
});

describe("首页仅展示近期热点摘要", () => {
  it("取最近 30 条但最多只展示 6 条紧凑摘要", async () => {
    expect(routeDynamic).toBe("force-dynamic");
    mocks.listDigests.mockResolvedValue({
      date: "2026-12-30",
      rows: Array.from({ length: 10 }, (_, i) => row(`h${i + 1}`)),
    });
    const out = await html();
    expect(mocks.listDigests).toHaveBeenCalledWith({ limit: 30 });
    expect(out).toContain("今天市场在关心什么");
    expect(out).toContain("近期热点");
    for (let i = 1; i <= 6; i++) expect(out).toContain(`热点摘要 h${i}`);
    expect(out).not.toContain("热点摘要 h7");
    expect(out).not.toContain("热点摘要 h10");
  });

  it("卡片只有标题/两行摘要/最多两个主题/时间/关联基金数量，并深链到热点页锚点", async () => {
    mocks.listDigests.mockResolvedValue({
      date: "2026-12-30",
      rows: [row("h1", {
        createdAt: "2026-12-30T09:06:00.000Z",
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
    expect(out).toContain("12-30 17:06");
    expect(out).toContain("关联 2 只基金");
    expect(out).not.toContain("华夏成长混合");
    expect(out).not.toContain("去分析");
    expect(out).not.toContain("相关文章");
    expect(out).not.toContain("data-hotspot-feed");
    expect(out).not.toContain("基金工作台");
    expect(out).toContain('href="/hotspots"');
    expect(out).toContain('href="/search"');
  });

  it("无匹配基金时明确显示暂未匹配", async () => {
    const out = await html();
    expect(out).toContain("暂未匹配到相关基金");
    expect(out).not.toContain("关联 0 只基金");
  });

  it("空热点给出空态并引导完整热点页，不误报失败", async () => {
    mocks.listDigests.mockResolvedValue({ date: null, rows: [] });
    const out = await html();
    expect(out).toContain("今日暂时没有热点数据");
    expect(out).toContain('href="/hotspots"');
    expect(out).not.toContain('role="alert"');
  });

  it("热点读取失败只影响首页内容，明确告警且不显示旧基金工作台", async () => {
    mocks.listDigests.mockResolvedValue(null as unknown as { rows: [] });
    let out = await html();
    expect(out).toContain('role="alert"');
    expect(out).toContain("近期热点读取失败：热点加载失败");
    expect(out).not.toContain("基金工作台");
  });
});
