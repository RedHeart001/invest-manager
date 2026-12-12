// 批3：`appendMessage` 返回 id、`attachMessageSummary` 失败不抛、`getMessages` 透出 summary。
import { beforeEach, describe, expect, it, vi } from "vitest";

const create = vi.fn();
const update = vi.fn();
const findMany = vi.fn();

vi.mock("./prisma", () => ({
  prisma: {
    chatMessage: {
      create: (...a: unknown[]) => create(...a),
      update: (...a: unknown[]) => update(...a),
      findMany: (...a: unknown[]) => findMany(...a),
    },
  },
}));

import { appendMessage, attachMessageSummary, getMessages } from "./chat";

beforeEach(() => {
  create.mockReset();
  update.mockReset();
  findMany.mockReset();
  create.mockResolvedValue({ id: "m-1" });
  update.mockResolvedValue({});
  findMany.mockResolvedValue([]);
});

describe("appendMessage 返回消息 id（批3）", () => {
  it("成功时返回落库 id——摘要卡要挂到这条消息上", async () => {
    await expect(appendMessage("s-1", "assistant", "正文")).resolves.toBe("m-1");
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("失败时抛（调用方 safeAppend 已有兜底），不静默返回假 id", async () => {
    create.mockRejectedValue(new Error("db down"));
    await expect(appendMessage("s-1", "assistant", "正文")).rejects.toThrow("db down");
  });
});

describe("attachMessageSummary（批3）", () => {
  it("写入成功返回 true，且 JSON 化后落库", async () => {
    const summary = { v: 1, kind: "decision", asOf: "2026-12-12T10:00:00.000Z", card: { conclusion: "x" } };
    await expect(attachMessageSummary("m-1", summary)).resolves.toBe(true);
    const arg = update.mock.calls[0][0] as { where: { id: string }; data: { summaryJson: string } };
    expect(arg.where.id).toBe("m-1");
    expect(JSON.parse(arg.data.summaryJson)).toEqual(summary);
  });

  it("写库失败返回 false 且不抛——卡片是派生视图，不能把这一轮带回失败", async () => {
    update.mockRejectedValue(new Error("locked"));
    await expect(attachMessageSummary("m-1", { v: 1, kind: "decision" })).resolves.toBe(false);
  });

  it("空 id / 空 summary 直接 false，不打库", async () => {
    await expect(attachMessageSummary("", { v: 1 })).resolves.toBe(false);
    await expect(attachMessageSummary("m-1", null)).resolves.toBe(false);
    expect(update).not.toHaveBeenCalled();
  });
});

describe("getMessages 透出 summary（重放用）", () => {
  const row = (over: Record<string, unknown> = {}) => ({
    role: "assistant",
    content: "正文",
    toolCalls: null,
    toolCallId: null,
    name: null,
    summaryJson: null,
    createdAt: new Date("2026-12-12T10:00:00.000Z"),
    ...over,
  });

  it("summaryJson 为空 ⇒ summary undefined（不返回 null）", async () => {
    findMany.mockResolvedValue([row()]);
    const [m] = await getMessages("s-1");
    expect(m.summary).toBeUndefined();
  });

  it("坏 JSON ⇒ summary undefined，不抛", async () => {
    findMany.mockResolvedValue([row({ summaryJson: "{broken" })]);
    const [m] = await getMessages("s-1");
    expect(m.summary).toBeUndefined();
  });

  it("合法 JSON ⇒ 原样解析出来", async () => {
    const summary = { v: 1, kind: "decision", asOf: "", card: { conclusion: "x" } };
    findMany.mockResolvedValue([row({ summaryJson: JSON.stringify(summary) })]);
    const [m] = await getMessages("s-1");
    expect(m.summary).toEqual(summary);
  });
});
