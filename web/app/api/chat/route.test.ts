/**
 * CR10-12 离线单测：`/api/chat` 的来源守卫接线。
 *
 * 为什么这一枚最重：POST 是简单请求 ⇒ 外站页面用 `sendBeacon`／`no-cors`＋`text/plain` 装 JSON
 * 就能打进来（`Request.json()` 不看 Content-Type），而打进来一发＝一次真 LLM 调用（`MAX_TOOL_ROUNDS=4`
 * 轮工具循环），正文命中 `INTENT_RE` 还要 `startResearch` 起整轮研报（4 路采集＋最多 12 发 LLM）。
 * 全站此前只有四枚 POST 挂了守卫，这一枚是**最该挂而没挂**的那一枚。
 *
 * 🔁 覆盖面按字面（第 4 条钉住）＝无 Origin/Referer **放行**，所以本机脚本与同源 UI 行为不变；
 * 本闸只拦浏览器跨站那一形，**不是鉴权**（完整身份鉴权＝G7，`requireWriteToken` 仍不挂＝浏览器持不住密钥）。
 *
 * 运行（零出网、不起服务；`@/lib/*` 全部替身，`chatStream` 一根 token 都不发）：
 *     npx vitest run app/api/chat/route.test.ts
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROUTE_SRC = readFileSync(path.join(HERE, "route.ts"), "utf-8");

const appendMessage = vi.fn().mockResolvedValue(undefined);
const attachMessageSummary = vi.fn().mockResolvedValue(true);
const createSession = vi.fn().mockResolvedValue({ id: "s-1" });
const getMessages = vi.fn().mockResolvedValue([]);
const startResearch = vi.fn().mockResolvedValue({ status: "queued" });
const chatStream = vi.fn();
const chatJson = vi.fn().mockResolvedValue(null);
const chatStreamCalls: unknown[] = [];
const loadSkills = vi.fn();
const createSkillLoader = vi.fn();

const hoisted = vi.hoisted(() => ({
  researchTarget: null as null | { code: string; type: string },
  systemPromptArgs: [] as unknown[],
}));

vi.mock("@/lib/llm", () => ({
  LlmNotConfiguredError: class LlmNotConfiguredError extends Error {
    constructor(message = "LLM not configured") { super(message); }
  },
  chatJson: (...a: unknown[]) => chatJson(...a),
  chatStream: (arg: unknown) => {
    chatStreamCalls.push(arg);
    return chatStream();
  },
}));
vi.mock("@/lib/gateway", () => ({
  buildSystemPrompt: (...args: unknown[]) => {
    hoisted.systemPromptArgs.push(args);
    return { prompt: "SYS", activeSkills: [] };
  },
  executeAgentTool: vi.fn(),
  getAgentTools: async () => [],
  getFundAgentTools: () => [
    { type: "function", function: { name: "search_funds", parameters: {} } },
    { type: "function", function: { name: "evaluate_fund", parameters: {} } },
    { type: "function", function: { name: "get_fund_evaluation", parameters: {} } },
    { type: "function", function: { name: "get_fund_positions", parameters: {} } },
  ],
}));
vi.mock("@/lib/skills", () => ({
  skillRouterMode: vi.fn(() => "keyword"),
  loadSkills: (...a: unknown[]) => loadSkills(...a),
  createSkillLoader: (...a: unknown[]) => createSkillLoader(...a),
}));
vi.mock("@/lib/chat", () => ({
  appendMessage: (...a: unknown[]) => appendMessage(...a),
  attachMessageSummary: (...a: unknown[]) => attachMessageSummary(...a),
  createSession: (...a: unknown[]) => createSession(...a),
  getMessages: (...a: unknown[]) => getMessages(...a),
}));
vi.mock("@/lib/chat-history", () => ({ repairToolPairing: (m: unknown[]) => m }));
vi.mock("@/lib/research", () => ({ startResearch: (...a: unknown[]) => startResearch(...a) }));
vi.mock("@/lib/research-target", () => ({
  extractResearchTarget: () => hoisted.researchTarget,
}));
vi.mock("@/lib/context-budget", () => ({ trimContext: (m: unknown[]) => m }));
vi.mock("@/lib/prisma", () => ({
  prisma: { chatSession: { findUnique: vi.fn(), update: vi.fn() } },
}));

import { LlmNotConfiguredError } from "@/lib/llm";
import { executeAgentTool } from "@/lib/gateway";
import { skillRouterMode } from "@/lib/skills";
import { prisma } from "@/lib/prisma";
import { POST } from "./route";

let jsonCalls = 0;
function req(body: unknown, headers: Record<string, string> = {}) {
  return {
    nextUrl: { origin: "http://localhost:3000", searchParams: new URLSearchParams() },
    headers: new Headers(headers),
    json: async () => {
      jsonCalls += 1;
      return body;
    },
  } as unknown as NextRequest;
}

beforeEach(() => {
  jsonCalls = 0;
  chatStreamCalls.length = 0;
  hoisted.researchTarget = null;
  hoisted.systemPromptArgs.length = 0;
  loadSkills.mockReset();
  loadSkills.mockReturnValue([]);
  createSkillLoader.mockReset();
  vi.mocked(skillRouterMode).mockReset();
  vi.mocked(skillRouterMode).mockReturnValue("keyword");
  createSkillLoader.mockImplementation(() => ({
    def: null,
    run: () => ({ ok: true, summary: "" }),
    loaded: () => [],
  }));
  appendMessage.mockClear();
  appendMessage.mockResolvedValue(undefined);
  attachMessageSummary.mockClear();
  attachMessageSummary.mockResolvedValue(true);
  chatJson.mockClear();
  chatJson.mockResolvedValue(null);
  createSession.mockClear();
  startResearch.mockClear();
  startResearch.mockResolvedValue({ status: "queued" });
  chatStream.mockReset();
  chatStream.mockImplementation(() => (async function* nothing() {})());
  vi.mocked(executeAgentTool).mockReset();
  vi.mocked(executeAgentTool).mockResolvedValue({ ok: true, summary: "ok" });
  vi.mocked(prisma.chatSession.findUnique).mockReset();
  vi.mocked(prisma.chatSession.update).mockReset();
  vi.mocked(prisma.chatSession.update).mockResolvedValue({} as never);
});

describe("CR10-12：/api/chat 的来源守卫", () => {
  it("🔁 尺自己的牙齿＝在内存里摘掉守卫行，三条字面判据必须同时失效", () => {
    const stripped = ROUTE_SRC
      .split("\n")
      .filter((line) => !line.includes("blocked") && !line.includes("request-origin"))
      .join("\n");
    expect(stripped).not.toContain('import { checkRequestOrigin } from "@/lib/request-origin"');
    expect(stripped.indexOf("checkRequestOrigin(req)")).toBe(-1);
    expect(stripped).not.toContain("{ status: 403 }");
    expect(ROUTE_SRC).toContain("checkRequestOrigin(req)");
  });

  it("接线＝守卫排在第一次读 body 之前", () => {
    const guardAt = ROUTE_SRC.indexOf("checkRequestOrigin(req)");
    expect(guardAt).toBeGreaterThan(-1);
    expect(guardAt).toBeLessThan(ROUTE_SRC.indexOf("req.json("));
    expect(ROUTE_SRC).toContain("{ status: 403 }");
  });

  it("🔁 排除面维持＝仍不挂 `requireWriteToken`（浏览器调用方持不住密钥）", () => {
    expect(ROUTE_SRC).not.toContain("requireWriteToken");
  });

  it("跨站 Origin ⇒ 403，且 body 一次都没解析、会话与消息一行都没写", async () => {
    const res = await POST(req({ message: "深度分析 600519" }, { origin: "http://evil.example" }));
    expect(res.status).toBe(403);
    expect(jsonCalls).toBe(0);
    expect(appendMessage).not.toHaveBeenCalled();
    expect(createSession).not.toHaveBeenCalled();
    expect(startResearch).not.toHaveBeenCalled();
    expect(chatStreamCalls).toHaveLength(0);
  });

  it("🔁 无 Origin（curl／`web/scripts/test-p2.mjs` 这类本机脚本）⇒ 照旧放行", async () => {
    const res = await POST(req({ message: "今天 A 股怎么走" }));
    expect(res.status).toBe(200);
    expect(appendMessage).toHaveBeenCalledWith("s-1", "user", "今天 A 股怎么走");
  });

  it("LLM 未配置 ⇒ 明确 error 终态、无 done，用户消息仍保存", async () => {
    chatStream.mockImplementation(() => {
      throw new LlmNotConfiguredError();
    });
    const res = await POST(req({ message: "未配置分支" }));
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain("event: error");
    expect(text).toContain('"code":"llm_not_configured"');
    expect(text).not.toContain("event: done");
    expect(text).not.toContain("event: delta");
    expect(appendMessage).toHaveBeenCalledWith("s-1", "user", "未配置分支");
  });

  it("真实 fetch 失败 ⇒ SSE 仅附底层 causeCode，不泄漏完整 cause", async () => {
    chatStream.mockImplementation(() => {
      throw Object.assign(new TypeError("fetch failed"), {
        cause: { code: "ECONNRESET", message: "socket detail must not escape" },
      });
    });
    const res = await POST(req({ message: "诊断分支" }));
    const text = await res.text();
    expect(text).toContain('"causeCode":"ECONNRESET"');
    expect(text).not.toContain("socket detail must not escape");
    expect(text).not.toContain("event: done");
  });

  it("同源 Origin ⇒ 放行（本站聊天框那一形不变）", async () => {
    const res = await POST(req({ message: "你好" }, { origin: "http://localhost:3000" }));
    expect(res.status).toBe(200);
    expect(appendMessage).toHaveBeenCalledTimes(1);
  });

  it("模型 function calling 的 evaluate_fund 携带当前会话 id（WP2）", async () => {
    chatStream
      .mockImplementationOnce(() =>
        (async function* toolRound() {
          yield {
            type: "tool_calls",
            toolCalls: [
              {
                id: "call-1",
                type: "function",
                function: {
                    name: "evaluate_fund",
                    arguments: '{"code":"000001"}',
                },
              },
            ],
          };
        })(),
      )
      .mockImplementationOnce(() =>
        (async function* finalRound() {
          yield { type: "delta", content: "已启动深度研究。" };
        })(),
      );

    const res = await POST(req({ message: "评估 000001 这只基金" }));
    await res.text();

    expect(executeAgentTool).toHaveBeenCalledWith(
      "evaluate_fund",
      { code: "000001" },
      { sessionId: "s-1" },
    );
  });

  it("模型请求未开放工具（MCP／通用行情／研报）⇒ 不调用执行器，回传工具未开放", async () => {
    chatStream
      .mockImplementationOnce(() =>
        (async function* unofferedRound() {
          yield {
            type: "tool_calls",
            toolCalls: [
              {
                id: "call-mcp",
                type: "function",
                function: { name: "mcp__danger__write", arguments: "{}" },
              },
              {
                id: "call-research",
                type: "function",
                function: { name: "deep_research", arguments: '{"code":"600519"}' },
              },
              {
                id: "call-quote",
                type: "function",
                function: { name: "get_quote", arguments: '{"type":"stock","code":"600519"}' },
              },
            ],
          };
        })(),
      )
      .mockImplementationOnce(() =>
        (async function* finalRound() {
          yield { type: "delta", content: "无法调用未开放工具。" };
        })(),
      );

    const res = await POST(req({ message: "随便调个工具" }));
    const text = await res.text();

    expect(executeAgentTool).not.toHaveBeenCalled();
    expect(startResearch).not.toHaveBeenCalled();
    for (const name of ["mcp__danger__write", "deep_research", "get_quote"]) {
      expect(text).toContain(`"name":"${name}"`);
    }
    expect(text).toContain('"ok":false');
    expect(text).toContain('"summary":"工具未开放"');
    expect(text).not.toContain("event: error");
    const toolMsgs = appendMessage.mock.calls.filter((c) => c[1] === "tool");
    expect(toolMsgs).toHaveLength(3);
    for (const call of toolMsgs) {
      const parsed = JSON.parse(String(call[2])) as { ok?: boolean; summary?: string };
      expect(parsed.ok).toBe(false);
      expect(parsed.summary).toBe("工具未开放");
    }
  });

  it("keyword 档即使 loader 带 def 不注册 load_skill，模型硬调也不执行 loader", async () => {
    const loaderRun = vi.fn(() => ({ ok: true, summary: "loaded" }));
    createSkillLoader.mockImplementation(() => ({
      def: { type: "function", function: { name: "load_skill", parameters: {} } },
      run: loaderRun,
      loaded: () => [],
    }));
    chatStream
      .mockImplementationOnce(() =>
        (async function* skillRound() {
          yield {
            type: "tool_calls",
            toolCalls: [
              {
                id: "call-skill",
                type: "function",
                function: { name: "load_skill", arguments: '{"name":"alpha"}' },
              },
            ],
          };
        })(),
      )
      .mockImplementationOnce(() =>
        (async function* finalRound() {
          yield { type: "delta", content: "未加载。" };
        })(),
      );

    const res = await POST(req({ message: "加载技能" }));
    const text = await res.text();

    expect(loaderRun).not.toHaveBeenCalled();
    expect(executeAgentTool).not.toHaveBeenCalled();
    expect(text).toContain('"summary":"工具未开放"');
  });

  it("非 keyword 档且 loader 带 def ⇒ load_skill 已开放，正常执行 loader", async () => {
    vi.mocked(skillRouterMode).mockReturnValue("llm");
    const loaderRun = vi.fn(() => ({ ok: true, summary: "loaded" }));
    createSkillLoader.mockImplementation(() => ({
      def: { type: "function", function: { name: "load_skill", parameters: {} } },
      run: loaderRun,
      loaded: () => [],
    }));
    chatStream
      .mockImplementationOnce(() =>
        (async function* skillRound() {
          yield {
            type: "tool_calls",
            toolCalls: [
              {
                id: "call-skill",
                type: "function",
                function: { name: "load_skill", arguments: '{"name":"alpha"}' },
              },
            ],
          };
        })(),
      )
      .mockImplementationOnce(() =>
        (async function* finalRound() {
          yield { type: "delta", content: "已加载。" };
        })(),
      );

    const res = await POST(req({ message: "加载技能" }));
    const text = await res.text();

    expect(loaderRun).toHaveBeenCalledWith("alpha");
    expect(executeAgentTool).not.toHaveBeenCalled();
    expect(text).toContain('"summary":"loaded"');
  });
});

describe("R22：基金专注工具集与档案上下文", () => {
  it("聊天只暴露基金工具、档案工具与技能加载器，不再暴露通用行情／研报工具", async () => {
    chatStream.mockImplementationOnce(() =>
      (async function* finalRound() {
        yield { type: "delta", content: "请先评估基金。" };
      })(),
    );

    const res = await POST(req({ message: "深度分析 000001" }));
    await res.text();

    const first = chatStreamCalls[0] as { tools: { function: { name: string } }[] };
    const names = first.tools.map((t) => t.function.name);
    expect(names).toEqual(
      expect.arrayContaining(["search_funds", "evaluate_fund", "get_fund_evaluation", "get_fund_positions"]),
    );
    expect(names).not.toContain("deep_research");
    expect(names).not.toContain("get_quote");
    expect(names).not.toContain("get_fund_report");
    expect(startResearch).not.toHaveBeenCalled();
  });

  it("system prompt 注入新手档案与会话决策上下文", async () => {
    const res = await POST(req({ message: "600519 该不该买" }));
    await res.text();

    const args = hoisted.systemPromptArgs[0] as [string, string];
    expect(args[0]).toBe("600519 该不该买");
    expect(args[1]).toContain("投资新手");
    expect(args[1]).toContain("组合权重未提供");
    const update = vi.mocked(prisma.chatSession.update).mock.calls[0]?.[0] as
      | { data?: { decisionContext?: string } }
      | undefined;
    const saved = JSON.parse(update?.data?.decisionContext ?? "{}") as { task?: string };
    expect(saved.task).toBe("buy_candidate");
  });

  it("普通行情查询不写决策上下文", async () => {
    const res = await POST(req({ message: "600519 现价多少" }));
    await res.text();
    expect(prisma.chatSession.update).not.toHaveBeenCalled();
  });

  it("工具结果进入模型与历史时仍是合法 JSON，且保留 asOf", async () => {
    vi.mocked(executeAgentTool).mockResolvedValueOnce({
      ok: true,
      summary: "基金评估快照已生成",
      data: {
        snapshotId: "snap-1",
        evidenceUrl: "/funds/000001?snapshot=snap-1",
        assessment: { status: "insufficient" },
        suitability: { status: "insufficient_data" },
        asOf: "2026-12-11",
      },
    });
    chatStream
      .mockImplementationOnce(() =>
        (async function* toolRound() {
          yield {
            type: "tool_calls",
            toolCalls: [
              {
                id: "eval-1",
                type: "function",
                function: { name: "evaluate_fund", arguments: '{"code":"000001"}' },
              },
            ],
          };
        })(),
      )
      .mockImplementationOnce(() =>
        (async function* finalRound() {
          yield { type: "delta", content: "已生成评估快照。" };
        })(),
      );

    const res = await POST(req({ message: "评估 000001" }));
    await res.text();

    const toolCall = appendMessage.mock.calls.find((c) => c[1] === "tool");
    expect(toolCall).toBeTruthy();
    const content = String(toolCall?.[2] ?? "");
    const parsed = JSON.parse(content) as {
      data?: { asOf?: string; snapshotId?: string; evidenceUrl?: string };
    };
    expect(parsed.data?.asOf).toBe("2026-12-11");
    expect(parsed.data?.snapshotId).toBe("snap-1");
    expect(parsed.data?.evidenceUrl).toBe("/funds/000001?snapshot=snap-1");
  });
});

describe("批3：结构化摘要卡接线", () => {
  const DECISION_MSG = "600519 该不该买";
  const GOOD_CARD = {
    conclusion: "不建议现在满仓买入",
    fit: "三到五年期限",
    known: ["成本 1500 元"],
    missing: ["组合权重"],
    evidence: ["2026-12-11 收盘 1500 元"],
    alternatives: ["分批建仓"],
    risks: ["需求下滑"],
    invalidatedBy: ["跌破成本 20%"],
    nextSteps: ["补齐仓位"],
  };
  const LONG = "这是一段足够长的分析正文，用来通过最短长度门禁并让模型有东西可提炼。".repeat(4);

  /** 一轮无工具调用即自然结束，正文由参数给出。 */
  function streamOnce(text: string) {
    chatStream.mockImplementationOnce(() =>
      (async function* finalRound() {
        yield { type: "delta", content: text };
      })(),
    );
  }

  it("决策类 ⇒ 发 summary_pending + summary{ok:true}，且两者都排在 done 之前", async () => {
    appendMessage.mockResolvedValue("m-assistant");
    streamOnce(LONG);
    chatJson.mockResolvedValue(GOOD_CARD);

    const text = await (await POST(req({ message: DECISION_MSG }))).text();

    expect(text).toContain("event: summary_pending");
    expect(text).toContain('"ok":true');
    expect(chatJson).toHaveBeenCalledTimes(1);
    const iPending = text.indexOf("event: summary_pending");
    const iSummary = text.indexOf('\nevent: summary\n');
    const iDone = text.indexOf("event: done");
    expect(iPending).toBeGreaterThan(-1);
    expect(iSummary).toBeGreaterThan(iPending);
    expect(iDone).toBeGreaterThan(iSummary);
  });

  it("卡片成功后挂到那条 assistant 消息上（finalMessageId）", async () => {
    appendMessage.mockResolvedValue("m-assistant");
    streamOnce(LONG);
    chatJson.mockResolvedValue(GOOD_CARD);

    await (await POST(req({ message: DECISION_MSG }))).text();

    expect(attachMessageSummary).toHaveBeenCalledTimes(1);
    expect(vi.mocked(attachMessageSummary).mock.calls[0][0]).toBe("m-assistant");
  });

  it("落库失败（appendMessage 解析为 undefined）⇒ 不挂卡片，但也不炸", async () => {
    appendMessage.mockResolvedValue(undefined);
    streamOnce(LONG);
    chatJson.mockResolvedValue(GOOD_CARD);

    const text = await (await POST(req({ message: DECISION_MSG }))).text();

    expect(attachMessageSummary).not.toHaveBeenCalled();
    expect(text).toContain("event: done");
  });

  it("模型返回 null ⇒ summary{ok:false}，done 照常", async () => {
    appendMessage.mockResolvedValue("m-1");
    streamOnce(LONG);
    chatJson.mockResolvedValue(null);

    const text = await (await POST(req({ message: DECISION_MSG }))).text();

    expect(text).toContain('"ok":false');
    expect(text).toContain("event: done");
    expect(attachMessageSummary).not.toHaveBeenCalled();
  });

  it("卡片阶段抛异常 ⇒ 仍有 summary{ok:false} 与 done（绝不吃掉 done）", async () => {
    appendMessage.mockResolvedValue("m-1");
    streamOnce(LONG);
    chatJson.mockRejectedValue(new Error("llm down"));

    const text = await (await POST(req({ message: DECISION_MSG }))).text();

    expect(text).toContain("event: summary");
    expect(text).toContain('"ok":false');
    expect(text).toContain("event: done");
  });

  it("非决策类 ⇒ 无 summary_pending、无 summary，且一次卡片 LLM 都不调", async () => {
    appendMessage.mockResolvedValue("m-1");
    streamOnce("现价 1500 元。");

    const text = await (await POST(req({ message: "600519 现价多少" }))).text();

    expect(text).not.toContain("event: summary_pending");
    expect(text).not.toContain("event: summary");
    expect(chatJson).not.toHaveBeenCalled();
    expect(text).toContain("event: done");
  });

  it("正文过短 ⇒ 卡片走 skipped，一条 summary 都不发", async () => {
    appendMessage.mockResolvedValue("m-1");
    streamOnce("好的。");

    const text = await (await POST(req({ message: DECISION_MSG }))).text();

    expect(text).not.toContain("\nevent: summary\n");
    expect(chatJson).not.toHaveBeenCalled();
    expect(text).toContain("event: done");
  });

  it("工具轮跑满后的强制总结路径也记 finalMessageId（坑 2）", async () => {
    // 每轮都请求工具 ⇒ 永不自然结束，走收尾 tail 分支。
    const toolRound = () =>
      (async function* toolRoundGen() {
        yield {
          type: "tool_calls",
          toolCalls: [
            {
              id: "c-1",
              type: "function",
              function: { name: "get_quote", arguments: '{"type":"stock","code":"600519"}' },
            },
          ],
        };
      })();
    for (let i = 0; i < 4; i += 1) chatStream.mockImplementationOnce(toolRound);
    chatStream.mockImplementationOnce(() =>
      (async function* tailGen() {
        yield { type: "delta", content: LONG };
      })(),
    );
    appendMessage.mockResolvedValue("m-tail");
    chatJson.mockResolvedValue(GOOD_CARD);

    const text = await (await POST(req({ message: DECISION_MSG }))).text();

    expect(text).toContain("event: done");
    expect(attachMessageSummary).toHaveBeenCalledTimes(1);
    expect(vi.mocked(attachMessageSummary).mock.calls[0][0]).toBe("m-tail");
  });

  it("🔁 排除面：组装 LlmMessage 的映射不得 spread（summary 不许进 LLM 历史）", () => {
    // 一旦有人把 `{ role: m.role, content: m.content }` 改写成 `{ ...m }`，
    // summary 会静默进上下文，多烧 token 且模型可能复述卡片。
    const historyBlock = ROUTE_SRC.slice(
      ROUTE_SRC.indexOf("const history = repairToolPairing"),
      ROUTE_SRC.indexOf("// M1：按字符预算裁剪历史"),
    );
    expect(historyBlock).toContain("role: m.role, content: m.content");
    expect(historyBlock).not.toContain("...m");
    expect(historyBlock).not.toContain("summary");
  });
});

describe("P2-2：技能目录单请求单次扫描", () => {
  it("单次 chat 请求只调用一次 loadSkills，loader 与 system prompt 复用同一份清单", async () => {
    const skills = [
      {
        name: "alpha",
        description: "甲技能",
        triggers: ["你好"],
        tools: ["evaluate_fund"],
        dir: "/tmp/alpha",
        bodyChars: 4,
        updatedAt: 0,
        body: "BODY",
      },
    ];
    loadSkills.mockReturnValue(skills);

    const res = await POST(req({ message: "你好" }));
    await res.text();

    expect(loadSkills).toHaveBeenCalledTimes(1);
    expect(createSkillLoader).toHaveBeenCalledTimes(1);
    expect(createSkillLoader.mock.calls[0]?.[0]).toEqual([skills[0]]);
    const args = hoisted.systemPromptArgs[0] as unknown[];
    expect(args[0]).toBe("你好");
    expect(args[2]).toEqual([skills[0]]);
  });

  it("连续两次请求各扫描一次（不跨请求缓存技能清单）", async () => {
    await (await POST(req({ message: "第一问" }))).text();
    await (await POST(req({ message: "第二问" }))).text();
    expect(loadSkills).toHaveBeenCalledTimes(2);
  });
});
