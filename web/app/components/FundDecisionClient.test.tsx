// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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
    fireEvent.click(screen.getByRole("button", { name: "生成评估" }));
    expect((screen.getByRole("button", { name: "取数中…" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "重新取数" }) as HTMLButtonElement).disabled).toBe(true);

    resolveFetch(okResponse({ ok: true, snapshotId: "snap-1", outcome: "created", view: makeView() }));
    await screen.findByRole("status");
    expect((screen.getByRole("button", { name: "评估（可复用近期快照）" }) as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByRole("button", { name: "重新取数" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("重新取数时仅被点击按钮显示取数中，另一个按钮仍禁用", async () => {
    let resolveFetch!: (r: Response) => void;
    const pending = new Promise<Response>((resolve) => { resolveFetch = resolve; });
    vi.stubGlobal("fetch", vi.fn(() => pending));

    render(<FundDecisionClient code="110022" initialView={makeView()} positions={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "重新取数" }));
    expect((screen.getByRole("button", { name: "取数中…" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "评估（可复用近期快照）" }) as HTMLButtonElement).disabled).toBe(true);

    resolveFetch(okResponse({ ok: true, snapshotId: "snap-1", outcome: "verified", view: makeView() }));
    await screen.findByRole("status");
  });

  it.each([
    ["reused", "本次复用了当前方法版本"],
    ["verified", "仅更新最近核验时间"],
    ["created", "首次生成时间与最近核验时间均已记录"],
  ] as const)("返回 %s 时给出对应提示并更新深链", async (outcome, expected) => {
    const fetchMock = vi.fn(() => Promise.resolve(okResponse({
      ok: true, snapshotId: "snap-1", outcome, view: makeView(),
    })));
    vi.stubGlobal("fetch", fetchMock);

    render(<FundDecisionClient code="110022" initialView={null} positions={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "生成评估" }));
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
    fireEvent.click(screen.getByRole("button", { name: "生成评估" }));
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
});
