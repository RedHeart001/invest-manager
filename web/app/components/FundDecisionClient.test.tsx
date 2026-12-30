// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { FundEvaluationView } from "@/lib/fund-evaluation";
import { FUND_METHODOLOGY_VERSION, type FundDossier } from "@/lib/fund-facts";
import FundDecisionClient from "./FundDecisionClient";

const nav = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }));

vi.mock("next/navigation", () => ({ useRouter: () => nav }));

const dossier: FundDossier = {
  code: "110022", asOf: "2026-12-29", status: "ok", degraded: false, note: null, source: "akshare",
  identity: {
    fullName: "示例基金", name: "示例基金", type: "股票型", inceptionDate: "2010-08-20",
    sizeText: "101.09亿元", sizeAsOf: "2026-09-30", manager: "张三", company: "示例基金公司",
    custodian: "示例银行", benchmark: "示例指数", trackingTarget: null,
    annualFees: { managementPct: 1.2, custodianPct: 0.2, salesServicePct: null }, supported: true, unsupportedReason: null,
  },
  performance: {
    basis: "dividend_reinvested_nav_growth", startDate: "2010-08-20", endDate: "2026-12-29", observations: 3955,
    windows: [{
      key: "1y", label: "近 1 年", startDate: "2025-12-29", endDate: "2026-12-29", spanDays: 365,
      totalReturnPct: 12.34, annualizedReturnPct: 12.34, annualizedVolatilityPct: 12,
      maxDrawdownPct: 15, drawdownPeakDate: "2026-03-01", drawdownTroughDate: "2026-04-01",
      recoveryDate: null, recoveryDays: null, observations: 244,
    }],
    dataGaps: [], peer: null,
  },
  disclosure: null, gaps: [], sources: ["ak.fund_overview_em"],
};

type ViewOverride = Omit<Partial<FundEvaluationView>, "conditions"> & { conditions?: Partial<FundEvaluationView["conditions"]> };

function makeView(over: ViewOverride = {}): FundEvaluationView {
  const base: FundEvaluationView = {
    id: "snap-1", code: "110022", methodologyVersion: FUND_METHODOLOGY_VERSION, inputHash: "hash",
    createdAt: "2026-12-20T02:00:00.000Z", verifiedAt: "2026-12-29T02:00:00.000Z",
    assessment: { methodologyVersion: FUND_METHODOLOGY_VERSION, status: "ok", dataAsOf: "2026-12-29", blockers: [], caveats: ["示例局限"] },
    suitability: {
      status: "can_discuss_conditions", missing: [],
      reasons: [{ code: "drawdown", severity: "info", message: "历史最大回撤不是未来保证。" }],
    },
    dossier,
    conditions: {
      investmentHorizon: "long_term", riskTolerance: "balanced", maxDrawdownPct: 25,
      productRestrictions: ["不买主题基金"], profileDegraded: false, positionsRecorded: 1,
    },
  };
  return { ...base, ...over, conditions: { ...base.conditions, ...over.conditions } };
}

