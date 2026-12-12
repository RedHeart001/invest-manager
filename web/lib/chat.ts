// 会话持久化（PLAN M4：ChatSession / ChatMessage，P0 已建表）

import { prisma } from "./prisma";

export type StoredMessage = {
  role: "user" | "assistant" | "tool";
  content: string;
  toolCalls?: unknown; // 原始 tool_calls JSON（assistant）
  toolCallId?: string; // tool 角色对应的服务端工具结果 id
  name?: string; // tool 角色的工具名
  // 批3：结构化摘要卡（派生视图）。坏 JSON 退化为 undefined，不抛。
  summary?: unknown;
  createdAt: string;
};

export async function createSession(title: string): Promise<{ id: string; title: string }> {
  const s = await prisma.chatSession.create({ data: { title: title.slice(0, 60) } });
  return { id: s.id, title: s.title ?? s.id };
}

export async function listSessions(limit = 30): Promise<
  { id: string; title: string; createdAt: string; messageCount: number }[]
> {
  const sessions = await prisma.chatSession.findMany({
    orderBy: { createdAt: "desc" },
    take: limit,
    include: { _count: { select: { messages: true } } },
  });
  return sessions.map((s) => ({
    id: s.id,
    title: s.title ?? "新会话",
    createdAt: s.createdAt.toISOString(),
    messageCount: s._count.messages,
  }));
}

/**
 * 追加消息。返回落库后的消息 id（批3）——摘要卡要挂到具体那条 assistant 消息上。
 * 旧调用点忽略返回值即零影响。
 */
export async function appendMessage(
  sessionId: string,
  role: "user" | "assistant" | "tool",
  content: string,
  extra?: { toolCalls?: unknown; toolCallId?: string; name?: string },
): Promise<string> {
  const row = await prisma.chatMessage.create({
    data: {
      sessionId,
      role,
      content,
      toolCalls: extra?.toolCalls != null ? JSON.stringify(extra.toolCalls) : null,
      toolCallId: extra?.toolCallId ?? null,
      name: extra?.name ?? null,
    },
  });
  return row.id;
}

/**
 * 把摘要卡挂到已落库的消息上（批3）。返回是否写入成功。
 *
 * 失败只记日志不抛：卡片是**派生视图**，正文已经落库，卡片写不进去不影响回答，
 * 也不该让这一轮被标成失败。
 */
export async function attachMessageSummary(
  messageId: string,
  summary: unknown,
): Promise<boolean> {
  if (!messageId || summary == null) return false;
  try {
    await prisma.chatMessage.update({
      where: { id: messageId },
      data: { summaryJson: JSON.stringify(summary) },
    });
    return true;
  } catch (e) {
    console.error(
      `[chat] summaryJson 写入失败：${e instanceof Error ? e.message : e} | id=${messageId}`,
    );
    return false;
  }
}

export async function getMessages(sessionId: string): Promise<StoredMessage[]> {
  // 取**最近** 200 条（代码审查修复）：此前 orderBy asc + take 200 拿到的是最早
  // 200 条，长会话会让 LLM 丢失最新上下文且用户无感知。故倒序取再反转为时间序。
  // CR6-P2-6：改用真实 createdAt 排序（此前用 cuid 主键代理，极端并发下可能错序）。
  const rows = await prisma.chatMessage.findMany({
    where: { sessionId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 200,
  });
  rows.reverse();
  return rows.map((r) => ({
    role: r.role as StoredMessage["role"],
    content: r.content,
    toolCalls: r.toolCalls ? safeJson(r.toolCalls) : undefined,
    toolCallId: r.toolCallId ?? undefined,
    name: r.name ?? undefined,
    // 批3：只给 UI 重放用。**不进 LLM 历史**——`/api/chat` 组装 LlmMessage 时逐字段显式取值，
    // 不 spread（有字面断言测试钉住）。
    summary: r.summaryJson ? safeJson(r.summaryJson) : undefined,
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function deleteSession(id: string): Promise<void> {
  await prisma.chatSession.delete({ where: { id } });
}

function safeJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}
