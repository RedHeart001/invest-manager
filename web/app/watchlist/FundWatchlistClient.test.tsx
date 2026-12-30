// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { FundWatchItem } from "@/lib/fund-watchlist";
import FundWatchlistClient from "./FundWatchlistClient";

const nav = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: nav.refresh }) }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children?: React.ReactNode }) => <a href={href} {...rest}>{children}</a>,
}));

const position = {
  id: "p1", code: "110022", shares: 1000, avgCost: 2.5,
  confirmedAt: "2026-12-20T00:00:00.000Z", note: null, updatedAt: "2026-12-28T16:00:00.000Z",
};
const both: FundWatchItem = {
  code: "110022", name: "易方达消费行业股票", watched: true, position,
  price: 2.1234, changePct: -1.2, currency: "CNY", quoted: true,
};
const watchOnly: FundWatchItem = {
  code: "000001", name: "华夏成长混合", watched: true, position: null,
  price: null, changePct: null, currency: null, quoted: false,
};

function okResponse(body: unknown = { ok: true }): Response {
  return { ok: true, status: 200, json: async () => body } as Response;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
beforeEach(() => nav.refresh.mockReset());

describe("自选基金合并列表", () => {
  it("同时展示关注与持仓两类徽标和独立操作，取消关注只去掉关注关系", async () => {
    const fetchMock = vi.fn(() => Promise.resolve(okResponse()));
    vi.stubGlobal("fetch", fetchMock);
    render(<FundWatchlistClient initialItems={[both, watchOnly]} />);

    expect(screen.getByText("易方达消费行业股票")).toBeTruthy();
    expect(screen.getByText("2.1234")).toBeTruthy();
    expect(screen.getByText("-1.20%")).toBeTruthy();
    expect(screen.getByRole("button", { name: "取消关注 110022" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "删除持仓 110022" })).toBeTruthy();
    expect(screen.getByText("持有 1000 份 · 平均成本 2.5")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "取消关注 110022" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/watchlist?type=fund&code=110022", { method: "DELETE" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "取消关注 110022" })).toBeNull());
    expect(screen.getByRole("button", { name: "删除持仓 110022" })).toBeTruthy();
    expect(screen.getByText("持仓")).toBeTruthy();
    expect(nav.refresh).toHaveBeenCalledTimes(1);
  });

  it("删除持仓需确认，取消确认不发请求；确认后只去掉持仓关系", async () => {
    const fetchMock = vi.fn(() => Promise.resolve(okResponse()));
    vi.stubGlobal("fetch", fetchMock);
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<FundWatchlistClient initialItems={[both]} />);
    fireEvent.click(screen.getByRole("button", { name: "删除持仓 110022" }));
    expect(confirmSpy).toHaveBeenCalledWith("删除 110022 的手动持仓记录？");
    expect(fetchMock).not.toHaveBeenCalled();

    confirmSpy.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "删除持仓 110022" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/funds/positions?code=110022", { method: "DELETE" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "删除持仓 110022" })).toBeNull());
    expect(screen.getByRole("button", { name: "取消关注 110022" })).toBeTruthy();
    expect(screen.getByText("关注")).toBeTruthy();
  });

  it("仅剩一种关系时删除后相应行消失", async () => {
    const fetchMock = vi.fn(() => Promise.resolve(okResponse()));
    vi.stubGlobal("fetch", fetchMock);
    render(<FundWatchlistClient initialItems={[watchOnly]} />);
    fireEvent.click(screen.getByRole("button", { name: "取消关注 000001" }));
    await waitFor(() => expect(screen.queryByText("华夏成长混合")).toBeNull());
  });

  it("取消失败时保留关注行并显示明确原因", async () => {
    const fetchMock = vi.fn(() => Promise.resolve({ ok: false, status: 500, json: async () => ({ error: "数据库忙" }) } as Response));
    vi.stubGlobal("fetch", fetchMock);
    render(<FundWatchlistClient initialItems={[watchOnly]} />);
    fireEvent.click(screen.getByRole("button", { name: "取消关注 000001" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("取消关注失败：数据库忙");
    expect(alert.textContent).toContain("关注关系仍保留");
    expect(screen.getByRole("button", { name: "取消关注 000001" })).toBeTruthy();
    expect(nav.refresh).not.toHaveBeenCalled();
  });

  it("删除持仓失败时保留持仓行并显示明确原因", async () => {
    const fetchMock = vi.fn(() => Promise.resolve({ ok: false, status: 503, json: async () => ({}) } as Response));
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<FundWatchlistClient initialItems={[both]} />);
    fireEvent.click(screen.getByRole("button", { name: "删除持仓 110022" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("删除持仓失败：删除持仓失败（HTTP 503）");
    expect(alert.textContent).toContain("持仓记录仍保留");
    expect(screen.getByRole("button", { name: "删除持仓 110022" })).toBeTruthy();
    expect(nav.refresh).not.toHaveBeenCalled();
  });

  it("行情缺失显示 -- 和说明，整批行情失败还有数据源提示", () => {
    render(<FundWatchlistClient initialItems={[watchOnly]} quotesAllMissing />);
    expect(screen.getByLabelText("华夏成长混合净值").textContent).toBe("--");
    expect(screen.getAllByText("行情缺失").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/行情暂时取不到/)).toBeTruthy();
  });

  it("两类读取都失败时显示独立告警，不显示成空列表", () => {
    render(<FundWatchlistClient initialItems={[]} watchError="关注表不可用" positionsError="持仓表不可用" />);
    expect(screen.getByText(/自选关注读取失败：关注表不可用/)).toBeTruthy();
    expect(screen.getByText(/持仓读取失败：持仓表不可用/)).toBeTruthy();
    expect(screen.queryByText("还没有自选基金")).toBeNull();
  });

  it("没有任何关注或持仓时给出空态且不误报行情失败", () => {
    render(<FundWatchlistClient initialItems={[]} />);
    expect(screen.getByText("还没有自选基金")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
