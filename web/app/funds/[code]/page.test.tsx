import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  notFound: vi.fn(() => { throw new Error("NEXT_NOT_FOUND"); }),
  getFundEvaluationById: vi.fn(),
  getLatestFundEvaluation: vi.fn(),
  viewSnapshot: vi.fn(),
  listFundPositions: vi.fn(),
  watchFindUnique: vi.fn(),
}));

vi.mock("next/navigation", () => ({ notFound: mocks.notFound }));
vi.mock("@/lib/fund-evaluation", () => ({
  getFundEvaluationById: mocks.getFundEvaluationById,
  getLatestFundEvaluation: mocks.getLatestFundEvaluation,
  viewSnapshot: mocks.viewSnapshot,
}));
vi.mock("@/lib/fund-positions", () => ({ listFundPositions: mocks.listFundPositions }));
vi.mock("@/lib/prisma", () => ({ prisma: { watchlist: { findUnique: mocks.watchFindUnique } } }));
vi.mock("@/app/components/FundDecisionClient", () => ({
  default: () => null,
}));

import FundPage from "./page";

const row = { id: "snap-1", code: "110022", createdAt: new Date(), verifiedAt: new Date() };
const view = { id: "snap-1", code: "110022", methodologyVersion: "fund-facts-v1" };
const positions = [{ id: "p1", code: "110022", shares: 1000, avgCost: 2, confirmedAt: "2026-12-29T00:00:00.000Z", note: null, updatedAt: "2026-12-29T00:00:00.000Z" }];

function load(code = "110022", snapshot?: string) {
  return FundPage({
    params: Promise.resolve({ code }),
    searchParams: Promise.resolve(snapshot === undefined ? {} : { snapshot }),
  });
}

async function loadProps(code = "110022", snapshot?: string) {
  const element = await load(code, snapshot) as unknown as { props: Record<string, unknown> };
  return element.props;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.listFundPositions.mockResolvedValue(positions);
  mocks.watchFindUnique.mockResolvedValue(null);
});

