// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { FundPositionView } from "@/lib/fund-portfolio";
import FundPositionPanel from "./FundPositionPanel";

const nav = vi.hoisted(() => ({ refresh: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: nav.refresh }),
}));

const item: FundPositionView = {
  id: "p1",
  code: "110022",
  shares: 1000,
  avgCost: 2.5,
  // 北京时间 2026-12-29 00:00；UTC 日期仍是 2026-12-28，不能用 UTC 回填。
  confirmedAt: "2026-12-28T16:00:00.000Z",
  note: "长期持有",
  updatedAt: "2026-12-28T16:00:00.000Z",
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

beforeEach(() => {
  nav.refresh.mockReset();
});

describe("手工持仓日期编辑", () => {
  it("编辑 +08:00 午夜的持仓时按北京日期回填，保存仍提交当天", async () => {
    const fetchMock = vi.fn(() => Promise.resolve({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, item }),
    } as Response));
    vi.stubGlobal("fetch", fetchMock);

    render(<FundPositionPanel initialItems={[item]} />);
    fireEvent.click(screen.getByRole("button", { name: "编辑" }));

    const dateInput = screen.getByLabelText("确认日期") as HTMLInputElement;
    expect(dateInput.value).toBe("2026-12-29");

    fireEvent.click(screen.getByRole("button", { name: "更新持仓" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(body).toMatchObject({
      code: "110022",
      shares: 1000,
      avgCost: 2.5,
      confirmedAt: "2026-12-29T00:00:00+08:00",
      note: "长期持有",
    });
    await screen.findByText("已保存 110022 的持仓");
    expect(nav.refresh).toHaveBeenCalledTimes(1);
    expect((screen.getByLabelText("确认日期") as HTMLInputElement).value).not.toBe("2026-12-28");
  });

  it("服务端保存失败时显示错误且不刷新页面", async () => {
    const fetchMock = vi.fn(() => Promise.resolve({
      ok: false,
      status: 500,
      json: async () => ({ ok: false, error: "持仓保存失败，请稍后重试" }),
    } as Response));
    vi.stubGlobal("fetch", fetchMock);

    render(<FundPositionPanel initialItems={[item]} />);
    fireEvent.click(screen.getByRole("button", { name: "编辑" }));
    fireEvent.click(screen.getByRole("button", { name: "更新持仓" }));

    expect((await screen.findByRole("alert")).textContent).toContain("持仓保存失败，请稍后重试");
    expect(nav.refresh).not.toHaveBeenCalled();
  });
});