function okResponse(body: unknown): Response {
  return { ok: true, status: 200, json: async () => body } as Response;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

beforeEach(() => {
  nav.replace.mockReset();
  nav.refresh.mockReset();
});

describe("基金评估交互", () => {
  it("取数期间两个按钮共享禁用状态，并在完成后恢复", async () => {
    let resolveFetch!: (r: Response) => void;
    const pending = new Promise<Response>((resolve) => { resolveFetch = resolve; });
    vi.stubGlobal("fetch", vi.fn(() => pending));

    render(<FundDecisionClient code="110022" initialView={null} positions={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "开始评估" }));
    expect((screen.getByRole("button", { name: "评估中…" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "重新取数" }) as HTMLButtonElement).disabled).toBe(true);

    resolveFetch(okResponse({ ok: true, snapshotId: "snap-1", outcome: "created", view: makeView() }));
    await screen.findByRole("status");
    expect((screen.getByRole("button", { name: "检查更新" }) as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByRole("button", { name: "重新取数" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("重新取数时仅被点击按钮显示取数中，另一个按钮仍禁用", async () => {
    let resolveFetch!: (r: Response) => void;
    const pending = new Promise<Response>((resolve) => { resolveFetch = resolve; });
    vi.stubGlobal("fetch", vi.fn(() => pending));

    render(<FundDecisionClient code="110022" initialView={makeView()} positions={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "重新取数" }));
    expect((screen.getByRole("button", { name: "取数中…" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "检查更新" }) as HTMLButtonElement).disabled).toBe(true);

    resolveFetch(okResponse({ ok: true, snapshotId: "snap-1", outcome: "verified", view: makeView() }));
    await screen.findByRole("status");
  });

  it.each([
    ["reused", "本次直接复用，没有重新取数"],
    ["verified", "本次只更新核验时间，没有新建记录"],
    ["created", "已获取公开数据并保存为一份新的评估记录"],
  ] as const)("返回 %s 时给出对应提示并更新深链", async (outcome, expected) => {
    const fetchMock = vi.fn(() => Promise.resolve(okResponse({
      ok: true, snapshotId: "snap-1", outcome, view: makeView(),
    })));
    vi.stubGlobal("fetch", fetchMock);

    render(<FundDecisionClient code="110022" initialView={null} positions={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "开始评估" }));
    const status = await screen.findByRole("status");
    expect(status.textContent).toContain(expected);
    expect(nav.replace).toHaveBeenCalledWith("/funds/110022?snapshot=snap-1");
    expect(await screen.findByText(/生成于/)).toBeTruthy();
    expect(screen.getByText(/^最近核验 \d/)).toBeTruthy();
    expect(screen.getByText(new RegExp(`方法版本 ${FUND_METHODOLOGY_VERSION}`))).toBeTruthy();
  });

  it("接口失败时显示服务端错误且不跳转", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve({
      ok: false, status: 502, json: async () => ({ ok: false, error: "数据源暂时不可用" }),
    } as Response)));

    render(<FundDecisionClient code="110022" initialView={null} positions={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "开始评估" }));
    expect((await screen.findByRole("alert")).textContent).toContain("数据源暂时不可用");
    expect(nav.replace).not.toHaveBeenCalled();
  });

  it("旧方法快照明确只作历史参考，当前方法快照不出现旧口径警告", () => {
    render(<FundDecisionClient code="110022" initialView={makeView({ methodologyVersion: "fund-facts-v0" })} positions={[]} />);
    expect(screen.getByRole("alert").textContent).toContain("旧评估口径");
    expect(screen.getByRole("alert").textContent).toContain("仅可参考历史记录");

    cleanup();
    render(<FundDecisionClient code="110022" initialView={makeView()} positions={[]} />);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("档案读取失败时不把旧值或限制当已确认条件", () => {
    const degraded = makeView({
      suitability: {
        status: "needs_information", missing: ["profile", "holdings"],
        reasons: [{ code: "profile", severity: "warning", message: "个人档案读取失败，不能完成适配。" }],
      },
      conditions: { profileDegraded: true, productRestrictions: ["不买主题基金"] },
    });
    render(<FundDecisionClient code="110022" initialView={degraded} positions={[]} />);

    const missing = screen.getByText(/还需处理：/);
    expect(missing.textContent).toContain("个人档案（本次读取失败）");
    expect(missing.textContent).toContain("个人档案本次读取失败，暂不能确认你的条件，请刷新页面重试");
    expect(missing.textContent).toContain("尚未录入手动持仓");
    expect(missing.textContent).not.toContain("可到");
    expect(screen.getAllByText("读取失败，暂不能确认").length).toBe(3);
    expect(screen.queryByText("长期")).toBeNull();
    expect(screen.queryByText("平衡／中等风险")).toBeNull();
    expect(screen.queryByText("25%")).toBeNull();
    expect(screen.queryByText(/不买主题基金/)).toBeNull();
    expect(screen.queryByText(/个人档案未完整填写/)).toBeNull();
  });

  it("深链或持仓读取异常分别提示，空持仓区不代表零持仓", () => {
    render(
      <FundDecisionClient
        code="110022"
        initialView={null}
        positions={[]}
        snapshotError="指定的评估快照不存在或不属于这只基金，未展示该快照。"
        positionsError="持仓读取失败：数据库暂不可用；持仓区为空仅表示本次未加载，不代表没有持仓。"
      />,
    );
    const alerts = screen.getAllByRole("alert").map((el) => el.textContent).join("\n");
    expect(alerts).toContain("指定的评估快照不存在或不属于这只基金");
    expect(alerts).toContain("持仓读取失败：数据库暂不可用");
    expect(screen.getByText(/本次未加载到可用的评估证据/)).toBeTruthy();
    expect(screen.queryByText(/尚无评估快照/)).toBeNull();
  });

  it("首屏分开呈现资料可用性与个人适配，并把记录元数据收进折叠区", () => {
    const view = makeView({
      assessment: {
        methodologyVersion: FUND_METHODOLOGY_VERSION,
        status: "partial",
        dataAsOf: "2026-12-29",
        blockers: [],
        caveats: ["示例局限"],
      },
      suitability: {
        status: "needs_information",
        missing: ["investmentHorizon", "holdings"],
        reasons: [{ code: "horizon", severity: "warning", message: "还需要补充投资期限与持仓信息。" }],
      },
    });
    render(<FundDecisionClient code="110022" initialView={view} latestSnapshotId="snap-1" positions={[]} />);

    const overview = screen.getByRole("heading", { name: "先看这两件事" }).closest("section") as HTMLElement;
    expect(within(overview).getByText("公开资料是否够用")).toBeTruthy();
    expect(within(overview).getByText("资料部分可用")).toBeTruthy();
    expect(within(overview).getByText("与你的条件是否匹配")).toBeTruthy();
    expect(within(overview).getByText("还需补充信息")).toBeTruthy();
    expect(within(overview).getByRole("link", { name: "查看 1 项限制与说明 →" }).getAttribute("href")).toBe("#data-quality");
    expect(within(overview).getByRole("link", { name: "补充个人档案 →" }).getAttribute("href")).toBe("/settings/profile");

    const fit = screen.getByRole("heading", { name: "与我的条件" }).closest("section") as HTMLElement;
    expect(within(fit).getByText(/还需处理：投资期限、已确认的基金持仓/)).toBeTruthy();
    expect(within(fit).getByText(/可到/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "检查更新" })).toBeTruthy();
    expect(screen.queryByText("历史评估记录")).toBeNull();
    expect(screen.queryByRole("link", { name: "持仓与公告" })).toBeNull();

    const metadata = screen.getByText("评估记录依据（快照 ID、核验与方法版本）").closest("details") as HTMLElement;
    expect(metadata).toBeTruthy();
    expect(metadata.hasAttribute("open")).toBe(false);
    expect(within(metadata).getByText("snap-1")).toBeTruthy();
    expect(within(metadata).getByText(/生成于/)).toBeTruthy();
    expect(within(metadata).getByText(/^核验时间：/)).toBeTruthy();
    expect(within(metadata).getByText(new RegExp("方法版本 " + FUND_METHODOLOGY_VERSION))).toBeTruthy();
    expect(within(metadata).getByRole("link", { name: /snapshot=snap-1/ })).toBeTruthy();
  });

  it("深链查看非最新快照时提示历史记录并提供最新入口", () => {
    render(
      <FundDecisionClient
        code="110022"
        initialView={makeView({ id: "snap-old" })}
        latestSnapshotId="snap-new"
        positions={[]}
      />,
    );
    expect(screen.getByText("历史评估记录")).toBeTruthy();
    expect(screen.getByText(/创建于/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "查看最新评估 →" }).getAttribute("href")).toBe("/funds/110022");
  });

  it("切换历史表现区间时只更新当前摘要，完整对比仍可展开", () => {
    const baseWindow = dossier.performance!.windows[0];
    const view = makeView({
      dossier: {
        ...dossier,
        performance: {
          ...dossier.performance!,
          windows: [
            baseWindow,
            {
              key: "3y",
              label: "近 3 年",
              startDate: "2023-12-29",
              endDate: "2026-12-29",
              spanDays: 1096,
              totalReturnPct: 3.21,
              annualizedReturnPct: 4.56,
              annualizedVolatilityPct: 8.9,
              maxDrawdownPct: 5.6,
              drawdownPeakDate: "2026-10-01",
              drawdownTroughDate: "2026-11-01",
              recoveryDate: "2026-12-01",
              recoveryDays: 30,
              observations: 720,
            },
          ],
        },
      },
    });
    render(<FundDecisionClient code="110022" initialView={view} positions={[]} />);

    const oneYearButton = screen.getByRole("button", { name: "近 1 年" });
    const threeMonthButton = screen.getByRole("button", { name: "近 3 年" });
    expect(oneYearButton.getAttribute("aria-pressed")).toBe("true");
    expect(threeMonthButton.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(threeMonthButton);
    expect(threeMonthButton.getAttribute("aria-pressed")).toBe("true");
    expect(oneYearButton.getAttribute("aria-pressed")).toBe("false");
    const active = screen.getByRole("region", { name: "当前区间摘要：近 3 年" });
    expect(within(active).getByText("+3.21%")).toBeTruthy();
    expect(within(active).getByText("30 天")).toBeTruthy();
    expect(within(active).getByText("2026-12-01")).toBeTruthy();
    const table = screen.getByRole("table", { name: "全部区间表现数据" });
    expect(within(table).getByText("近 1 年")).toBeTruthy();
    expect(within(table).getByText("近 3 年")).toBeTruthy();
  });

  it("持仓与公告展示权重并只把 http(s) 公告渲染为外链", () => {
    const view = makeView({
      dossier: {
        ...dossier,
        disclosure: {
          holdings: { quarter: "2026Q3", holdings: [{ code: "600519", name: "示例股票", weight: 8.5 }] },
          industry: { asOf: "2026-09-30", items: [{ name: "制造业", weight: 42.25 }] },
          reports: [{ id: "r1", title: "2026年三季度报告", date: "2026-10-20" }],
          announcements: [
            {
              title: "可点击公告",
              date: "2026-10-21",
              reportId: "a1",
              category: "定期报告",
              listUrl: "https://example.com/a1",
              sourceName: "交易所",
            },
            {
              title: "非法链接公告",
              date: "2026-10-22",
              reportId: "a2",
              category: "其他",
              listUrl: "javascript:alert(1)",
              sourceName: "交易所",
            },
          ],
        },
      },
    });
    render(<FundDecisionClient code="110022" initialView={view} positions={[]} />);

    const nav = screen.getByRole("navigation", { name: "本页导航" });
    expect(within(nav).getByRole("link", { name: "持仓与公告" }).getAttribute("href")).toBe("#disclosure");
    expect(screen.getByRole("heading", { name: "重仓股（2026Q3）" })).toBeTruthy();
    expect(screen.getByText("8.50%")).toBeTruthy();
    expect(screen.getByText("42.25%")).toBeTruthy();
    const validLink = screen.getByRole("link", { name: "可点击公告" });
    expect(validLink.getAttribute("href")).toBe("https://example.com/a1");
    expect(validLink.getAttribute("rel")).toBe("noopener noreferrer");
    expect(screen.getByText("非法链接公告").closest("a")).toBeNull();
    expect(screen.queryByText("javascript:alert(1)")).toBeNull();
  });

  it("旧快照行业配置混期重复时隐藏占比并说明重新取数", () => {
    const view = makeView({
      dossier: {
        ...dossier,
        disclosure: {
          holdings: null,
          industry: { asOf: "2026-09-30", items: [{ name: "制造业", weight: 88.4 }, { name: "制造业", weight: 86.43 }] },
          reports: [],
          announcements: [],
        },
      },
    });
    render(<FundDecisionClient code="110022" initialView={view} positions={[]} />);

    expect(screen.getByText(/行业配置混入了多个报告期/)).toBeTruthy();
    expect(screen.queryByText("88.40%")).toBeNull();
    expect(screen.queryByText("86.43%")).toBeNull();
  });
});
