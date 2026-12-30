// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import WatchButton from "./WatchButton";

function jsonResponse(body: unknown, status = 200): Response {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as Response;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("WatchButton 基金自选", () => {
  it("已知已自选直接展示，不再探测全表", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(<WatchButton type="fund" code="110022" name="易方达消费" initialWatched />);
    const btn = screen.getByRole("button", { name: "★ 已自选" });
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    expect(btn.hasAttribute("disabled")).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("服务端未给初值时探测关注表，只认同类型同代码", async () => {
    const fetchMock = vi.fn(() => Promise.resolve(jsonResponse({ items: [{ type: "stock", code: "600519" }, { type: "fund", code: "110022" }] })));
    vi.stubGlobal("fetch", fetchMock);
    render(<WatchButton type="fund" code="110022" name="易方达消费" />);
    expect(screen.getByRole("button", { name: "☆ 加自选" }).hasAttribute("disabled")).toBe(true);
    const btn = await screen.findByRole("button", { name: "★ 已自选" });
    expect(btn.hasAttribute("disabled")).toBe(false);
    expect(fetchMock).toHaveBeenCalledWith("/api/watchlist");
  });

  it("加入自选成功后翻转状态，提交基金类型和名称", async () => {
    const fetchMock = vi.fn(() => Promise.resolve(jsonResponse({ ok: true })));
    vi.stubGlobal("fetch", fetchMock);
    render(<WatchButton type="fund" code="110022" name="易方达消费" initialWatched={false} />);
    fireEvent.click(screen.getByRole("button", { name: "☆ 加自选" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/watchlist");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ type: "fund", code: "110022", name: "易方达消费" });
    expect(await screen.findByRole("button", { name: "★ 已自选" })).toBeTruthy();
  });

  it("取消关注成功调用 DELETE 并回到未自选", async () => {
    const fetchMock = vi.fn(() => Promise.resolve(jsonResponse({ ok: true })));
    vi.stubGlobal("fetch", fetchMock);
    render(<WatchButton type="fund" code="110022" name="易方达消费" initialWatched />);
    fireEvent.click(screen.getByRole("button", { name: "★ 已自选" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/watchlist?type=fund&code=110022", { method: "DELETE" }));
    expect(await screen.findByRole("button", { name: "☆ 加自选" })).toBeTruthy();
  });

  it("失败时展示服务端原因且不翻转状态", async () => {
    const fetchMock = vi.fn(() => Promise.resolve(jsonResponse({ error: "写入失败" }, 500)));
    vi.stubGlobal("fetch", fetchMock);
    render(<WatchButton type="fund" code="110022" name="易方达消费" initialWatched={false} />);
    fireEvent.click(screen.getByRole("button", { name: "☆ 加自选" }));
    expect((await screen.findByRole("alert")).textContent).toBe("写入失败");
    expect(screen.getByRole("button", { name: "☆ 加自选" })).toBeTruthy();
  });
});
