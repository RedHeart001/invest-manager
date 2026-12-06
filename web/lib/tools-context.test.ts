// WP2：工具执行上下文（服务端会话归属）单测。
// 会话 id 不进 LLM schema，只由路由层透传给 deep_research 的 startResearch。

import { beforeEach, describe, expect, it, vi } from "vitest";

const startResearch = vi.fn();

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("./data-service", () => ({ dsGet: vi.fn() }));
vi.mock("./kline", () => ({ getKlineRange: vi.fn(), normalizeRange: vi.fn(() => ({})) }));
vi.mock("./hotspots", () => ({ listDigests: vi.fn() }));
vi.mock("./phases", () => ({ detectPhases: vi.fn(() => []) }));
vi.mock("./research", () => ({
  getLatestReport: vi.fn(),
  startResearch: (...a: unknown[]) => startResearch(...a),
}));
vi.mock("./search", () => ({ searchProducts: vi.fn() }));
vi.mock("./events", () => ({
  fetchEvents: vi.fn(),
  pickEventDates: vi.fn(() => []),
  narrowByDates: vi.fn(() => ({})),
}));

import { executeTool } from "./tools";

describe("deep_research 会话上下文（WP2）", () => {
  beforeEach(() => {
    startResearch.mockReset();
    startResearch.mockResolvedValue({ status: "running", taskId: "t-1", reason: "执行中" });
  });

  it("传入 sessionId ⇒ 原样交给 startResearch（完成／失败可推回原会话）", async () => {
    const r = await executeTool(
      "deep_research",
      { type: "stock", code: "600519" },
      { sessionId: "session-abc" },
    );

    expect(r.ok).toBe(true);
    expect(startResearch).toHaveBeenCalledWith("stock", "600519", undefined, "session-abc");
  });

  it("不传上下文 ⇒ 保持旧调用形态（第四参 undefined）", async () => {
    await executeTool("deep_research", { type: "stock", code: "600519" });
    expect(startResearch).toHaveBeenCalledWith("stock", "600519", undefined, undefined);
  });

  it("sessionId 不在 LLM 可见的 JSON schema 里", async () => {
    const { AGENT_TOOLS } = await import("./tools");
    const tool = AGENT_TOOLS.find((t) => t.function.name === "deep_research");
    expect(tool).toBeTruthy();
    expect(JSON.stringify(tool)).not.toContain("sessionId");
  });
});
