import { afterEach, describe, expect, it, vi } from "vitest";

const gatewayStatus = vi.fn();

vi.mock("@/lib/gateway", () => ({
  gatewayStatus: (...a: unknown[]) => gatewayStatus(...a),
}));

import { GET } from "./route";

afterEach(() => {
  vi.restoreAllMocks();
  gatewayStatus.mockReset();
});

describe("/api/tools/status", () => {
  it("成功返回网关状态并探测 MCP 连接", async () => {
    gatewayStatus.mockResolvedValue({ builtin: [], skills: [], mcp: [] });
    const res = await GET();
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ builtin: [], skills: [], mcp: [] });
    expect(gatewayStatus).toHaveBeenCalledWith({ connect: true });
  });

  it("异常返回固定 500 文案，日志脱敏", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    gatewayStatus.mockRejectedValue(
      new Error("mcp connect failed key=sk-secret123456 http://user:pass@mcp.test/x"),
    );
    const res = await GET();
    const body = await res.json();
    expect(res.status).toBe(500);
    expect(body).toEqual({ error: "工具状态读取失败，请稍后重试" });
    expect(JSON.stringify(body)).not.toContain("sk-secret123456");
    const logged = log.mock.calls.flat().join(" ");
    expect(logged).toContain("[tools-status]");
    expect(logged).not.toContain("sk-secret123456");
    expect(logged).not.toContain("user:pass");
  });
});
