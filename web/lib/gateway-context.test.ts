// WP2：Tool Gateway 上下文分派——内置工具透传 sessionId，MCP 不接收聊天会话上下文。

import { beforeEach, describe, expect, it, vi } from "vitest";

const executeTool = vi.fn();
const callMcpTool = vi.fn();

vi.mock("./tools", () => ({
  AGENT_TOOLS: [
    { type: "function", function: { name: "deep_research", parameters: {} } },
  ],
  FUND_TOOLS: [
    { type: "function", function: { name: "evaluate_fund", parameters: {} } },
  ],
  executeTool: (...a: unknown[]) => executeTool(...a),
}));
vi.mock("./mcp", () => ({
  mcpLlmTools: vi.fn(async () => []),
  callMcpTool: (...a: unknown[]) => callMcpTool(...a),
  mcpStatus: vi.fn(),
}));
vi.mock("./skills", () => ({
  loadSkills: vi.fn(() => []),
  selectSkills: vi.fn(() => []),
  skillRouterMode: vi.fn(() => "keyword"),
  skillsBodyPrompt: vi.fn(() => ""),
  skillsMetaPrompt: vi.fn(() => ""),
  skillsStatus: vi.fn(),
}));

import { executeAgentTool } from "./gateway";

describe("executeAgentTool 上下文分派（WP2）", () => {
  beforeEach(() => {
    executeTool.mockReset();
    callMcpTool.mockReset();
    executeTool.mockResolvedValue({ ok: true, summary: "ok" });
    callMcpTool.mockResolvedValue({ ok: true, summary: "mcp ok" });
  });

  it("内置工具收到 context", async () => {
    await executeAgentTool("deep_research", { code: "600519" }, { sessionId: "s-1" });
    expect(executeTool).toHaveBeenCalledWith("deep_research", { code: "600519" }, { sessionId: "s-1" });
  });

  it("MCP 工具不接收 context（不把聊天会话权限交给第三方 server）", async () => {
    await executeAgentTool("mcp_demo_search", { q: "x" }, { sessionId: "s-1" });
    expect(callMcpTool).toHaveBeenCalledWith("mcp_demo_search", { q: "x" });
    expect(callMcpTool).toHaveBeenCalledTimes(1);
  });

  it("基金工具也属于内置工具，收到 context", async () => {
    await executeAgentTool("evaluate_fund", { code: "000001" }, { sessionId: "s-2" });
    expect(executeTool).toHaveBeenCalledWith("evaluate_fund", { code: "000001" }, { sessionId: "s-2" });
  });
});