describe("基金评估页服务端加载", () => {
  it("无快照参数时加载最近快照并展示", async () => {
    mocks.getLatestFundEvaluation.mockResolvedValue(row);
    mocks.viewSnapshot.mockResolvedValue(view);
    const props = await loadProps();
    expect(mocks.getLatestFundEvaluation).toHaveBeenCalledWith("110022");
    expect(props).toMatchObject({ code: "110022", initialView: view, latestSnapshotId: "snap-1", latestSnapshotState: "ok", positions, snapshotError: null, positionsError: null });
    expect(mocks.notFound).not.toHaveBeenCalled();
  });

  it("深链展示历史快照时读取最新快照标识用于提示且不替换已加载证据", async () => {
    mocks.getFundEvaluationById.mockResolvedValue(view);
    mocks.getLatestFundEvaluation.mockResolvedValue({ ...row, id: "snap-2" });
    const props = await loadProps("110022", "snap-1");
    expect(mocks.getFundEvaluationById).toHaveBeenCalledWith("snap-1");
    expect(mocks.getLatestFundEvaluation).toHaveBeenCalledWith("110022");
    expect(props).toMatchObject({ initialView: view, latestSnapshotId: "snap-2", latestSnapshotState: "ok", snapshotError: null });
  });

  it("深链展示快照时读取最新记录失败不遮挡已加载证据，但标记为无法确认最新（error）", async () => {
    mocks.getFundEvaluationById.mockResolvedValue(view);
    mocks.getLatestFundEvaluation.mockRejectedValue(new Error("数据库暂不可用"));
    const props = await loadProps("110022", "snap-1");
    expect(props).toMatchObject({ initialView: view, latestSnapshotId: null, latestSnapshotState: "error", snapshotError: null, positions });
  });

  it("深链展示快照但最新记录为空时标记为 missing，不误报无法确认或历史记录", async () => {
    mocks.getFundEvaluationById.mockResolvedValue(view);
    mocks.getLatestFundEvaluation.mockResolvedValue(null);
    const props = await loadProps("110022", "snap-1");
    expect(props).toMatchObject({ initialView: view, latestSnapshotId: null, latestSnapshotState: "missing", snapshotError: null, positions });
  });

  it("深链快照不存在或属于其他基金时不展示该证据，仍可重新取数", async () => {
    mocks.getFundEvaluationById.mockResolvedValue({ ...view, code: "000001" });
    const props = await loadProps("110022", "snap-other");
    expect(mocks.getLatestFundEvaluation).not.toHaveBeenCalled();
    expect(props).toMatchObject({ initialView: null, positions });
    expect(props.snapshotError).toContain("指定的评估快照不存在或不属于这只基金");
    expect(props.positionsError).toBeNull();
  });

  it("深链快照读取失败时显式报错且不误用最近快照", async () => {
    mocks.getFundEvaluationById.mockRejectedValue(new Error("快照格式无效"));
    const props = await loadProps("110022", "snap-bad");
    expect(mocks.getLatestFundEvaluation).not.toHaveBeenCalled();
    expect(props).toMatchObject({ initialView: null });
    expect(props.snapshotError).toContain("评估快照读取或校验失败：快照格式无效");
  });

  it("最近快照校验失败不影响页面加载与持仓读取", async () => {
    mocks.getLatestFundEvaluation.mockResolvedValue(row);
    mocks.viewSnapshot.mockRejectedValue(new Error("输入不完整"));
    const props = await loadProps();
    expect(props).toMatchObject({ initialView: null, positions });
    expect(props.snapshotError).toContain("最近评估快照读取或校验失败：输入不完整");
  });

  it("无快照参数时读取最近记录失败，标记 error 并显式提示", async () => {
    mocks.getLatestFundEvaluation.mockRejectedValue(new Error("数据库暂不可用"));
    const props = await loadProps();
    expect(props).toMatchObject({ initialView: null, latestSnapshotId: null, latestSnapshotState: "error", positions });
    expect(props.snapshotError).toContain("最近评估快照读取或校验失败：数据库暂不可用");
  });

  it("没有评估记录时标记 missing 且不报错", async () => {
    mocks.getLatestFundEvaluation.mockResolvedValue(null);
    const props = await loadProps();
    expect(props).toMatchObject({ initialView: null, latestSnapshotId: null, latestSnapshotState: "missing", snapshotError: null });
  });

  it("持仓读取失败时保留已加载的评估并给出异常提示", async () => {
    mocks.getLatestFundEvaluation.mockResolvedValue(row);
    mocks.viewSnapshot.mockResolvedValue(view);
    mocks.listFundPositions.mockRejectedValue(new Error("数据库暂不可用"));
    const props = await loadProps();
    expect(props).toMatchObject({ initialView: view, positions: [], snapshotError: null });
    expect(props.positionsError).toContain("持仓读取失败：数据库暂不可用");
    expect(props.positionsError).toContain("不代表没有持仓");
  });

  it("已关注该基金时传入 initialWatched=true", async () => {
    mocks.getLatestFundEvaluation.mockResolvedValue(null);
    mocks.watchFindUnique.mockResolvedValue({ code: "110022" });
    const props = await loadProps();
    expect(mocks.watchFindUnique).toHaveBeenCalledWith({
      where: { type_code: { type: "fund", code: "110022" } },
      select: { code: true },
    });
    expect(props).toMatchObject({ initialWatched: true });
  });

  it("未关注该基金时传入 initialWatched=false", async () => {
    mocks.getLatestFundEvaluation.mockResolvedValue(null);
    const props = await loadProps();
    expect(props).toMatchObject({ initialWatched: false });
  });

  it("关注状态读取失败时传 null 交给客户端探测，不遮挡评估与持仓", async () => {
    mocks.getLatestFundEvaluation.mockResolvedValue(row);
    mocks.viewSnapshot.mockResolvedValue(view);
    mocks.watchFindUnique.mockRejectedValue(new Error("数据库暂不可用"));
    const props = await loadProps();
    expect(props).toMatchObject({ initialView: view, positions, initialWatched: null, snapshotError: null });
  });

  it("非法基金代码直接 notFound，不读取任何数据", async () => {
    await expect(load("abc")).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mocks.notFound).toHaveBeenCalledTimes(1);
    expect(mocks.getLatestFundEvaluation).not.toHaveBeenCalled();
    expect(mocks.listFundPositions).not.toHaveBeenCalled();
  });
});
