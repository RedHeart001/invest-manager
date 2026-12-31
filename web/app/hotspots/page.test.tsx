// @vitest-environment node

import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ listDigests: vi.fn() }));

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children?: React.ReactNode }) => (
    <a href={href} {...rest}>{children}</a>
  ),
}));
vi.mock("../HotspotFeed", () => ({
  default: ({ initialRows }: { initialRows: unknown[] }) => (
    <div data-hotspot-feed="true" data-rows={String(initialRows.length)} />
  ),
}));
vi.mock("@/lib/hotspots", () => ({ listDigests: mocks.listDigests }));

import HotspotsPage, { dynamic as routeDynamic } from "./page";

const COPY = "从最近 7 天（含今天，最多展示最近 200 条）的市场热点找基金研究线索；关联基金按基金名称关键词匹配，仅作研究线索，不代表成分、持仓或推荐。";

async function html(): Promise<string> {
  return renderToStaticMarkup(await HotspotsPage());
}

beforeEach(() => {
  mocks.listDigests.mockReset();
});

describe("近期热点完整页 /hotspots", () => {
  it("读取近 7 天最多 200 条并完整透传给信息流，带新口径与返回入口", async () => {
    const rows = Array.from({ length: 200 }, (_, i) => ({ id: `row-${i + 1}` }));
    mocks.listDigests.mockResolvedValue({ date: "2026-12-31", rows });

    const out = await html();

    expect(routeDynamic).toBe("force-dynamic");
    expect(mocks.listDigests).toHaveBeenCalledTimes(1);
    expect(mocks.listDigests).toHaveBeenCalledWith({ days: 7, limit: 200 });
    expect(out).toContain("<h1");
    expect(out).toContain("近期热点");
    expect(out).toContain('href="/"');
    expect(out).toContain("返回首页");
    expect(out).toContain(COPY);
    expect(out).toContain('data-hotspot-feed="true"');
    expect(out).toContain('data-rows="200"');
    expect(out).not.toContain("data-date");
    expect(out).not.toContain("data-max");
    expect(out).not.toContain('role="alert"');
  });

  it("空数据正常渲染空态口径，不显示错误", async () => {
    mocks.listDigests.mockResolvedValue({ date: null, rows: [] });

    const out = await html();

    expect(out).toContain("近期热点");
    expect(out).toContain("仅作研究线索，不代表成分、持仓或推荐。");
    expect(out).toContain('data-hotspot-feed="true"');
    expect(out).toContain('data-rows="0"');
    expect(out).not.toContain('role="alert"');
  });

  it("读取失败显示错误提示且不渲染热点列表，页面口径与返回入口仍在", async () => {
    mocks.listDigests.mockRejectedValue(new Error("db down"));

    const out = await html();

    expect(out).toContain('role="alert"');
    expect(out).toContain("近期热点读取失败：db down");
    expect(out).not.toContain("data-hotspot-feed");
    expect(out).toContain(COPY);
    expect(out).toContain("返回首页");
  });

  it("非 Error 异常使用兜底文案", async () => {
    mocks.listDigests.mockRejectedValue("boom");

    const out = await html();

    expect(out).toContain('role="alert"');
    expect(out).toContain("近期热点读取失败：热点加载失败");
    expect(out).not.toContain("data-hotspot-feed");
  });
});
