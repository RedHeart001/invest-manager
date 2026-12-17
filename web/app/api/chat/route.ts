import { NextRequest, NextResponse } from "next/server";

import { LlmNotConfiguredError, type LlmMessage, type LlmToolCall, chatJson, chatStream } from "@/lib/llm";
import { buildSystemPrompt, executeAgentTool, getAgentTools } from "@/lib/gateway";
import { createSkillLoader, loadSkills, skillRouterMode } from "@/lib/skills";
import { appendMessage, attachMessageSummary, createSession, getMessages } from "@/lib/chat";
import { repairToolPairing } from "@/lib/chat-history";
import { startResearch } from "@/lib/research";
import { extractResearchTarget } from "@/lib/research-target";
import { checkRequestOrigin } from "@/lib/request-origin";
import { trimContext } from "@/lib/context-budget";
import { prisma } from "@/lib/prisma";
import { PROFILE_TOOL } from "@/lib/tools";
import { serializeToolResult } from "@/lib/serialize-tool-result";
import { applyExplicitMemory, getInvestorProfile, profileToContext } from "@/lib/investor-profile";
import {
  decisionContextToPrompt,
  extractDecisionContext,
  mergeDecisionContext,
  parseDecisionContext,
  saveDecisionContext,
} from "@/lib/decision-context";
import { buildSummaries, wantedSummaries } from "@/lib/chat-summary";

// 统一 Agent 会话端点（PLAN M4）：SSE 流式输出 + function calling + 会话持久化
// 事件：meta / status（工具状态，R5 透明化）/ delta（正文增量）/ error / done
// P6：工具集与 system prompt 改由 Tool Gateway 提供（内置 + 技能 + MCP）
export const dynamic = "force-dynamic";

const MAX_TOOL_ROUNDS = 4;
const INTENT_RE = /深度分析|深度研究|研报|全面评估/;

