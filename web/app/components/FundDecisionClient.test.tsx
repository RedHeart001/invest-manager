// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { FundEvaluationView } from "@/lib/fund-evaluation";
import {
  FUND_METHODOLOGY_VERSION,
  type FundDisclosure,
  type FundDossier,
  type FundIdentity,
  type FundPeer,
  type FundPerformance,
  type FundSuitability,
  type FundWindow,
} from "@/lib/fund-facts";
import FundDecisionClient from "./FundDecisionClient";

const nav = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => nav }));

function jsonResponse(body: unknown, status = 200): Response {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as Response;
}

const baseIdentity: FundIdentity = {
  fullName: "示例基金全称",
  name: "示例基金",
  type: "股票型",
  inceptionDate: "2010-08-20",
  sizeText: "101.09亿元",
  sizeAsOf: "2026-09-30",
  manager: "张三",
  company: "示例基金公司",
  custodian: "示例银行",
  benchmark: "示例指数",
  trackingTarget: null,
  annualFees: { managementPct: 1.2, custodianPct: 0.2, salesServicePct: null },
  supported: true,
  unsupportedReason: null,
};

const baseWindow: FundWindow = {
  key: "1y",
  label: "近 1 年",
  startDate: "2025-12-29",
  endDate: "2026-12-29",
  spanDays: 365,
  totalReturnPct: 12.34,
  annualizedReturnPct: 12.34,
  annualizedVolatilityPct: 12,
  maxDrawdownPct: 15,
  drawdownPeakDate: "2026-03-01",
  drawdownTroughDate: "2026-04-01",
  recoveryDate: null,
  recoveryDays: null,
  observations: 244,
};

function makeWindow(over: Partial<FundWindow> = {}): FundWindow {
  return { ...baseWindow, ...over };
}

function make3yWindow(over: Partial<FundWindow> = {}): FundWindow {
  return makeWindow({
    key: "3y",
    label: "近 3 年",
    startDate: "2023-12-29",
    endDate: "2026-12-29",
    spanDays: 1096,
    observations: 720,
    totalReturnPct: 3.21,
    annualizedReturnPct: 4.56,
    annualizedVolatilityPct: 8.9,
    maxDrawdownPct: 5.6,
    drawdownPeakDate: "2025-01-01",
    drawdownTroughDate: "2025-03-01",
    recoveryDate: "2026-12-01",
    recoveryDays: 30,
    ...over,
  });
}

function makePerformance(over: Partial<FundPerformance> = {}): FundPerformance {
  return {
    basis: "dividend_reinvested_nav_growth",
    startDate: "2010-08-20",
    endDate: "2026-12-29",
    observations: 3955,
    windows: [makeWindow()],
    dataGaps: [],
    peer: null,
    ...over,
  };
}

function makeDossier(over: Partial<FundDossier> = {}): FundDossier {
  return {
    code: "110022",
    asOf: "2026-12-29",
    status: "ok",
    degraded: false,
    note: "测试数据说明",
    source: "test",
    identity: baseIdentity,
    performance: makePerformance(),
    disclosure: null,
    gaps: [],
    sources: ["ak.fund_overview_em"],
    ...over,
  };
}

const fullDisclosure: FundDisclosure = {
  holdings: {
    quarter: "2026Q3",
    holdings: [
      { code: "600519", name: "示例A", weight: 8.5 },
      { code: "000001", name: "示例B", weight: 6.25 },
    ],
  },
  industry: { asOf: "2026-09-30", items: [{ name: "制造业", weight: 42.25 }, { name: "金融业", weight: 18.5 }] },
  reports: [{ title: "2026年三季度报告", date: "2026-10-25", id: "r1" }],
  announcements: [
    { title: "可点击公告", date: "2026-11-01", reportId: "a1", category: "人事", listUrl: "https://example.com/a1", sourceName: "交易所" },
    { title: "非法链接公告", date: "2026-11-02", reportId: "a2", category: "其它", listUrl: "javascript:alert(1)", sourceName: "未知来源" },
  ],
};

function makeView(over: { dossier?: Partial<FundDossier>; assessment?: Partial<FundEvaluationView["assessment"]>; suitability?: Partial<FundSuitability>; conditions?: Partial<FundEvaluationView["conditions"]>; id?: string; createdAt?: string; verifiedAt?: string; methodologyVersion?: string } = {}): FundEvaluationView {
  const methodologyVersion = over.methodologyVersion ?? FUND_METHODOLOGY_VERSION;
  return {
    id: over.id ?? "snap-1",
    code: "110022",
    methodologyVersion,
    inputHash: "hash-1",
    createdAt: over.createdAt ?? "2026-12-20T02:00:00.000Z",
    verifiedAt: over.verifiedAt ?? "2026-12-29T02:00:00.000Z",
    assessment: {
      methodologyVersion,
      status: "ok",
      dataAsOf: "2026-12-29",
      blockers: [],
      caveats: ["示例局限"],
      ...over.assessment,
    },
    suitability: {
      status: "can_discuss_conditions",
      missing: [],
      reasons: [{ code: "drawdown", severity: "info", message: "历史最大回撤不是未来保证。" }],
      ...over.suitability,
    },
    dossier: makeDossier(over.dossier),
    conditions: {
      investmentHorizon: "long_term",
      riskTolerance: "balanced",
      maxDrawdownPct: 25,
      productRestrictions: ["不买主题基金"],
      profileDegraded: false,
      positionsRecorded: 1,
      ...over.conditions,
    },
  };
}

function okResponse(view: FundEvaluationView, over: Record<string, unknown> = {}): Response {
  return jsonResponse({ ok: true, view, snapshotId: view.id, outcome: "created", ...over });
}

function sectionByHeading(name: string): HTMLElement {
  const heading = screen.getByRole("heading", { name });
  const section = heading.closest("section");
  if (!section) throw new Error("section not found: " + name);
  return section;
}

function renderClient(props: {
  code?: string;
  initialView?: FundEvaluationView | null;
  latestSnapshotId?: string | null;
  latestSnapshotState?: "ok" | "missing" | "error";
  positions?: [];
  snapshotError?: string | null;
  positionsError?: string | null;
  initialWatched?: boolean | null;
} = {}) {
  return render(
    <FundDecisionClient
      code={props.code ?? "110022"}
      initialView={props.initialView ?? null}
      latestSnapshotId={props.latestSnapshotId ?? null}
      latestSnapshotState={props.latestSnapshotState}
      positions={props.positions ?? []}
      snapshotError={props.snapshotError ?? null}
      positionsError={props.positionsError ?? null}
      initialWatched={props.initialWatched ?? false}
    />,
  );
}

