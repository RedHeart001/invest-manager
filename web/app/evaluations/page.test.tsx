// @vitest-environment node

import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ listFundEvaluations: vi.fn() }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children?: React.ReactNode }) => <a href={href} {...rest}>{children}</a>,
}));
vi.mock("@/lib/fund-evaluation", () => ({ listFundEvaluations: mocks.listFundEvaluations }));

import EvaluationsPage, { dynamic as routeDynamic } from "./page";

const row = (id: string, code: string, verifiedAt: string, over: Record<string, unknown> = {}) => ({
  id, code, methodologyVersion: "fund-facts-v1", inputHash: "h", status: "ok", asOf: "2026-12-28",
  createdAt: verifiedAt, verifiedAt, ...over,
});

async function html(): Promise<string> {
  return renderToStaticMarkup(await EvaluationsPage());
}

beforeEach(() => mocks.listFundEvaluations.mockReset());

describe("评估记录独立页 /evaluations", () => {
  it("取最近 50 条并展示可复核信息", async () => {
    expect(routeDynamic).toBe("force-dynamic");
    mocks.listFundEvaluations.mockResolvedValue([row("a1", "110022", "2026-12-29T10:00:00Z")]);
    const out = await html();
    expect(mocks.listFundEvaluations).toHaveBeenCalledWith({ limit: 50 });
    expect(out).toContain("评估记录");
    expect(out).toContain("110022");
    expect(out).toContain("数据可评估");
    expect(out).toContain("数据截至");
    expect(out).toContain("最近 1 条 · 1 只基金");
  });

  it("按基金归并：最新单独展示，历史折叠且全部可深链到对应快照", async () => {
    mocks.listFundEvaluations.mockResolvedValue([
      row("a-old", "110022", "2026-12-28T10:00:00Z", { status: "partial" }),
      row("b1", "000001", "2026-12-29T12:00:00Z", { status: "insufficient" }),
      row("a-new", "110022", "2026-12-29T10:00:00Z"),
    ]);
    const out = await html();
    expect(out).toContain("历史核验 1 条（展开查看）");
    expect(out).toContain("/funds/110022?snapshot=a-new");
    expect(out).toContain("/funds/110022?snapshot=a-old");
    expect(out).toContain("/funds/000001?snapshot=b1");
    expect(out).toContain("部分可用（需看局限）");
    expect(out).toContain("数据不足，不能用于建议");
    expect(out).toContain("最近 3 条 · 2 只基金");
  });

  it("空列表给出空态与基金库入口", async () => {
    mocks.listFundEvaluations.mockResolvedValue([]);
    const out = await html();
    expect(out).toContain("还没有保存的评估记录");
    expect(out).toContain('href="/search"');
    expect(out).not.toContain('role="alert"');
  });

  it("返回异常明确告警，不伪装成空记录", async () => {
    mocks.listFundEvaluations.mockResolvedValue(null as unknown as []);
    const out = await html();
    expect(out).toContain('role="alert"');
    expect(out).toContain("评估记录读取失败：评估记录返回格式异常");
    expect(out).toContain("不能确认有没有评估记录");
    expect(out).not.toContain("还没有保存的评估记录");
  });
});
