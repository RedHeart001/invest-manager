// @vitest-environment node

import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getInvestorProfile: vi.fn(),
  listFundPositions: vi.fn(),
  listFundEvaluations: vi.fn(),
}));

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children?: React.ReactNode }) => (
    <a href={href} {...rest}>{children}</a>
  ),
}));
vi.mock("./components/FundPositionPanel", () => ({ default: () => null }));
vi.mock("@/lib/investor-profile", () => ({
  DEFAULT_PROFILE: {
    investmentHorizon: null, riskTolerance: null, maxDrawdownPct: null, productRestrictions: [], degraded: false,
  },
  getInvestorProfile: mocks.getInvestorProfile,
}));
vi.mock("@/lib/fund-positions", () => ({ listFundPositions: mocks.listFundPositions }));
vi.mock("@/lib/fund-evaluation", () => ({ listFundEvaluations: mocks.listFundEvaluations }));

import Home from "./page";

const createdAt = "2026-01-02T01:02:03.000Z";
const verifiedAt = "2026-12-29T04:05:06.000Z";

function shanghai(iso: string): string {
  return new Date(iso).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false });
}

async function html(): Promise<string> {
  return renderToStaticMarkup(await Home());
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getInvestorProfile.mockResolvedValue({
    investmentHorizon: "long_term", riskTolerance: "balanced", maxDrawdownPct: 25,
    productRestrictions: [], degraded: false,
  });
  mocks.listFundPositions.mockResolvedValue([]);
  mocks.listFundEvaluations.mockResolvedValue([{
    id: "snap-1", code: "110022", methodologyVersion: "fund-facts-v1", inputHash: "h",
    status: "ok", asOf: "2026-12-29", createdAt, verifiedAt,
  }]);
});

describe("基金工作台首页异常与时间展示", () => {
  it("档案读取抛错时不展示默认值或补全引导，持仓与最近评估仍独立可用", async () => {
    mocks.getInvestorProfile.mockRejectedValue(new Error("档案库暂不可用"));
    mocks.listFundPositions.mockResolvedValue([{ id: "p1", code: "110022", shares: 1000, avgCost: 2.5, confirmedAt: "2026-12-29T00:00:00.000Z", note: null, updatedAt: "2026-12-29T00:00:00.000Z" }]);
    const out = await html();

    expect(out).toContain("个人档案本次读取异常：不把默认值当作你已确认的条件，无法完成档案适配。请刷新页面重试；持仓记录仍独立可用。");
    expect(out).toContain("部分数据加载失败：档案库暂不可用");
    expect(out.match(/读取失败，暂不能确认/g)).toHaveLength(3);
    expect(out).not.toContain("未填写");
    expect(out).not.toContain("还缺：");
    expect(out).not.toContain(">长期<");
    expect(out).toContain("110022");
    expect(out).toContain("最近核验");
  });

  it("档案返回降级标记时与抛错同样处理", async () => {
    mocks.getInvestorProfile.mockResolvedValue({
      investmentHorizon: "long_term", riskTolerance: "balanced", maxDrawdownPct: 25,
      productRestrictions: [], degraded: true,
    });
    const out = await html();
    expect(out).toContain("个人档案本次读取异常");
    expect(out.match(/读取失败，暂不能确认/g)).toHaveLength(3);
    expect(out).not.toContain("部分数据加载失败");
    expect(out).not.toContain(">长期<");
  });

  it("正常档案仍提示缺失字段，最近评估同时展示生成与最近核验时间", async () => {
    mocks.getInvestorProfile.mockResolvedValue({
      investmentHorizon: null, riskTolerance: null, maxDrawdownPct: null,
      productRestrictions: [], degraded: false,
    });
    const out = await html();
    expect(out).toContain("还缺：投资期限、风险承受、可承受最大回撤");
    expect(out).toContain("按最近核验时间倒序");
    expect(out).toContain(`生成于 ${shanghai(createdAt)}`);
    expect(out).toContain(`最近核验 ${shanghai(verifiedAt)}`);
    expect(out).not.toContain("个人档案本次读取异常");
  });

  it("持仓与评估读取失败分别提示，不影响档案与其余内容", async () => {
    mocks.listFundPositions.mockRejectedValue(new Error("持仓表不可读"));
    mocks.listFundEvaluations.mockRejectedValue(new Error("评估表不可读"));
    const out = await html();
    expect(out).toContain("部分数据加载失败：持仓表不可读；评估表不可读");
    expect(out).toContain("基金工作台");
    expect(out).toContain("你的决策条件");
    expect(out).not.toContain("个人档案本次读取异常");
  });
});