beforeEach(() => {
  nav.replace.mockClear();
  nav.refresh.mockClear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("基金评估交互", () => {
  it("取数期间两个按钮共享禁用状态，并在完成后恢复", async () => {
    let resolveEval!: (value: Response) => void;
    const fetchMock = vi.fn(() => new Promise<Response>((resolve) => { resolveEval = resolve; }));
    vi.stubGlobal("fetch", fetchMock);
    renderClient();

    const primary = screen.getByRole("button", { name: "开始评估" });
    const refreshBtn = screen.getByRole("button", { name: "重新取数" });
    expect(primary.className).toContain("ui-btn-primary");
    expect(refreshBtn.className).toContain("ui-btn-secondary");
    expect(refreshBtn.className).not.toContain("ui-btn-primary");
    expect(primary.hasAttribute("disabled")).toBe(false);
    expect(refreshBtn.hasAttribute("disabled")).toBe(false);

    fireEvent.click(primary);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const busyPrimary = screen.getByRole("button", { name: "评估中…" });
    expect(busyPrimary.hasAttribute("disabled")).toBe(true);
    expect(refreshBtn.hasAttribute("disabled")).toBe(true);

    const next = makeView();
    resolveEval(okResponse(next));
    await screen.findByText(/已获取公开数据并保存为一份新的评估记录/);
    expect(screen.getByRole("button", { name: "检查更新" }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: "重新取数" }).hasAttribute("disabled")).toBe(false);
  });

  it("重新取数时仅被点击按钮显示取数中，另一个按钮仍禁用", async () => {
    let resolveEval!: (value: Response) => void;
    const fetchMock = vi.fn(() => new Promise<Response>((resolve) => { resolveEval = resolve; }));
    vi.stubGlobal("fetch", fetchMock);
    renderClient({ initialView: makeView() });

    fireEvent.click(screen.getByRole("button", { name: "重新取数" }));
    expect(screen.getByRole("button", { name: "取数中…" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "检查更新" }).hasAttribute("disabled")).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/funds/evaluate");
    expect(JSON.parse(String(init.body))).toEqual({ code: "110022", refresh: true });

    const next = makeView({ id: "snap-2" });
    resolveEval(okResponse(next));
    await screen.findByText(/已获取公开数据并保存为一份新的评估记录/);
    expect(screen.getByRole("button", { name: "检查更新" }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: "重新取数" }).hasAttribute("disabled")).toBe(false);
  });

  it.each([
    ["reused", /近期已有可用评估，本次直接复用/],
    ["verified", /公开事实与上次一致，本次只更新核验时间/],
    ["created", /已获取公开数据并保存为一份新的评估记录/],
  ] as const)("显示 %s 的取数结果提示", async (outcome, expected) => {
    const fetchMock = vi.fn(() => Promise.resolve(okResponse(makeView(), { outcome })));
    vi.stubGlobal("fetch", fetchMock);
    renderClient();
    fireEvent.click(screen.getByRole("button", { name: "开始评估" }));
    await screen.findByText(expected);
    expect(nav.replace).toHaveBeenCalledWith("/funds/110022?snapshot=snap-1");
    expect(await screen.findByText(/生成于/)).toBeTruthy();
    expect(within(sectionByHeading("数据与来源")).getByText(/^最近核验 \d/)).toBeTruthy();
    expect(screen.getByText(new RegExp("方法版本 " + FUND_METHODOLOGY_VERSION))).toBeTruthy();
  });

  it("接口失败时展示错误，不降低按钮权重也不写入地址", async () => {
    const fetchMock = vi.fn(() => Promise.resolve(jsonResponse({ ok: false, error: "上游数据源不可用" }, 502)));
    vi.stubGlobal("fetch", fetchMock);
    renderClient();
    fireEvent.click(screen.getByRole("button", { name: "开始评估" }));
    expect((await screen.findByRole("alert")).textContent).toContain("上游数据源不可用");
    expect(nav.replace).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "开始评估" }).hasAttribute("disabled")).toBe(false);
  });

  it("旧方法快照只提示参考历史记录，不静默复用", () => {
    renderClient({ initialView: makeView({ methodologyVersion: "fund-facts-v0" }) });
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("旧评估口径");
    expect(alert.textContent).toContain("仅可参考历史记录");
    expect(screen.queryByRole("status")).toBe(null);
  });

  it("个人档案读取失败时不展示默认条件，不把读取失败当默认已确认，并隐藏限制明细", () => {
    const view = makeView({
      assessment: { status: "partial", caveats: [] },
      conditions: {
        profileDegraded: true,
        investmentHorizon: null,
        riskTolerance: null,
        maxDrawdownPct: null,
        positionsRecorded: 0,
        productRestrictions: ["不买主题基金"],
      },
      suitability: {
        status: "needs_information",
        missing: ["profile", "holdings"],
        reasons: [{ code: "profile", severity: "blocker", message: "个人档案读取失败，不能完成适配。" }],
      },
    });
    renderClient({ initialView: view });

    const text = screen.getByText(/还需处理：/).textContent ?? "";
    expect(text).toContain("还需处理：个人档案（本次读取失败）、已确认的基金持仓。");
    expect(text).toContain("个人档案本次读取失败，暂不能确认你的条件，请刷新页面重试；读取失败时的默认值不作为已确认信息。");
    expect(text).toContain("尚未录入手动持仓（空表不等于确认零持仓），可在下方登记。");
    expect(text).not.toContain("可到");
    expect(screen.getAllByText("读取失败，暂不能确认").length).toBe(3);
    expect(screen.queryByText("长期")).toBe(null);
    expect(screen.queryByText("平衡／中等风险")).toBe(null);
    expect(screen.queryByText("25%")).toBe(null);
    expect(screen.queryByText(/不买主题基金/)).toBe(null);
    expect(screen.queryByText(/个人档案未完整填写/)).toBe(null);
    expect(screen.queryByRole("link", { name: "补充个人档案 →" })).toBe(null);
    expect(screen.queryByRole("link", { name: "打开个人档案 →" })).toBe(null);
    expect(screen.getByRole("link", { name: "记录持仓 →" }).getAttribute("href")).toBe("#positions");
  });

  it("深链或持仓读取失败时同时展示两条提示，不补造结论", () => {
    renderClient({
      initialView: null,
      latestSnapshotId: "snap-new",
      snapshotError: "评估记录未找到",
      positionsError: "持仓读取失败",
    });
    const alerts = screen.getAllByRole("alert").map((el) => el.textContent ?? "");
    expect(alerts.some((t) => t.includes("评估记录未找到"))).toBe(true);
    expect(alerts.some((t) => t.includes("持仓读取失败"))).toBe(true);
    expect(screen.getByText(/本次未加载到可用的评估证据/)).toBeTruthy();
    expect(screen.queryByText(/尚无评估快照/)).toBe(null);
    expect(screen.getByRole("heading", { name: "我的持仓" })).toBeTruthy();
  });

  it("没有评估记录时展示三步说明，仍保留页底我的持仓", () => {
    renderClient();
    expect(screen.getByRole("heading", { name: /还没有这只基金的评估记录/ })).toBeTruthy();
    const items = screen.getAllByRole("listitem").map((li) => li.textContent ?? "");
    expect(items.some((t) => t.includes("读取公开事实"))).toBe(true);
    expect(items.some((t) => t.includes("检查数据缺口"))).toBe(true);
    expect(items.some((t) => t.includes("对照你的条件"))).toBe(true);
    expect(screen.getByText(/评估只用于研究：不评分、不推荐具体买卖，也不会自动交易。/)).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "本页导航" })).toBe(null);
    expect(screen.getByRole("heading", { name: "我的持仓" })).toBeTruthy();
  });

  it("历史快照提示不是最新并给出最新入口", () => {
    renderClient({ initialView: makeView({ id: "snap-old" }), latestSnapshotId: "snap-new", latestSnapshotState: "ok" });
    expect(screen.getByText("历史评估记录")).toBeTruthy();
    expect(screen.getByText(/创建于/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "查看最新评估 →" }).getAttribute("href")).toBe("/funds/110022");
    expect(screen.queryByText(/无法确认是否最新/)).toBe(null);
  });

  it("读取最新快照失败时显式提示无法确认是否最新，不冒充最新也不误报历史记录", () => {
    renderClient({
      initialView: makeView({ id: "snap-old" }),
      latestSnapshotId: null,
      latestSnapshotState: "error",
    });
    expect(screen.queryByText("历史评估记录")).toBe(null);
    expect(screen.queryByText(/不是这只基金的最新结果/)).toBe(null);
    const alerts = screen.getAllByRole("alert").map((el) => el.textContent ?? "");
    expect(alerts.some((t) => t.includes("无法确认是否最新"))).toBe(true);
    expect(screen.getByText(/最新评估记录读取失败，无法确认这份评估/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "查看最新评估 →" }).getAttribute("href")).toBe("/funds/110022");
  });

  it("最新读取失败时仍保留旧评估口径警示", () => {
    renderClient({
      initialView: makeView({ id: "snap-old", methodologyVersion: "fund-facts-v0" }),
      latestSnapshotId: null,
      latestSnapshotState: "error",
    });
    const alerts = screen.getAllByRole("alert").map((el) => el.textContent ?? "");
    expect(alerts.some((t) => t.includes("旧评估口径"))).toBe(true);
    expect(alerts.some((t) => t.includes("无法确认是否最新"))).toBe(true);
  });

  it("最新记录标记 missing 时不显示历史横幅也不报无法确认", () => {
    renderClient({ initialView: makeView({ id: "snap-old" }), latestSnapshotId: null, latestSnapshotState: "missing" });
    expect(screen.queryByText("历史评估记录")).toBe(null);
    expect(screen.queryByText(/无法确认是否最新/)).toBe(null);
    expect(screen.queryByRole("alert")).toBe(null);
  });

  it("快照即最新时既不显示历史横幅也不显示无法确认", () => {
    renderClient({ initialView: makeView({ id: "snap-1" }), latestSnapshotId: "snap-1", latestSnapshotState: "ok" });
    expect(screen.queryByText("历史评估记录")).toBe(null);
    expect(screen.queryByText(/无法确认是否最新/)).toBe(null);
  });

  it("重新取数得到新快照后立即撤下历史横幅，不误报当前结果为历史", async () => {
    const fetchMock = vi.fn(() => Promise.resolve(okResponse(makeView({ id: "snap-3" }), { outcome: "created" })));
    vi.stubGlobal("fetch", fetchMock);
    renderClient({
      initialView: makeView({ id: "snap-old" }),
      latestSnapshotId: "snap-new",
      latestSnapshotState: "ok",
    });
    expect(screen.getByText("历史评估记录")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "重新取数" }));
    await screen.findByText(/已获取公开数据并保存为一份新的评估记录/);
    expect(screen.queryByText("历史评估记录")).toBe(null);
    expect(nav.replace).toHaveBeenCalledWith("/funds/110022?snapshot=snap-3");
  });

  it("首屏先给两栏结论与后续依据入口，长元数据收进折叠区", () => {
    const view = makeView({
      id: "snap-1",
      dossier: { disclosure: fullDisclosure },
      suitability: {
        status: "needs_information",
        missing: ["investmentHorizon", "holdings"],
        reasons: [{ code: "horizon", severity: "warning", message: "投资期限未填写，不能判断是否匹配。" }],
      },
      conditions: { investmentHorizon: null, productRestrictions: [], positionsRecorded: 0 },
    });
    renderClient({ initialView: view, latestSnapshotId: "snap-1" });

    const header = screen.getByRole("banner");
    expect(within(header).getByRole("navigation", { name: "面包屑" })).toBeTruthy();
    expect(within(header).getByRole("heading", { level: 1 }).textContent).toContain("示例基金");
    expect(within(header).getByText("股票型")).toBeTruthy();
    expect(within(header).getByText("示例基金公司")).toBeTruthy();
    expect(within(header).getByRole("link", { name: "净值与完整披露 →" }).getAttribute("href")).toBe("/product/fund/110022");
    expect(within(header).getByRole("link", { name: "带着这只基金问助手 →" }).getAttribute("href")).toBe("/chat");
    expect(within(header).getByRole("button", { name: "检查更新" }).className).toContain("ui-btn-primary");
    expect(within(header).getByRole("button", { name: "重新取数" }).className).toContain("ui-btn-secondary");
    expect(screen.queryByText("先看这两件事")).toBe(null);

    const overview = sectionByHeading("结论");
    expect(within(overview).getByRole("heading", { name: "资料是否够用" })).toBeTruthy();
    expect(within(overview).getByText("资料可用")).toBeTruthy();
    expect(within(overview).getByRole("link", { name: "查看 1 项限制与说明 →" }).getAttribute("href")).toBe("#data-quality");
    expect(within(overview).getByRole("heading", { name: "与我的条件是否匹配" })).toBeTruthy();
    expect(within(overview).getByText("还需补充信息")).toBeTruthy();
    expect(within(overview).getByRole("link", { name: "查看详细依据 →" }).getAttribute("href")).toBe("#fit");
    expect(within(overview).getByText(/以上仅供研究参考，不构成投资建议/)).toBeTruthy();
    expect(within(overview).queryByRole("link", { name: "补充个人档案 →" })).toBe(null);

    const fit = sectionByHeading("与我的条件");
    expect(within(fit).getByRole("link", { name: "修改个人档案" }).getAttribute("href")).toBe("/settings/profile");
    expect(within(fit).getByText(/还需处理：投资期限、已确认的基金持仓。/)).toBeTruthy();
    expect(within(fit).getByText(/可到/).textContent).toContain("补全期限、风险承受与可接受回撤");
    expect(within(fit).getByRole("link", { name: "补充个人档案 →" }).getAttribute("href")).toBe("/settings/profile");
    expect(within(fit).getByRole("link", { name: "记录持仓 →" }).getAttribute("href")).toBe("#positions");
    expect(within(fit).getByRole("heading", { name: "这个产品有什么限制" })).toBeTruthy();

    const dq = sectionByHeading("数据与来源");
    const evidence = within(dq).getByText(/来源与证据/).closest("details") as HTMLElement;
    expect(evidence.hasAttribute("open")).toBe(false);
    expect(within(evidence).getByText("snap-1")).toBeTruthy();
    expect(within(evidence).getByRole("link", { name: "/funds/110022?snapshot=snap-1" }).getAttribute("href")).toBe("/funds/110022?snapshot=snap-1");
  });

  it("结论卡默认展示近 1 年四个关键数字与折叠口径，区间切换只更新摘要不重新取数", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const view = makeView({
      dossier: {
        performance: makePerformance({
          windows: [
            makeWindow({ totalReturnPct: 10.5, annualizedReturnPct: 9.8, annualizedVolatilityPct: 12, maxDrawdownPct: 15 }),
            make3yWindow(),
          ],
        }),
      },
    });
    renderClient({ initialView: view, initialWatched: false });

    const overview = sectionByHeading("结论");
    expect(within(overview).getByText("当前区间关键数字")).toBeTruthy();
    const oneYearSummaryBtn = within(overview).getByRole("button", { name: "近 1 年" });
    const threeYearSummaryBtn = within(overview).getByRole("button", { name: "近 3 年" });
    expect(oneYearSummaryBtn.getAttribute("aria-pressed")).toBe("true");
    expect(threeYearSummaryBtn.getAttribute("aria-pressed")).toBe("false");
    expect(within(overview).getByText("区间收益")).toBeTruthy();
    expect(within(overview).getByText("年化收益")).toBeTruthy();
    expect(within(overview).getByText("最大回撤")).toBeTruthy();
    expect(within(overview).getByText("年化波动")).toBeTruthy();
    expect(within(overview).getByText("+10.50%")).toBeTruthy();
    expect(within(overview).getByText("+9.80%")).toBeTruthy();
    expect(within(overview).getByText("15.00%")).toBeTruthy();
    expect(within(overview).getByText("12.00%")).toBeTruthy();
    expect(within(overview).getByText(/数据截至 2026-12-29 · 区间 2025-12-29 至 2026-12-29 · 244 个有效观测/)).toBeTruthy();
    expect(within(overview).getByText(/历史回撤与波动只说明过去，不代表未来最大亏损/)).toBeTruthy();
    const methodInOverview = within(overview).getByText("怎么看这些数字").closest("details") as HTMLElement;
    expect(methodInOverview.hasAttribute("open")).toBe(false);
    expect(within(methodInOverview).getByText(/收益口径：按分红再投资后的净值增长计算/)).toBeTruthy();
    expect(within(methodInOverview).getByText(/最大回撤：/)).toBeTruthy();
    expect(within(methodInOverview).getByText(/回撤修复：/)).toBeTruthy();

    fireEvent.click(threeYearSummaryBtn);
    expect(threeYearSummaryBtn.getAttribute("aria-pressed")).toBe("true");
    expect(oneYearSummaryBtn.getAttribute("aria-pressed")).toBe("false");
    expect(within(overview).getByText("+3.21%")).toBeTruthy();
    expect(within(overview).getByText("+4.56%")).toBeTruthy();
    expect(within(overview).getByText("5.60%")).toBeTruthy();
    expect(within(overview).getByText("8.90%")).toBeTruthy();
    expect(within(overview).getByText(/数据截至 2026-12-29 · 区间 2023-12-29 至 2026-12-29 · 720 个有效观测/)).toBeTruthy();
    expect(within(overview).queryByText("+10.50%")).toBe(null);

    const performance = sectionByHeading("历史表现");
    const perfGroup = within(performance).getByRole("group", { name: "选择查看区间" });
    expect(within(perfGroup).getByRole("button", { name: "近 3 年" }).getAttribute("aria-pressed")).toBe("true");
    const region3y = within(performance).getByRole("region", { name: "当前区间摘要：近 3 年" });
    expect(within(region3y).getByRole("heading", { name: "近 3 年关键指标" })).toBeTruthy();
    expect(within(region3y).getByText("+3.21%")).toBeTruthy();
    expect(within(region3y).getByText("+4.56%")).toBeTruthy();
    expect(within(region3y).getByText("5.60%")).toBeTruthy();
    expect(within(region3y).getByText("8.90%")).toBeTruthy();
    expect(within(region3y).getByText(/修复 30 天/)).toBeTruthy();
    expect(within(region3y).getByText(/2026-12-01/)).toBeTruthy();
    expect(within(performance).getByText("切换区间只重算摘要，不会重新取数。")).toBeTruthy();

    const table = within(performance).getByRole("table", { name: "全部区间表现数据" });
    expect(within(table).getAllByRole("row").length).toBe(3);
    expect(within(table).getByText("2025-12-29 至 2026-12-29")).toBeTruthy();
    expect(within(table).getByText("+10.50%")).toBeTruthy();

    fireEvent.click(within(perfGroup).getByRole("button", { name: "近 1 年" }));
    const region1y = within(performance).getByRole("region", { name: "当前区间摘要：近 1 年" });
    expect(within(region1y).getByText(/修复 暂不可用/)).toBeTruthy();
    expect(within(overview).getByText("+10.50%")).toBeTruthy();
    expect(within(overview).getByText("15.00%")).toBeTruthy();
    expect(within(overview).getByRole("button", { name: "近 1 年" }).getAttribute("aria-pressed")).toBe("true");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("关键数字缺失时明示暂不可用，不回退成 0 或其他数字", () => {
    const brokenWindow = makeWindow({
      totalReturnPct: null,
      annualizedReturnPct: null,
      annualizedVolatilityPct: null,
      maxDrawdownPct: null,
      drawdownPeakDate: null,
      drawdownTroughDate: null,
      recoveryDate: null,
      recoveryDays: null,
    });
    const view = makeView({ dossier: { performance: makePerformance({ windows: [brokenWindow], peer: null }) } });
    renderClient({ initialView: view });

    const overview = sectionByHeading("结论");
    expect(within(overview).getAllByText("暂不可用").length).toBe(4);
    expect(within(overview).queryByText(/NaN|Infinity|undefined|null/)).toBe(null);
    const performance = sectionByHeading("历史表现");
    const region = within(performance).getByRole("region", { name: "当前区间摘要：近 1 年" });
    expect(within(region).getAllByText("暂不可用").length).toBe(4);
    expect(within(region).getByText(/修复 暂不可用/)).toBeTruthy();
    const table = within(performance).getByRole("table", { name: "全部区间表现数据" });
    expect(within(table).getAllByText("暂不可用").length).toBe(5);
    expect(within(performance).getByText(/暂不可用：同类样本不足或暂不可得，未计算收益百分位/)).toBeTruthy();
  });

  it("上游未提供收益数据或基金档案时明确暂不可用而非补造", () => {
    const view = makeView({ dossier: { performance: null, identity: null } });
    renderClient({ initialView: view });
    const overview = sectionByHeading("结论");
    expect(within(overview).getByText("暂不可用：上游未提供收益与回撤数据。")).toBeTruthy();
    expect(within(overview).queryByRole("group", { name: "选择摘要区间" })).toBe(null);
    const performance = sectionByHeading("历史表现");
    expect(within(performance).getByText("暂不可用：上游未提供收益与回撤数据。")).toBeTruthy();
    expect(within(performance).queryByRole("region")).toBe(null);
    expect(within(performance).queryByText("怎么看这些数字")).toBe(null);
    const facts = sectionByHeading("资料与费用");
    expect(within(facts).getByText("暂不可用：上游未提供基金档案。")).toBeTruthy();
  });

  it("尚未提供区间数据时关键数字与历史表现都明确暂不可用", () => {
    const view = makeView({ dossier: { performance: makePerformance({ windows: [] }) } });
    renderClient({ initialView: view });
    const overview = sectionByHeading("结论");
    expect(within(overview).getByText("暂不可用：尚未提供可用于对比的区间数据。")).toBeTruthy();
    expect(within(overview).queryByRole("group", { name: "选择摘要区间" })).toBe(null);
    const performance = sectionByHeading("历史表现");
    expect(within(performance).getByText("暂不可用：尚未提供可用于对比的区间数据。")).toBeTruthy();
    expect(within(performance).queryByRole("region")).toBe(null);
    expect(within(performance).getByText(/暂不可用：同类样本不足或暂不可得/)).toBeTruthy();
    expect(within(performance).getByText("怎么看这些数字")).toBeTruthy();
  });

  it("资料缺失标未披露，只在支持范围外提示且不编造费率", () => {
    const identity: FundIdentity = {
      ...baseIdentity,
      fullName: null,
      name: null,
      type: "QDII",
      inceptionDate: null,
      sizeText: null,
      sizeAsOf: null,
      manager: null,
      custodian: null,
      benchmark: null,
      trackingTarget: null,
      annualFees: { managementPct: null, custodianPct: null, salesServicePct: null },
      supported: false,
      unsupportedReason: "QDII 类型不支持",
    };
    const view = makeView({ dossier: { identity } });
    renderClient({ initialView: view });

    const facts = sectionByHeading("资料与费用");
    expect(within(facts).getByText(/该基金不在首期评估支持范围：QDII 类型不支持。可展示事实，但不会给出个人适配建议。/)).toBeTruthy();
    expect(within(facts).getByText("规模（数据日期 未披露）")).toBeTruthy();
    expect(within(facts).getAllByText("未披露").length).toBe(10);
    expect(within(facts).getByText("管理费率（年化）")).toBeTruthy();
    expect(within(facts).queryByText("—")).toBe(null);
    expect(within(facts).queryByText(/NaN/)).toBe(null);
  });

  it("资料与费用以三列网格展示规模日期与费率，解释折叠默认关闭", () => {
    renderClient({ initialView: makeView() });
    const facts = sectionByHeading("资料与费用");
    const grid = within(facts).getByText("全称").closest("dl") as HTMLElement;
    expect(grid.className).toContain("grid-cols-1");
    expect(grid.className).toContain("sm:grid-cols-2");
    expect(grid.className).toContain("lg:grid-cols-3");
    expect(within(facts).getByText("示例基金全称")).toBeTruthy();
    expect(within(facts).getByText("张三")).toBeTruthy();
    expect(within(facts).getByText("示例银行")).toBeTruthy();
    expect(within(facts).getByText("2010-08-20")).toBeTruthy();
    expect(within(facts).getByText("规模（数据日期 2026-09-30）")).toBeTruthy();
    expect(within(facts).getByText("101.09亿元")).toBeTruthy();
    expect(within(facts).getByText("示例指数")).toBeTruthy();
    expect(within(facts).getByText("管理费率（年化）")).toBeTruthy();
    expect(within(facts).getByText("1.20%")).toBeTruthy();
    expect(within(facts).getByText("0.20%")).toBeTruthy();
    const tracking = within(facts).getByText("跟踪标的").parentElement;
    expect(tracking?.querySelector("dd")?.textContent).toBe("未披露");
    const sales = within(facts).getByText("销售服务费率（年化）").parentElement;
    expect(sales?.querySelector("dd")?.textContent).toBe("未披露");
    expect(within(facts).getAllByText("未披露").length).toBe(2);
    const explain = within(facts).getByText("这些资料和费率怎么看").closest("details") as HTMLElement;
    expect(explain.hasAttribute("open")).toBe(false);
    expect(within(explain).getByText(/该日期可能早于最新净值日期/)).toBeTruthy();
    expect(within(explain).getByText(/不含申购、赎回、持有期费用、税费与账户实际成交费用/)).toBeTruthy();
    expect(within(explain).getByText(/显示“未披露”的字段没有可靠公开数值，不做补猜/)).toBeTruthy();
    expect(within(facts).getByText(/数据说明：测试数据说明/)).toBeTruthy();
  });

  it("适配限制逐条给出硬约束/提醒/说明，缺信息时给出补档案或记持仓入口", () => {
    const view = makeView({
      suitability: {
        status: "not_suitable",
        missing: [],
        reasons: [
          { code: "restriction", severity: "blocker", message: "你写明不买主题基金，需逐条核对。" },
          { code: "drawdown", severity: "warning", message: "历史最大回撤接近可接受上限。" },
          { code: "data", severity: "info", message: "历史回撤不是未来保证。" },
        ],
      },
    });
    renderClient({ initialView: view });
    const fit = sectionByHeading("与我的条件");
    expect(within(fit).getByText("长期")).toBeTruthy();
    expect(within(fit).getByText("平衡／中等风险")).toBeTruthy();
    expect(within(fit).getByText("25%")).toBeTruthy();
    const recorded = within(fit).getByText("已录持仓数").parentElement;
    expect(recorded?.querySelector("dd")?.textContent).toBe("1");
    expect(within(fit).getByRole("heading", { name: "这个产品有什么限制" })).toBeTruthy();
    expect(within(fit).getByText("你写明的产品限制（需逐条人工核对）")).toBeTruthy();
    expect(within(fit).getByText("不买主题基金")).toBeTruthy();
    expect(within(fit).getByText("硬约束")).toBeTruthy();
    expect(within(fit).getByText("提醒")).toBeTruthy();
    expect(within(fit).getByText("说明")).toBeTruthy();
    expect(within(fit).getByText("你写明不买主题基金，需逐条核对。")).toBeTruthy();
    expect(within(fit).getByText("历史最大回撤接近可接受上限。")).toBeTruthy();
    expect(within(fit).getByText("历史回撤不是未来保证。")).toBeTruthy();
    expect(within(fit).queryByText(/读取失败/)).toBe(null);
    expect(within(fit).queryByText(/还需处理：/)).toBe(null);
  });

  it("没有额外适配原因时明确说明未发现硬约束或提醒", () => {
    const view = makeView({ suitability: { status: "can_discuss_conditions", missing: [], reasons: [] } });
    renderClient({ initialView: view });
    const fit = sectionByHeading("与我的条件");
    expect(within(fit).getByText("按已记录的条件，暂未发现额外硬约束或提醒。")).toBeTruthy();
  });

  it("页内导航只保留六项，页底保留我的持仓且不混入导航", () => {
    const view = makeView({ dossier: { disclosure: fullDisclosure } });
    renderClient({ initialView: view });
    const navEl = screen.getByRole("navigation", { name: "本页导航" });
    const links = within(navEl).getAllByRole("link");
    const pairs = links.map((l) => [l.textContent, l.getAttribute("href")]);
    expect(pairs).toEqual([
      ["结论", "#overview"],
      ["与我的条件", "#fit"],
      ["历史表现", "#performance"],
      ["持仓与公告", "#disclosure"],
      ["资料与费用", "#facts"],
      ["数据与来源", "#data-quality"],
    ]);
    for (const [, href] of pairs) {
      expect(String(href).startsWith("#")).toBe(true);
      expect(document.getElementById(String(href).slice(1))).toBeTruthy();
    }
    expect(within(navEl).queryByRole("link", { name: "我的持仓" })).toBe(null);
    expect(document.getElementById("sources")).toBe(null);
    const positions = document.getElementById("positions") as HTMLElement;
    expect(within(positions).getByRole("heading", { name: "我的持仓" })).toBeTruthy();
    expect(within(positions).getByText("手动记录 · 不自动同步")).toBeTruthy();
    expect(within(positions).getByRole("heading", { name: "手动持仓" })).toBeTruthy();
  });

  it("没有披露数据时不出现死锚点", () => {
    renderClient({ initialView: makeView({ dossier: { disclosure: null } }) });
    const navEl = screen.getByRole("navigation", { name: "本页导航" });
    expect(within(navEl).getAllByRole("link").length).toBe(5);
    expect(within(navEl).queryByRole("link", { name: "持仓与公告" })).toBe(null);
    expect(document.getElementById("disclosure")).toBe(null);
  });

  it("披露页签默认选中首个有数据项，支持点击与方向键切换", () => {
    const disclosure: FundDisclosure = {
      holdings: null,
      industry: { asOf: "2026-09-30", items: [{ name: "制造业", weight: 42.25 }, { name: "金融业", weight: 18.5 }] },
      reports: [{ title: "2026年三季度报告", date: "2026-10-25", id: "r1" }],
      announcements: [{ title: "可点击公告", date: "2026-11-01", reportId: "a1", category: "人事", listUrl: "https://example.com/a1", sourceName: "交易所" }],
    };
    const view = makeView({ dossier: { disclosure } });
    renderClient({ initialView: view });
    const section = sectionByHeading("持仓与公告");
    expect(within(section).getByRole("link", { name: "查看完整历史披露 →" }).getAttribute("href")).toBe("/product/fund/110022");
    const tablist = within(section).getByRole("tablist", { name: "持仓与公告页签" });
    expect(tablist.className).toContain("min-w-max");
    expect(tablist.parentElement?.className).toContain("overflow-x-auto");
    const tabs = within(tablist).getAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual(["重仓股", "行业配置", "定期报告", "公告"]);
    const industryTab = within(tablist).getByRole("tab", { name: "行业配置" });
    expect(industryTab.getAttribute("aria-selected")).toBe("true");
    expect(industryTab.getAttribute("aria-controls")).toBe("disclosure-panel-industry");
    expect(industryTab.getAttribute("tabindex")).toBe("0");
    expect(within(tablist).getByRole("tab", { name: "重仓股" }).getAttribute("aria-selected")).toBe("false");
    expect(within(tablist).getByRole("tab", { name: "重仓股" }).getAttribute("tabindex")).toBe("-1");
    let panel = within(section).getByRole("tabpanel");
    expect(panel.getAttribute("aria-labelledby")).toBe("disclosure-tab-industry");
    expect(panel.id).toBe("disclosure-panel-industry");
    expect(within(panel).getByRole("heading", { name: "行业配置（2026-09-30）" })).toBeTruthy();
    expect(within(panel).getByText("42.25%")).toBeTruthy();
    expect(within(panel).queryByText("8.50%")).toBe(null);

    fireEvent.click(within(tablist).getByRole("tab", { name: "重仓股" }));
    panel = within(section).getByRole("tabpanel");
    expect(panel.id).toBe("disclosure-panel-holdings");
    expect(within(panel).getByRole("heading", { name: "重仓股" })).toBeTruthy();
    expect(within(panel).getByText("未披露重仓股数据。")).toBeTruthy();
    const holdingsTab = within(tablist).getByRole("tab", { name: "重仓股" });
    expect(holdingsTab.getAttribute("aria-selected")).toBe("true");
    holdingsTab.focus();
    fireEvent.keyDown(holdingsTab, { key: "ArrowRight" });
    const industryAfter = within(tablist).getByRole("tab", { name: "行业配置" });
    expect(industryAfter.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(industryAfter);
    fireEvent.keyDown(industryAfter, { key: "End" });
    const annTab = within(tablist).getByRole("tab", { name: "公告" });
    expect(annTab.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(annTab);
    fireEvent.keyDown(annTab, { key: "ArrowRight" });
    const wrappedTab = within(tablist).getByRole("tab", { name: "重仓股" });
    expect(wrappedTab.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(wrappedTab);
    fireEvent.keyDown(wrappedTab, { key: "ArrowLeft" });
    const backTab = within(tablist).getByRole("tab", { name: "公告" });
    expect(backTab.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(backTab);
    fireEvent.keyDown(backTab, { key: "Home" });
    const homeTab = within(tablist).getByRole("tab", { name: "重仓股" });
    expect(homeTab.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(homeTab);
  });

  it("多页签可切换查看重仓、行业、报告与公告，公告仅 http(s) 渲染外链", () => {
    const view = makeView({ dossier: { disclosure: fullDisclosure } });
    renderClient({ initialView: view });
    const section = sectionByHeading("持仓与公告");
    const tablist = within(section).getByRole("tablist");
    expect(within(tablist).getByRole("tab", { name: "重仓股" }).getAttribute("aria-selected")).toBe("true");
    let panel = within(section).getByRole("tabpanel");
    expect(within(panel).getByRole("heading", { name: "重仓股（2026Q3）" })).toBeTruthy();
    expect(within(panel).getByText("8.50%")).toBeTruthy();
    expect(within(panel).getByText("6.25%")).toBeTruthy();
    expect(within(panel).queryByText("42.25%")).toBe(null);

    fireEvent.click(within(tablist).getByRole("tab", { name: "行业配置" }));
    panel = within(section).getByRole("tabpanel");
    expect(within(panel).getByRole("heading", { name: "行业配置（2026-09-30）" })).toBeTruthy();
    expect(within(panel).getByText("42.25%")).toBeTruthy();

    fireEvent.click(within(tablist).getByRole("tab", { name: "定期报告" }));
    panel = within(section).getByRole("tabpanel");
    expect(within(panel).getByRole("heading", { name: "近期定期报告" })).toBeTruthy();
    expect(within(panel).getByText("2026年三季度报告")).toBeTruthy();

    fireEvent.click(within(tablist).getByRole("tab", { name: "公告" }));
    panel = within(section).getByRole("tabpanel");
    expect(within(panel).getByRole("heading", { name: "公告与人事信息" })).toBeTruthy();
    const goodLink = within(panel).getByRole("link", { name: "可点击公告" });
    expect(goodLink.getAttribute("href")).toBe("https://example.com/a1");
    expect(goodLink.getAttribute("target")).toBe("_blank");
    expect(goodLink.getAttribute("rel")).toBe("noopener noreferrer");
    const bad = within(panel).getByText("非法链接公告");
    expect(bad.closest("a")).toBe(null);
    expect(within(panel).queryByText("javascript:alert(1)")).toBe(null);
    expect(within(panel).getByText(/（其它 · 未知来源）/)).toBeTruthy();
  });

  it("旧快照行业配置混入多报告期时隐藏占比并展示告警", () => {
    const disclosure: FundDisclosure = {
      holdings: null,
      industry: { asOf: "2024-03-31", items: [{ name: "制造业", weight: 88.4 }, { name: "制造业", weight: 86.43 }] },
      reports: [],
      announcements: [],
    };
    const view = makeView({ dossier: { disclosure } });
    renderClient({ initialView: view });
    const section = sectionByHeading("持仓与公告");
    const panel = within(section).getByRole("tabpanel");
    expect(within(panel).getByRole("heading", { name: "行业配置（2024-03-31）" })).toBeTruthy();
    expect(within(panel).getByText(/这份历史快照的行业配置混入了多个报告期/)).toBeTruthy();
    expect(within(panel).getByText(/为避免误读已隐藏占比/)).toBeTruthy();
    expect(within(panel).queryByText("88.40%")).toBe(null);
    expect(within(panel).queryByText("86.43%")).toBe(null);
    expect(within(panel).queryByText("制造业")).toBe(null);
  });

  it("披露页签全为空时仍可切换并各自说明未披露", () => {
    const disclosure: FundDisclosure = { holdings: null, industry: null, reports: [], announcements: [] };
    const view = makeView({ dossier: { disclosure } });
    renderClient({ initialView: view });
    const section = sectionByHeading("持仓与公告");
    const tablist = within(section).getByRole("tablist");
    expect(within(tablist).getByRole("tab", { name: "重仓股" }).getAttribute("aria-selected")).toBe("true");
    expect(within(within(section).getByRole("tabpanel")).getByText("未披露重仓股数据。")).toBeTruthy();
    fireEvent.click(within(tablist).getByRole("tab", { name: "行业配置" }));
    expect(within(within(section).getByRole("tabpanel")).getByText("未披露行业配置数据。")).toBeTruthy();
    fireEvent.click(within(tablist).getByRole("tab", { name: "定期报告" }));
    expect(within(within(section).getByRole("tabpanel")).getByText("未披露定期报告。")).toBeTruthy();
    fireEvent.click(within(tablist).getByRole("tab", { name: "公告" }));
    expect(within(within(section).getByRole("tabpanel")).getByText("未披露公告。")).toBeTruthy();
  });

  it("数据与来源合并缺口、局限、来源与证据折叠，缺失净值日只展示前 50 条", () => {
    const dataGaps = Array.from({ length: 55 }, (_, i) => ({
      date: i === 0 ? "2026-01-05" : null,
      reason: i === 0 ? "停牌" : "缺失",
    }));
    const view = makeView({
      dossier: {
        gaps: ["缺口一"],
        sources: ["https://example.com/source", "ak.fund_overview_em"],
        performance: makePerformance({ dataGaps }),
      },
      assessment: { blockers: ["示例阻断"], caveats: ["示例局限"] },
    });
    renderClient({ initialView: view, latestSnapshotId: "snap-1" });
    const dq = sectionByHeading("数据与来源");
    expect(document.getElementById("sources")).toBe(null);
    expect(within(dq).getByText("事实截至 2026-12-29")).toBeTruthy();
    expect(within(dq).getByText(/^生成于 /)).toBeTruthy();
    expect(within(dq).getByText(/^最近核验 /)).toBeTruthy();
    expect(within(dq).getByText(new RegExp("方法版本 " + FUND_METHODOLOGY_VERSION))).toBeTruthy();
    expect(within(dq).getByText(/数据时效：/)).toBeTruthy();
    expect(within(dq).getByRole("heading", { name: "为何不能用于建议" })).toBeTruthy();
    expect(within(dq).getByText("示例阻断")).toBeTruthy();
    expect(within(dq).getByRole("heading", { name: "仍可展示但必须说明的局限" })).toBeTruthy();
    expect(within(dq).getByText("示例局限")).toBeTruthy();
    const fold = within(dq).getByText(/来源与证据（缺口 56 项 · 来源 2 个）/).closest("details") as HTMLElement;
    expect(fold.hasAttribute("open")).toBe(false);
    expect(within(fold).getByText("snap-1")).toBeTruthy();
    const evidenceLink = within(fold).getByRole("link", { name: "/funds/110022?snapshot=snap-1" });
    expect(evidenceLink.getAttribute("href")).toBe("/funds/110022?snapshot=snap-1");
    expect(within(fold).getByRole("heading", { name: "缺口说明" })).toBeTruthy();
    expect(within(fold).getByText("缺口一")).toBeTruthy();
    expect(within(fold).getByRole("heading", { name: "净值缺失日（55 条）" })).toBeTruthy();
    expect(within(fold).getByText("2026-01-05：停牌")).toBeTruthy();
    expect(within(fold).getAllByText("日期未知：缺失").length).toBe(49);
    expect(within(fold).getByText("仅显示前 50 条。")).toBeTruthy();
    const srcLink = within(fold).getByRole("link", { name: "https://example.com/source" });
    expect(srcLink.getAttribute("href")).toBe("https://example.com/source");
    expect(srcLink.getAttribute("rel")).toBe("noopener noreferrer");
    const plainSource = within(fold).getByText("ak.fund_overview_em");
    expect(plainSource.closest("a")).toBe(null);
    expect(within(fold).getByText(/本页仅陈列事实、缺口与按已填条件的适配判断/)).toBeTruthy();
    expect(within(fold).getByText(/不提供单一评分，也不推荐买卖/)).toBeTruthy();
  });

  it("没有缺口与局限时结论卡指向数据与来源并说明未报告额外缺口", () => {
    const view = makeView({
      dossier: { gaps: [], sources: [], performance: makePerformance({ dataGaps: [] }) },
      assessment: { blockers: [], caveats: [] },
    });
    renderClient({ initialView: view });
    const overview = sectionByHeading("结论");
    expect(within(overview).getByRole("link", { name: "查看数据与来源 →" }).getAttribute("href")).toBe("#data-quality");
    expect(within(overview).queryByText(/限制与说明/)).toBe(null);
    const dq = sectionByHeading("数据与来源");
    expect(within(dq).getByText("本次取数未报告额外缺口；仍须阅读下方来源、样本量与个人适配条件。")).toBeTruthy();
    const fold = within(dq).getByText(/来源与证据/).closest("details") as HTMLElement;
    expect(within(fold).getByText("上游没有提供缺口说明或来源清单；这不等于数据完整，请谨慎使用。")).toBeTruthy();
  });

  it("过期数据在结论单明示已超时效，不冒充可用", () => {
    const view = makeView({ assessment: { dataAsOf: "2026-10-01" } });
    renderClient({ initialView: view });
    const overview = sectionByHeading("结论");
    expect(within(overview).getByText(/超过 10 天时效阈值/)).toBeTruthy();
    expect(within(overview).getByText("已超时效，需要重新取数")).toBeTruthy();
    const dq = sectionByHeading("数据与来源");
    expect(within(dq).getByText("事实截至 2026-10-01")).toBeTruthy();
    expect(within(dq).getByText("数据时效：已过期，需重新取数")).toBeTruthy();
  });

  it("历史表现展示同类位置说明、口径折叠与区间对比表", () => {
    const peer: FundPeer = {
      group: "股票型",
      asOf: "2026-09-30",
      sampleSize: 120,
      sampleSizes: { oneYear: 120, threeYear: 96, sinceInception: 80 },
      percentiles: { oneYearPct: 72.5, threeYearPct: null, sinceInceptionPct: 64.0 },
    };
    const view = makeView({ dossier: { performance: makePerformance({ peer }) } });
    renderClient({ initialView: view });
    const performance = sectionByHeading("历史表现");
    expect(within(performance).getByText(/近 1 年：收益表位置约 72.5%（同类样本 120 只/)).toBeTruthy();
    expect(within(performance).getByText(/分类：股票型；同类日期 2026-09-30；收益样本量 120 只。/)).toBeTruthy();
    expect(within(performance).getByText(/百分位是收益位置（越高越靠前），不是风险调整后排名/)).toBeTruthy();
    const comparison = within(performance).getByText("展开全部区间对比").closest("details") as HTMLElement;
    expect(comparison.hasAttribute("open")).toBe(false);
    const method = within(performance).getByText("怎么看这些数字").closest("details") as HTMLElement;
    expect(method.hasAttribute("open")).toBe(false);
    expect(within(method).getByText(/收益口径：按分红再投资后的净值增长计算/)).toBeTruthy();
    expect(within(method).getByText("区间收益：所选区间内按分红再投资后的净值增长计算的累计收益。")).toBeTruthy();
    expect(within(method).getByText(/年化波动：/)).toBeTruthy();
    expect(within(method).getByText(/最大回撤：/)).toBeTruthy();
    expect(within(method).getByText(/回撤修复：/)).toBeTruthy();
  });

  it("同类位置没有可用收益百分位时明确暂不可用", () => {
    const peer: FundPeer = {
      group: "股票型",
      asOf: "2026-09-30",
      sampleSize: 120,
      sampleSizes: { oneYear: 120, threeYear: 96, sinceInception: 80 },
      percentiles: { oneYearPct: null, threeYearPct: null, sinceInceptionPct: null },
    };
    const view = makeView({ dossier: { performance: makePerformance({ peer }) } });
    renderClient({ initialView: view });
    const performance = sectionByHeading("历史表现");
    expect(within(performance).getByText("暂不可用：缺少可用收益百分位。")).toBeTruthy();
    expect(within(performance).getByText(/分类：股票型；同类日期 2026-09-30；收益样本量 120 只。/)).toBeTruthy();
  });
});