export async function POST(req: NextRequest) {
  // CR10-12：POST 是简单请求 ⇒ 外站页面用 `sendBeacon`／`no-cors`＋`text/plain` 装 JSON
  // 就能把这一发打进来（`Request.json()` 不看 Content-Type），而一发＝一次真 LLM 调用，
  // 正文命中 `INTENT_RE` 还会 `startResearch` 起整轮研报。守卫只拦浏览器跨站那一形，
  // 无 Origin/Referer 的本机脚本照旧放行（`request-origin.ts:48`）。
  const blocked = checkRequestOrigin(req);
  if (blocked) {
    return NextResponse.json({ error: blocked }, { status: 403 });
  }
  let body: { sessionId?: string; message?: string };
  try {
    body = (await req.json()) as { sessionId?: string; message?: string };
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }
  // CR5-P3（2026-09-17 review）：入参长度上限——message 直接入库并送 LLM，
  // 无界会让超长输入撑爆上下文与库。
  const message = String(body.message ?? "").trim().slice(0, 4000);
  if (!message) {
    return NextResponse.json({ error: "message is required" }, { status: 400 });
  }

  // 会话：有 id 校验存在，无 id 新建（标题取首句）
  let sessionId = body.sessionId ?? "";
  let existingDecisionContext: ReturnType<typeof parseDecisionContext> = null;
  if (sessionId) {
    const exists = await prisma.chatSession.findUnique({ where: { id: sessionId } });
    if (!exists) sessionId = "";
    else existingDecisionContext = parseDecisionContext(exists.decisionContext ?? null);
  }
  if (!sessionId) {
    const s = await createSession(message);
    sessionId = s.id;
  }
  await appendMessage(sessionId, "user", message);

  // R22 / A6：显式记忆指令由规则识别，直接写入 applied，不增加记忆提取 LLM 调用。
  // 失败只降级为"本轮没记住"，不能阻塞聊天。
  const remembered = await applyExplicitMemory(message, sessionId).catch((e) => {
    console.error(`[chat] 显式档案写入失败：${e instanceof Error ? e.message : e}`);
    return { applied: [], reply: null };
  });
  const profile = await getInvestorProfile();

  // R22 / A7：决策上下文只从用户明确提供的信息抽取；普通行情查询不触发。
  const researchTarget = INTENT_RE.test(message) ? extractResearchTarget(message) : null;
  const extracted = extractDecisionContext(message, existingDecisionContext, {
    ...(researchTarget ?? {}),
    // 档案里已有的期限／风险不再作为缺失项反问用户。
    profile: {
      investmentHorizon: profile.investmentHorizon,
      riskTolerance: profile.riskTolerance,
      maxDrawdownPct: profile.maxDrawdownPct,
    },
  });
  const decisionContext = mergeDecisionContext(existingDecisionContext, extracted);
  if (decisionContext) {
    if (profile.version) decisionContext.profileVersion = profile.version;
    await saveDecisionContext(sessionId, decisionContext);
  }
  const contextPrompt = [profileToContext(profile), decisionContextToPrompt(decisionContext)]
    .filter(Boolean)
    .join("\n\n");

  const encoder = new TextEncoder();
  const sid = sessionId;

  const stream = new ReadableStream({
    async start(controller) {
      // 代码审查修复：客户端断连（req.signal abort）后 controller 已失效，
      // 此时再 enqueue/close 会抛二次异常并逃出 catch → 未处理异常。
      // 用 closed 标志把收尾路径变成幂等且不抛错的。
      let closed = false;
      const send = (event: string, data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          closed = true; // 客户端已断开：静默停止推送
        }
      };
      try {
        if (remembered.reply) send("remember", { text: remembered.reply, applied: remembered.applied });
        // P6：技能路由（SKILL_ROUTER 分档，R22/A9 默认 hybrid）
        // - keyword：原行为（触发词命中注入）
        // - llm：正文不注入；每请求一个 load_skill 加载器
        // - hybrid（默认）：高置信触发词直接注入正文，长尾仍由模型 load_skill
        const mode = skillRouterMode();
        // P2-2（2026-12-17）：每请求只扫描一次技能目录，loader 与 system prompt 复用同一份实时清单。
        const all = loadSkills();
        const loader = createSkillLoader(all);
        const sys = buildSystemPrompt(message, contextPrompt, all);
        // 工具集：内置（名字不变）+ 受限档案工具 + 已连接的 MCP + load_skill（keyword 档不注册）
        const tools = [
          ...(await getAgentTools()),
          PROFILE_TOOL,
          ...(mode !== "keyword" && loader.def ? [loader.def] : []),
        ];
        // A3：关键词路径已经处理了本轮深度研究时，不再向模型开放 deep_research，
        // 保证一次请求只有一个触发 owner。名称请求仍可先 search_products 再启动研究。
        const researchHandled = Boolean(researchTarget);
        const visibleTools = researchHandled
          ? tools.filter((t) => t.function.name !== "deep_research")
          : tools;
        send("meta", { sessionId: sid, skills: sys.activeSkills, toolCount: visibleTools.length });

        // 意图升档（PLAN M4/M5：关键词规则命中 → 真实触发 L2 深度研究）
        if (researchTarget) {
          const { code, type } = researchTarget;
          try {
            const result = await startResearch(type, code, undefined, sid);
            if (result.status === "done") {
              send("task", {
                kind: "research",
                status: "done",
                code,
                text: `深度研究：${code} 今日研报已完成（评级：${result.report.rating}）`,
              });
            } else if (result.status === "running") {
              send("task", {
                kind: "research",
                status: "running",
                code,
                text: `深度研究已启动（${code}，约 2~5 分钟），完成后在此会话推送`,
              });
            } else {
              send("task", {
                kind: "research",
                status: "failed",
                code,
                text: `深度研究未启动：${result.reason ?? "未知原因"}`,
              });
            }
          } catch (e) {
            send("task", {
              kind: "research",
              status: "failed",
              code,
              text: `深度研究启动失败：${e instanceof Error ? e.message : "unknown"}`,
            });
          }
        }

        // 组装 LLM 消息（系统提示 + 历史 + 本轮用户消息）
        // CR-01（本轮 code review）：历史条目可能因"取最近 200 条"窗口切割、
        // 或 safeAppend 单条失败而出现**孤立 tool 消息 / tool_calls 无回应**，
        // OpenAI 兼容端点会一律 400 且该会话此后不可用。故先做配对修复。
        const history = repairToolPairing(await getMessages(sid));
        const messages: LlmMessage[] = [
          { role: "system", content: sys.prompt },
          ...history.map((m): LlmMessage => {
            if (m.role === "assistant" && m.toolCalls) {
              return {
                role: "assistant",
                content: m.content || null,
                tool_calls: m.toolCalls as LlmToolCall[],
              };
            }
            if (m.role === "tool") {
              // 修复后仍走到这里的 tool 消息必带 toolCallId（否则已被丢弃）；
              // 兜底不再写常量 "call"（那会与 assistant 声明的 id 不匹配 → 400）。
              return { role: "tool", content: m.content, tool_call_id: m.toolCallId ?? "", name: m.name };
            }
            return { role: m.role, content: m.content };
          }),
        ];

        // M1：按字符预算裁剪历史（防长会话撑爆 LLM 上下文）
        // 注意：裁剪在**每轮工具循环内**执行（见下），此处不再预先计算一次性快照

        let lastToolCalls: LlmToolCall[] | undefined;
        let finishedByNatural = false; // CR4（P2-1）：自然结束（某轮无工具调用）与否
        // 批3：跨轮累加用户实际看到的正文（客户端把全部轮次 delta 拼进同一个气泡，
        // 见 ChatUI 的 assistantStarted），摘要卡要提炼这整段而不是最后一轮。
        const answerStartedAt = Date.now();
        let answerText = "";
        // 摘要卡要挂到**那条 assistant 消息**上，故记录它的 id；两个产出点都要记（见下）。
        let finalMessageId: string | null = null;

        // 持久化容错：单条消息写库失败不阻塞对话主流程（R10），但记录诊断
        const safeAppend = async (
          role: "user" | "assistant" | "tool",
          content: string,
          extra?: { toolCalls?: unknown; toolCallId?: string; name?: string },
        ): Promise<string | null> => {
          try {
            return await appendMessage(sid, role, content, extra);
          } catch (e) {
            const sessionExists = await prisma.chatSession.findUnique({
              where: { id: sid },
              select: { id: true },
            });
            console.error(
              `[chat] appendMessage(${role}) failed: ${e instanceof Error ? e.message.slice(0, 120) : e} | sid=${sid} sessionExists=${Boolean(sessionExists)}`,
            );
            // B3：持久化失败对用户可感知（前端显示"该条可能未保存"），不再静默
            send("warn", { message: "消息保存失败（本条可能不会在历史中出现）", role });
            return null;
          }
        };

        let dataRounds = 0;
        let skillOnlyRounds = 0;
        // A3：load_skill 不占数据工具轮次；但连续两轮只加载技能会空转，
        // 第二轮后强制进入无 tools 总结，保证复杂技能仍能取完数据。
        const MAX_SKILL_ONLY_ROUNDS = 1;
        while (dataRounds < MAX_TOOL_ROUNDS) {
          if (process.env.LLM_DEBUG === "1")
            console.log(`[chat] round data=${dataRounds} skillOnly=${skillOnlyRounds}`);
          let roundText = "";
          const toolCallsThisRound: LlmToolCall[] = [];

          // 修复（2026-09-13 code review）：必须在**每轮**重新裁剪——
          // 此前只在循环外算一次，超预算时 trimContext 返回新数组，
          // 之后 push 进 messages 的工具结果不会出现在发给 LLM 的数组里
          // → 模型看不到工具输出，多轮 function calling 静默失效。
          for await (const chunk of chatStream({
            messages: trimContext(messages),
            tools: visibleTools,
            signal: req.signal,
          })) {
            if (chunk.type === "delta") {
              roundText += chunk.content;
              answerText += chunk.content;
              send("delta", { content: chunk.content });
            } else if (chunk.type === "tool_calls") {
              toolCallsThisRound.push(...chunk.toolCalls);
            }
          }

          if (toolCallsThisRound.length === 0) {
            // CR4（P2-2）：最终答案只在此处落库一次——此前循环结束又 write
            // 历轮累加的 assistantText，导致中间轮文本在 DB 存两遍。此处
            // 无工具调用，整段 roundText 即最终回答。
            finalMessageId = await safeAppend("assistant", roundText);
            finishedByNatural = true;
            if (process.env.LLM_DEBUG === "1")
              console.log(`[chat] round data=${dataRounds} finished (no tool calls), textLen=${roundText.length}`);
            break;
          }
          if (process.env.LLM_DEBUG === "1")
            console.log(`[chat] round data=${dataRounds} requested ${toolCallsThisRound.length} tool(s)`);

          // 模型请求工具：记录 assistant 消息 → 逐个执行 → 追加 tool 消息 → 继续下一轮
          lastToolCalls = toolCallsThisRound;
          messages.push({
            role: "assistant",
            content: roundText || null,
            tool_calls: toolCallsThisRound,
          });
          await safeAppend("assistant", roundText, { toolCalls: toolCallsThisRound });

          const dataCalls = toolCallsThisRound.filter((tc) => tc.function.name !== "load_skill");
          if (dataCalls.length === 0) skillOnlyRounds += 1;
          else dataRounds += 1;

          for (const tc of toolCallsThisRound) {
            let args: Record<string, unknown> = {};
            try {
              args = JSON.parse(tc.function.arguments || "{}") as Record<string, unknown>;
            } catch {
              args = {};
            }
            send("status", { name: tc.function.name, args });
            // load_skill 是每请求闭包（带"已加载数"状态），不进统一执行器
            const result =
              tc.function.name === "load_skill"
                ? loader.run(String((args as { name?: unknown }).name ?? ""))
                : await executeAgentTool(tc.function.name, args, { sessionId: sid });
            send("tool_result", {
              name: tc.function.name,
              ok: result.ok,
              summary: result.summary,
            });
            // A2：结构化序列化替代裸 slice；超长仍是合法 JSON，风险／缺口／来源优先保留。
            const toolContent = serializeToolResult(tc.function.name, result);
            messages.push({
              role: "tool",
              content: toolContent,
              tool_call_id: tc.id,
              name: tc.function.name,
            });
            await safeAppend("tool", toolContent, {
              toolCallId: tc.id,
              name: tc.function.name,
            });
          }

          if (dataCalls.length === 0 && skillOnlyRounds > MAX_SKILL_ONLY_ROUNDS) {
            if (process.env.LLM_DEBUG === "1")
              console.log("[chat] skill-only rounds exhausted, forcing summary");
            break;
          }
        }

        // CR4（P2-1）：工具循环跑满 MAX_TOOL_ROUNDS 仍以工具调用结束时，最后一轮
        // 工具结果从未发给 LLM 总结 → 用户看到工具都跑了却没有最终回答。追加一次
        // 不带 tools 的收尾调用，强制模型基于已有结果作答。
        if (!finishedByNatural && lastToolCalls && lastToolCalls.length > 0) {
          if (process.env.LLM_DEBUG === "1")
            console.log("[chat] tool rounds exhausted, running final summary call");
          let tail = "";
          for await (const chunk of chatStream({
            messages: trimContext(messages),
            signal: req.signal,
          })) {
            if (chunk.type === "delta") {
              tail += chunk.content;
              answerText += chunk.content;
              send("delta", { content: chunk.content });
            }
          }
          // 批3 坑 2：这是 `finalMessageId` 的第二个产出点。漏掉这里，
          // 「工具轮跑满后强制总结」的长回答就永远拿不到摘要卡——而那正是最需要它的一类。
          if (tail.trim()) {
            finalMessageId = await safeAppend("assistant", tail);
          } else {
            send("warn", { message: "已达工具调用上限且未生成最终回答，部分结果可能不完整" });
          }
        }
        // 批3（R22 §4.3.2）：结构化摘要卡。顺序硬约束 ——
        // `summary_pending` → `summary` → `done`；`done` 之后客户端就退出事件循环。
        // 整段包在自己的 try/catch 里：卡片是增强项，任何异常都不得吃掉 `done`。
        if (wantedSummaries(message).length > 0 && answerText.trim()) {
          try {
            send("summary_pending", { kinds: wantedSummaries(message) });
            const cardStarted = Date.now();
            const outcomes = await buildSummaries({
              message,
              answer: answerText,
              ctx: decisionContext,
              elapsedMs: cardStarted - answerStartedAt,
              chat: chatJson,
              signal: req.signal,
            });
            for (const o of outcomes) {
              if (o.status === "skipped") continue; // 没打算出卡：静默，不打扰
              if (o.status === "ok") {
                send("summary", {
                  ok: true,
                  kind: o.kind,
                  summary: o.summary,
                  tookMs: Date.now() - cardStarted,
                });
                // 坑 1：`finalMessageId` 可能为 null（落库失败）或 undefined（测试替身）。
                if (finalMessageId) await attachMessageSummary(finalMessageId, o.summary);
              } else {
                // 失败必须上屏，不假装成功（R16）；正文照旧完整，不阻断 done。
                send("summary", { ok: false, kind: o.kind, reason: o.reason });
              }
            }
          } catch (e) {
            console.error(
              `[chat] summary card failed: ${e instanceof Error ? e.message : String(e)}`,
            );
            send("summary", { ok: false, kind: "decision", reason: "摘要卡生成异常" });
          }
        }
        // 实际激活的技能：keyword 档在 meta 已汇报；llm/hybrid 档由 loader 在此汇报
        send("done", { sessionId: sid, skills: mode === "keyword" ? sys.activeSkills : loader.loaded() });
      } catch (e) {
        // undici 把 DNS/连接/TLS 等原因放在 Error.cause；只取白名单式错误码，
        // 不打印请求头、LLM 正文或完整 cause（其中可能含地址等敏感诊断）。
        const causeCode =
          e instanceof Error && typeof e.cause === "object" && e.cause !== null &&
          "code" in e.cause && typeof e.cause.code === "string"
            ? e.cause.code.slice(0, 80)
            : undefined;
        console.error(
          `[chat] route error: ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}` +
            (causeCode ? ` causeCode=${causeCode}` : ""),
        );
        if (e instanceof LlmNotConfiguredError) {
          send("error", {
            code: "llm_not_configured",
            message:
              "LLM 未配置：请在 web/.env 设置 LLM_BASE_URL / LLM_API_KEY / LLM_MODEL（DeepSeek/GLM 等 OpenAI 兼容端点），保存后重启 dev server 生效。会话与消息已保存。",
          });
        } else {
          send("error", {
            message: e instanceof Error ? e.message : "chat failed",
            ...(causeCode ? { causeCode } : {}),
          });
        }
      } finally {
        if (!closed) {
          closed = true;
          try {
            controller.close();
          } catch {
            // 客户端已断开导致的关闭异常：忽略
          }
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
