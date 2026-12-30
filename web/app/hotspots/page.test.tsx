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
  default: ({
    initialDate,
    initialRows,
    maxVisible,
  }: {
    initialDate: string | null;
    initialRows: unknown[];
    maxVisible?: number;
  }) => (
    <div
      data-hotspot-feed="true"
      data-date={initialDate ?? ""}
      data-rows={String(initialRows.length)}
      data-max={String(maxVisible ?? "")}
    />
  ),
}));
vi.mock("@/lib/hotspots", () => ({ listDigests: mocks.listDigests }));

import HotspotsPage, { dynamic as routeDynamic } from "./page";

async function html(): Promise<string> {
  return renderToStaticMarkup(await HotspotsPage());
}

beforeEach(() => {
  mocks.listDigests.mockReset();
});

describe("近期热点完整页 /hotspots", () => {
  it("纯读请求 limit=30，完整透传 30 条且不设渲染上限，带口径与返回入口", async () => {
    const rows = Array.from({ length: 30 }, (_, i) => ({ id: `row-${i + 1}` }));
    mocks.listDigests.mockResolvedValue({ date: "2026-11-13", rows });

    const out = await html();

    expect(routeDynamic).toBe("force-dynamic");
    expect(mocks.listDigests).toHaveBeenCalledTimes(1);
    expect(mocks.listDigests).toHaveBeenCalledWith({ limit: 30 });
    expect(out).toContain("<h1");
    expect(out).toContain("近期热点");
    expect(out).toContain('href="/"');
    expect(out).toContain("返回基金工作台");
    expect(out).toContain(
      "从市场热点找基金研究线索；关联基金按基金名称关键词匹配，仅作研究线索，不代表成分、持仓或推荐。",
    );
    expect(out).toContain('data-hotspot-feed="true"');
    expect(out).toContain('data-date="2026-11-13"');
    expect(out).toContain('data-rows="30"');
    expect(out).toContain('data-max=""'); // 未传 maxVisible：30 条全部渲染
    expect(out).not.toContain('role="alert"');
  });

  it("空数据正常渲染空态口径，不显示错误", async () => {
    mocks.listDigests.mockResolvedValue({ date: null, rows: [] });

    const out = await html();

    expect(out).toContain("近期热点");
    expect(out).toContain("仅作研究线索，不代表成分、持仓或推荐。");
    expect(out).toContain('data-hotspot-feed="true"');
    expect(out).toContain('data-date=""');
    expect(out).toContain('data-rows="0"');
    expect(out).toContain('data-max=""');
    expect(out).not.toContain('role="alert"');
  });

  it("读取失败显示错误提示且不渲染热点列表，页面口径与返回入口仍在", async () => {
    mocks.listDigests.mockRejectedValue(new Error("db down"));

    const out = await html();

    expect(out).toContain('role="alert"');
    expect(out).toContain("近期热点读取失败：db down");
    expect(out).not.toContain("data-hotspot-feed");
    expect(out).toContain("从市场热点找基金研究线索；关联基金按基金名称关键词匹配，仅作研究线索，不代表成分、持仓或推荐。");
    expect(out).toContain("返回基金工作台");
  });

  it("非 Error 异常使用兜底文案", async () => {
    mocks.listDigests.mockRejectedValue("boom");

    const out = await html();

    expect(out).toContain('role="alert"');
    expect(out).toContain("近期热点读取失败：热点加载失败");
    expect(out).not.toContain("data-hotspot-feed");
  });
});
