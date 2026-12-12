// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import ProfileSettingsPage from "./page";

const profile = {
  id: "u1",
  experienceLevel: "beginner" as const,
  explanationStyle: "plain_language" as const,
  responseVerbosity: "balanced" as const,
  preferredLanguage: "zh-CN",
  explainJargon: true,
  showEvidence: true,
  showCounterEvidence: true,
  investmentHorizon: null,
  riskTolerance: null,
  maxDrawdownPct: null,
  productRestrictions: [],
  version: 1,
  updatedAt: null,
};

function response(body: unknown, ok = true, status = 200) {
  return Promise.resolve({ ok, status, json: async () => body } as Response);
}

function loaded(pending: unknown[] = []) {
  return response({ profile, changes: [], pending });
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.spyOn(window, "confirm").mockReturnValue(true);
  fetchMock = vi.fn(() => loaded());
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("个人档案操作状态", () => {
  it("恢复操作只改写恢复按钮，保存按钮不显示保存中", async () => {
    let release: (() => void) | undefined;
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
      if (init?.method === "DELETE") {
        return new Promise<Response>((resolve) => {
          release = () => resolve({ ok: true, status: 200, json: async () => ({}) } as Response);
        });
      }
      return loaded();
    });

    render(<ProfileSettingsPage />);
    await screen.findByText("保存");

    fireEvent.click(screen.getByText("恢复新手默认值"));
    expect(screen.getByText("恢复中…")).toBeTruthy();
    expect(screen.queryByText("保存中…")).toBeNull();
    expect(screen.getByText("保存")).toBeTruthy();

    release?.();
    await screen.findByText("已恢复新手默认值");
  });

  it("审批行显示处理中，且不串到保存按钮", async () => {
    const pending = [
      {
        id: "p1",
        field: "experienceLevel",
        newValue: "advanced",
        createdAt: "2026-12-11T00:00:00.000Z",
      },
    ];
    let release: (() => void) | undefined;
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
      if (init?.method === "PUT") {
        return new Promise<Response>((resolve) => {
          release = () => resolve({ ok: true, status: 200, json: async () => ({}) } as Response);
        });
      }
      return loaded(pending);
    });

    render(<ProfileSettingsPage />);
    await screen.findByText("记住");

    fireEvent.click(screen.getByText("记住"));
    expect(screen.getAllByText("处理中…")).toHaveLength(2);
    expect(screen.queryByText("保存中…")).toBeNull();

    release?.();
    await screen.findByText("已记住这条建议");
  });

  it("加载失败错误块有 role=alert", async () => {
    fetchMock.mockImplementation(() => response({ error: "db down" }, false, 500));

    render(<ProfileSettingsPage />);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("加载失败（500）");
  });
});
