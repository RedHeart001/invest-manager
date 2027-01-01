// @vitest-environment jsdom

// WP4：聊天会话列表／历史／删除的加载与失败反馈。
// 关键竞态用可控 Promise 验证，不做源码字符串断言。

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react-markdown", () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("remark-gfm", () => ({ default: () => undefined }));

import ChatUI from "./ChatUI";

type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void };

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

function response(body: unknown, ok = true, status = ok ? 200 : 500): Response {
  return { ok, status, statusText: ok ? "OK" : "Error", json: async () => body } as Response;
}

type StreamControl = {
  response: Response;
  push: (chunk: string) => void;
  close: () => void;
  signal: AbortSignal | undefined;
};

// CR10-54：可控 SSE reader。push 按块喂入，abort 时让 pending read 以 AbortError 拒绝。
function controlledStream(init?: RequestInit): StreamControl {
  const encoder = new TextEncoder();
  let closed = false;
  let pending: {
    resolve: (r: ReadableStreamReadResult<Uint8Array>) => void;
    reject: (e: unknown) => void;
  } | null = null;
  const queue: Uint8Array[] = [];
  const signal = init?.signal ?? undefined;

  const settleClose = () => {
    if (pending) {
      const p = pending;
      pending = null;
      p.resolve({ value: undefined, done: true });
    }
  };
  const onAbort = () => {
    if (pending) {
      const p = pending;
      pending = null;
      p.reject(Object.assign(new Error("Aborted"), { name: "AbortError" }));
    }
  };
  if (signal) {
    if (signal.aborted) onAbort();
    else signal.addEventListener("abort", onAbort, { once: true });
  }

  const reader = {
    read: () => {
      if (queue.length) {
        return Promise.resolve({ value: queue.shift()!, done: false });
      }
      if (closed) {
        return Promise.resolve({ value: undefined, done: true });
      }
      return new Promise<ReadableStreamReadResult<Uint8Array>>((resolve, reject) => {
        pending = { resolve, reject };
      });
    },
    cancel: () => {
      closed = true;
      settleClose();
    },
  };

  return {
    response: { ok: true, status: 200, body: { getReader: () => reader } } as unknown as Response,
    push: (chunk: string) => {
      const value = encoder.encode(chunk);
      if (pending) {
        const p = pending;
        pending = null;
        p.resolve({ value, done: false });
      } else {
        queue.push(value);
      }
    },
    close: () => {
      closed = true;
      settleClose();
    },
    signal,
  };
}

const sessions = [
  { id: "s1", title: "会话一", messageCount: 2 },
  { id: "s2", title: "会话二", messageCount: 1 },
];

class EventSourceMock {
  static instances: EventSourceMock[] = [];
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  listeners = new Map<string, ((ev: MessageEvent) => void)[]>();
  constructor(public url: string) { EventSourceMock.instances.push(this); }
  addEventListener(type: string, cb: (ev: MessageEvent) => void) {
    const list = this.listeners.get(type) ?? [];
    list.push(cb);
    this.listeners.set(type, list);
  }
  emit(type: string, data: unknown) {
    const ev = { data: JSON.stringify(data) } as MessageEvent;
    for (const cb of this.listeners.get(type) ?? []) cb(ev);
  }
  close() { this.closed = true; }
}

beforeEach(() => {
  EventSourceMock.instances = [];
  vi.stubGlobal("EventSource", EventSourceMock);
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("ChatUI 加载与失败反馈（WP4）", () => {
  it("会话列表初次加载显示 loading，成功后显示列表", async () => {
    const first = deferred<Response>();
    vi.stubGlobal("fetch", vi.fn(() => first.promise));

    render(<ChatUI />);
    expect(screen.getByText("会话加载中…")).toBeTruthy();

    await act(async () => {
      first.resolve(response({ sessions }));
    });

    expect(screen.getByTitle("会话一")).toBeTruthy();
    expect(screen.queryByText("会话加载中…")).toBeNull();
  });

  it("会话列表失败显示错误与重试，重试成功后恢复", async () => {
    let calls = 0;
    vi.stubGlobal("fetch", vi.fn(async () => {
      calls += 1;
      return calls === 1 ? response({ error: "boom" }, false, 500) : response({ sessions });
    }));

    render(<ChatUI />);
    expect(await screen.findByText("会话列表加载失败（500）")).toBeTruthy();

    fireEvent.click(screen.getByText("重试"));
    expect(await screen.findByTitle("会话一")).toBeTruthy();
  });

  it("成功但无会话显示空态，不把空列表说成加载失败", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => response({ sessions: [] })));
    render(<ChatUI />);
    expect(await screen.findByText("暂无历史会话")).toBeTruthy();
    expect(screen.queryByText(/加载失败/)).toBeNull();
  });

  it("历史会话加载期间显示 pending，且不显示空态提示", async () => {
    const history = deferred<Response>();
    vi.stubGlobal("fetch", vi.fn((url: string) => {
      if (url === "/api/chat/sessions") return Promise.resolve(response({ sessions }));
      return history.promise;
    }));

    render(<ChatUI />);
    fireEvent.click(await screen.findByTitle("会话一"));

    expect(screen.getByText("加载会话…")).toBeTruthy();
    expect(screen.queryByText("试试问我：")).toBeNull();
    expect((screen.getByPlaceholderText("正在加载会话…") as HTMLInputElement).disabled).toBe(true);

    await act(async () => {
      history.resolve(response({ messages: [
        { role: "user", content: "旧问题" },
        { role: "assistant", content: "旧回答" },
      ] }));
    });

    expect(screen.getByText("旧回答")).toBeTruthy();
    expect(screen.queryByText("加载会话…")).toBeNull();
  });

  it("A→B 快速切换：A 的迟到响应不得覆盖 B", async () => {
    const a = deferred<Response>();
    const b = deferred<Response>();
    vi.stubGlobal("fetch", vi.fn((url: string) => {
      if (url === "/api/chat/sessions") return Promise.resolve(response({ sessions }));
      if (url === "/api/chat/sessions/s1") return a.promise;
      return b.promise;
    }));

    render(<ChatUI />);
    fireEvent.click(await screen.findByTitle("会话一"));
    fireEvent.click(screen.getByTitle("会话二"));

    await act(async () => {
      b.resolve(response({ messages: [{ role: "assistant", content: "B 的回答" }] }));
    });
    expect(screen.getByText("B 的回答")).toBeTruthy();

    await act(async () => {
      a.resolve(response({ messages: [{ role: "assistant", content: "A 的回答" }] }));
    });
    expect(screen.queryByText("A 的回答")).toBeNull();
    expect(screen.getByText("B 的回答")).toBeTruthy();
  });

  it("新会话会作废在途历史请求（旧响应不落到新会话）", async () => {
    const a = deferred<Response>();
    vi.stubGlobal("fetch", vi.fn((url: string) => {
      if (url === "/api/chat/sessions") return Promise.resolve(response({ sessions }));
      return a.promise;
    }));

    render(<ChatUI />);
    fireEvent.click(await screen.findByTitle("会话一"));
    fireEvent.click(screen.getByText("+ 新会话"));

    await act(async () => {
      a.resolve(response({ messages: [{ role: "assistant", content: "A 的回答" }] }));
    });

    expect(screen.queryByText("A 的回答")).toBeNull();
    expect(screen.getByText("试试问我：")).toBeTruthy();
  });

  it("历史加载失败显示错误与重试，不冒充空会话", async () => {
    let historyCalls = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url === "/api/chat/sessions") return response({ sessions });
      historyCalls += 1;
      return historyCalls === 1
        ? response({ error: "boom" }, false, 500)
        : response({ messages: [{ role: "assistant", content: "重试后的回答" }] });
    }));

    render(<ChatUI />);
    fireEvent.click(await screen.findByTitle("会话一"));
    expect(await screen.findByText("加载会话失败（500）")).toBeTruthy();
    expect(screen.queryByText("试试问我：")).toBeNull();

    fireEvent.click(screen.getByText("重试"));
    expect(await screen.findByText("重试后的回答")).toBeTruthy();
  });

  it("删除会话：逐条 pending、失败可见且不把该项当已删除", async () => {
    const del = deferred<Response>();
    vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
      if (url === "/api/chat/sessions") return Promise.resolve(response({ sessions }));
      if (init?.method === "DELETE") return del.promise;
      return Promise.resolve(response({ messages: [] }));
    }));

    render(<ChatUI />);
    await screen.findByTitle("会话一");
    fireEvent.click(screen.getAllByTitle("删除会话")[0]);

    const pending = screen.getByText("…");
    expect(pending).toBeTruthy();
    expect((screen.getAllByTitle("删除会话")[0] as HTMLButtonElement).disabled).toBe(true);

    await act(async () => {
      del.resolve(response({ error: "boom" }, false, 500));
    });

    expect(screen.getByText("删除会话失败（500）")).toBeTruthy();
    expect(screen.getByTitle("会话一")).toBeTruthy();
    expect(screen.queryByText("…")).toBeNull();
  });

  it("删除当前会话成功后清空对话并刷新列表", async () => {
    let sessionFetches = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/chat/sessions") {
        sessionFetches += 1;
        return response({ sessions: sessionFetches === 1 ? sessions : [] });
      }
      if (init?.method === "DELETE") return response({ ok: true });
      return response({ messages: [{ role: "assistant", content: "将被删除的回答" }] });
    }));

    render(<ChatUI />);
    fireEvent.click(await screen.findByTitle("会话一"));
    expect(await screen.findByText("将被删除的回答")).toBeTruthy();

    fireEvent.click(screen.getAllByTitle("删除会话")[0]);

    expect(await screen.findByText("暂无历史会话")).toBeTruthy();
    expect(screen.queryByText("将被删除的回答")).toBeNull();
    expect(screen.getByText("试试问我：")).toBeTruthy();
  });

  it("卸载时取消在途历史请求", async () => {
    let historySignal: AbortSignal | undefined;
    vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
      if (url === "/api/chat/sessions") return Promise.resolve(response({ sessions }));
      historySignal = init?.signal ?? undefined;
      return new Promise<Response>(() => {});
    }));

    const view = render(<ChatUI />);
    fireEvent.click(await screen.findByTitle("会话一"));
    expect(historySignal?.aborted).toBe(false);

    view.unmount();
    expect(historySignal?.aborted).toBe(true);
  });

  it("A 流式返回中切到 B：旧流被取消，迟到事件不得写入 B", async () => {
    let stream: StreamControl | undefined;
    vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
      if (url === "/api/chat/sessions") return Promise.resolve(response({ sessions }));
      if (url === "/api/chat/sessions/s1") {
        return Promise.resolve(response({ messages: [{ role: "assistant", content: "A 的历史" }] }));
      }
      if (url === "/api/chat/sessions/s2") {
        return Promise.resolve(response({ messages: [{ role: "assistant", content: "B 的回答" }] }));
      }
      stream = controlledStream(init);
      return Promise.resolve(stream.response);
    }));

    render(<ChatUI />);
    fireEvent.click(await screen.findByTitle("会话一"));
    expect(await screen.findByText("A 的历史")).toBeTruthy();

    fireEvent.change(screen.getByPlaceholderText("输入问题…（Enter 发送）"), {
      target: { value: "A 的问题" },
    });
    fireEvent.click(screen.getByText("发送"));
    await act(async () => { await Promise.resolve(); });

    await act(async () => {
      stream!.push('event: meta\ndata: {"sessionId":"s1"}\n\n');
      stream!.push('event: delta\ndata: {"content":"A 的回答片段"}\n\n');
    });
    expect(screen.getByText("A 的回答片段")).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByTitle("会话二"));
      await Promise.resolve();
    });
    expect(await screen.findByText("B 的回答")).toBeTruthy();
    expect(screen.queryByText("A 的回答片段")).toBeNull();
    expect(stream?.signal?.aborted).toBe(true);

    // 服务端可能仍发出迟到事件；流序号守卫必须丢弃，不能污染 B。
    await act(async () => {
      stream!.push('event: delta\ndata: {"content":"迟到的 A 片段"}\n\n');
      stream!.push('event: status\ndata: {"name":"get_quote"}\n\n');
      stream!.push('event: done\ndata: {}\n\n');
    });

    expect(screen.queryByText("迟到的 A 片段")).toBeNull();
    expect(screen.queryByText(/正在调用/)).toBeNull();
    expect(screen.getByText("B 的回答")).toBeTruthy();
    expect(
      (screen.getByPlaceholderText("输入问题…（Enter 发送）") as HTMLInputElement).disabled,
    ).toBe(false);
  });

  it("删除流式中的当前会话：清空界面并取消旧流，迟到事件不再出现", async () => {
    let stream: StreamControl | undefined;
    let sessionFetches = 0;
    vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
      if (url === "/api/chat/sessions") {
        sessionFetches += 1;
        return Promise.resolve(response({ sessions: sessionFetches === 1 ? sessions : [] }));
      }
      if (url === "/api/chat/sessions/s1") {
        return Promise.resolve(response({ messages: [{ role: "assistant", content: "旧历史" }] }));
      }
      if (init?.method === "DELETE") return Promise.resolve(response({ ok: true }));
      stream = controlledStream(init);
      return Promise.resolve(stream.response);
    }));

    render(<ChatUI />);
    fireEvent.click(await screen.findByTitle("会话一"));
    expect(await screen.findByText("旧历史")).toBeTruthy();

    fireEvent.change(screen.getByPlaceholderText("输入问题…（Enter 发送）"), {
      target: { value: "流式中的问题" },
    });
    fireEvent.click(screen.getByText("发送"));
    await act(async () => { await Promise.resolve(); });

    await act(async () => {
      stream!.push('event: meta\ndata: {"sessionId":"s1"}\n\n');
      stream!.push('event: delta\ndata: {"content":"流式中的回答"}\n\n');
    });
    expect(screen.getByText("流式中的回答")).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getAllByTitle("删除会话")[0]);
      await Promise.resolve();
    });

    expect(await screen.findByText("暂无历史会话")).toBeTruthy();
    expect(screen.queryByText("流式中的回答")).toBeNull();
    expect(screen.getByText("试试问我：")).toBeTruthy();
    expect(stream?.signal?.aborted).toBe(true);
    expect(
      (screen.getByPlaceholderText("输入问题…（Enter 发送）") as HTMLInputElement).disabled,
    ).toBe(false);

    await act(async () => {
      stream!.push('event: delta\ndata: {"content":"迟到的流式片段"}\n\n');
    });
    expect(screen.queryByText("迟到的流式片段")).toBeNull();
  });
});

describe("R22 / A5：任务状态、完成卡片与记忆提示", () => {
  function stubChatFetch() {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url === "/api/chat/sessions") return response({ sessions });
      if (url === "/api/chat/sessions/s1") {
        return response({ messages: [{ role: "assistant", content: "旧历史" }] });
      }
      return response({ messages: [] });
    }));
  }

  async function openSessionOne() {
    render(<ChatUI />);
    fireEvent.click(await screen.findByTitle("会话一"));
    expect(await screen.findByText("旧历史")).toBeTruthy();
    return EventSourceMock.instances[0];
  }

  it("研报完成卡片带主要多方、空方依据与关键风险／缺口", async () => {
    stubChatFetch();
    const es = await openSessionOne();

    await act(async () => {
      es.emit("research", {
        type: "stock",
        code: "600519",
        rating: "中性",
        summary: "估值合理，等待需求验证",
        bull: "高端酒需求韧性仍在",
        bear: "渠道库存上升",
        risk: "季报低于预期",
        asOf: "2026-12-10",
        sessionIds: ["s1"],
      });
    });

    expect(screen.getByText(/主要多方依据：高端酒需求韧性仍在/)).toBeTruthy();
    expect(screen.getByText(/主要空方依据：渠道库存上升/)).toBeTruthy();
    expect(screen.getByText(/关键风险／缺口：季报低于预期/)).toBeTruthy();
    expect(screen.getByText(/截至 2026-12-10/)).toBeTruthy();
    expect(screen.getAllByText(/深度研究报告已完成/)).toHaveLength(1);
  });

  it("只认领当前会话的完成推送", async () => {
    stubChatFetch();
    const es = await openSessionOne();

    await act(async () => {
      es.emit("research", {
        type: "stock",
        code: "600519",
        rating: "中性",
        summary: "别的会话",
        sessionIds: ["s2"],
      });
    });
    expect(screen.queryByText(/别的会话/)).toBeNull();
    expect(screen.queryByText(/深度研究报告已完成/)).toBeNull();
  });

  it("同一研究启动状态只显示一次，完成后替换而不是叠加", async () => {
    let stream: StreamControl | undefined;
    vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
      if (url === "/api/chat/sessions") return Promise.resolve(response({ sessions }));
      if (url === "/api/chat/sessions/s1") {
        return Promise.resolve(response({ messages: [{ role: "assistant", content: "旧历史" }] }));
      }
      stream = controlledStream(init);
      return Promise.resolve(stream.response);
    }));

    render(<ChatUI />);
    fireEvent.click(await screen.findByTitle("会话一"));
    expect(await screen.findByText("旧历史")).toBeTruthy();

    fireEvent.change(screen.getByPlaceholderText("输入问题…（Enter 发送）"), {
      target: { value: "深度分析 600519" },
    });
    fireEvent.click(screen.getByText("发送"));
    await act(async () => { await Promise.resolve(); });

    await act(async () => {
      stream!.push(
        'event: task\ndata: {"kind":"research","status":"running","code":"600519","text":"深度研究已启动（600519，约 2~5 分钟），完成后在此会话推送"}\n\n',
      );
    });
    expect(screen.getAllByText(/深度研究已启动/)).toHaveLength(1);

    await act(async () => {
      stream!.push(
        'event: task\ndata: {"kind":"research","status":"done","code":"600519","text":"深度研究：600519 今日研报已完成"}\n\n',
      );
    });
    expect(screen.queryByText(/深度研究已启动/)).toBeNull();
    expect(screen.getAllByText(/今日研报已完成/)).toHaveLength(1);
  });

  it("档案写入显示一次记忆提示", async () => {
    let stream: StreamControl | undefined;
    vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
      if (url === "/api/chat/sessions") return Promise.resolve(response({ sessions }));
      if (url === "/api/chat/sessions/s1") {
        return Promise.resolve(response({ messages: [{ role: "assistant", content: "旧历史" }] }));
      }
      stream = controlledStream(init);
      return Promise.resolve(stream.response);
    }));

    render(<ChatUI />);
    fireEvent.click(await screen.findByTitle("会话一"));
    expect(await screen.findByText("旧历史")).toBeTruthy();

    fireEvent.change(screen.getByPlaceholderText("输入问题…（Enter 发送）"), {
      target: { value: "以后回答简洁一点" },
    });
    fireEvent.click(screen.getByText("发送"));
    await act(async () => { await Promise.resolve(); });

    await act(async () => {
      stream!.push(
        'event: remember\ndata: {"text":"已记住：简洁回答","applied":["responseVerbosity"]}\n\n',
      );
    });
    expect(screen.getByText(/已记住：简洁回答/)).toBeTruthy();
    expect(screen.getAllByText(/已记住：简洁回答/)).toHaveLength(1);
  });
});

describe("批3：结构化摘要卡", () => {
  const CARD = {
    conclusion: "不建议现在满仓买入",
    fit: "三到五年期限，可承受 20% 回撤",
    known: ["成本 1500 元"],
    missing: ["组合权重"],
    evidence: ["2026-12-11 收盘 1500 元，来源 tencent"],
    alternatives: ["分批建仓"],
    risks: ["白酒需求下滑"],
    invalidatedBy: ["跌破成本 20%"],
    nextSteps: ["补齐仓位后再评估"],
  };
  const ENVELOPE = {
    v: 1,
    kind: "decision",
    asOf: "2026-12-12T10:30:00.000Z",
    card: CARD,
  };

  /** 装好一次发送所需的 fetch：会话列表 + 历史 + 可控 SSE 流。 */
  function mountStreaming(history: unknown[] = []) {
    let stream: StreamControl | undefined;
    vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
      if (url === "/api/chat/sessions") return Promise.resolve(response({ sessions }));
      if (url === "/api/chat/sessions/s1") return Promise.resolve(response({ messages: history }));
      stream = controlledStream(init);
      return Promise.resolve(stream.response);
    }));
    return { get: () => stream! };
  }

  async function send() {
    fireEvent.change(screen.getByPlaceholderText("输入问题…（Enter 发送）"), {
      target: { value: "600519 该不该买" },
    });
    fireEvent.click(screen.getByText("发送"));
    await act(async () => { await Promise.resolve(); });
  }

  it("summary_pending 显示可见加载态（不允许空白等待）", async () => {
    const s = mountStreaming();
    render(<ChatUI />);
    fireEvent.click(await screen.findByTitle("会话一"));
    await screen.findByText("试试问我：");
    await send();

    await act(async () => {
      s.get().push('event: summary_pending\ndata: {"kinds":["decision"]}\n\n');
    });
    expect(screen.getByText("正在生成结构化摘要…")).toBeTruthy();
  });

  it("summary{ok:true} 渲染决策要点九分区，并与正文同时存在", async () => {
    const s = mountStreaming();
    render(<ChatUI />);
    fireEvent.click(await screen.findByTitle("会话一"));
    await screen.findByText("试试问我：");
    await send();

    await act(async () => {
      s.get().push('event: delta\ndata: {"content":"这是完整正文。"}\n\n');
      s.get().push('event: summary_pending\ndata: {"kinds":["decision"]}\n\n');
      s.get().push(`event: summary\ndata: ${JSON.stringify({ ok: true, kind: "decision", summary: ENVELOPE })}\n\n`);
    });

    const card = screen.getByLabelText("决策要点");
    expect(screen.getByText("决策要点")).toBeTruthy();
    // 核心项直接展示
    expect(within(card).getByText("结论")).toBeTruthy();
    expect(within(card).getByText("用户适配")).toBeTruthy();
    expect(within(card).getByText("主要风险")).toBeTruthy();
    expect(within(card).getByText("下一步")).toBeTruthy();
    expect(within(card).getByText("不建议现在满仓买入")).toBeTruthy();
    expect(within(card).getByText("补齐仓位后再评估")).toBeTruthy();
    // 其余依据默认折叠在「更多依据」里，但九分区内容都在
    const more = within(card).getByText("更多依据").closest("details") as HTMLDetailsElement;
    expect(more).toBeTruthy();
    expect(more.open).toBe(false);
    for (const label of ["已知信息", "缺失信息", "关键证据", "备选方案", "失效条件"]) {
      expect(within(more).getByText(label)).toBeTruthy();
    }
    expect(within(more).getByText("成本 1500 元")).toBeTruthy();
    expect(within(card).getByText("白酒需求下滑")).toBeTruthy();
    // 正文不能因为卡片出现而消失
    expect(screen.getByText("这是完整正文。")).toBeTruthy();
    expect(screen.queryByText("正在生成结构化摘要…")).toBeNull();
  });

  it("空分区不渲染（正文没给风险就不出这一格）", async () => {
    const s = mountStreaming();
    render(<ChatUI />);
    fireEvent.click(await screen.findByTitle("会话一"));
    await screen.findByText("试试问我：");
    await send();

    await act(async () => {
      s.get().push('event: summary_pending\ndata: {"kinds":["decision"]}\n\n');
      s.get().push(
        `event: summary\ndata: ${JSON.stringify({
          ok: true,
          kind: "decision",
          summary: { ...ENVELOPE, card: { ...CARD, risks: [], alternatives: [] } },
        })}\n\n`,
      );
    });

    expect(screen.getByText("结论")).toBeTruthy();
    expect(screen.queryByText("主要风险")).toBeNull();
    expect(screen.queryByText("备选方案")).toBeNull();
  });

  it("summary{ok:false} 上屏弱提示且保留正文，不假装成功", async () => {
    const s = mountStreaming();
    render(<ChatUI />);
    fireEvent.click(await screen.findByTitle("会话一"));
    await screen.findByText("试试问我：");
    await send();

    await act(async () => {
      s.get().push('event: delta\ndata: {"content":"这是完整正文。"}\n\n');
      s.get().push('event: summary_pending\ndata: {"kinds":["decision"]}\n\n');
      s.get().push(
        `event: summary\ndata: ${JSON.stringify({ ok: false, kind: "decision", reason: "模型未配置或返回空" })}\n\n`,
      );
    });

    expect(screen.getByText(/结构化摘要卡未生成（模型未配置或返回空）/)).toBeTruthy();
    expect(screen.getByText(/上方正文为完整回答/)).toBeTruthy();
    expect(screen.getByText("这是完整正文。")).toBeTruthy();
    expect(screen.queryByLabelText("决策要点")).toBeNull();
  });

  it("打开历史会话时重放卡片（落库的 summaryJson 生效）", async () => {
    mountStreaming([
      { role: "assistant", content: "历史回答正文", summary: ENVELOPE },
    ]);
    render(<ChatUI />);
    fireEvent.click(await screen.findByTitle("会话一"));

    expect(await screen.findByText("历史回答正文")).toBeTruthy();
    expect(screen.getByLabelText("决策要点")).toBeTruthy();
    expect(screen.getByText("不建议现在满仓买入")).toBeTruthy();
  });

  it("历史里的未知 kind／未来版本不渲染、不报错", async () => {
    mountStreaming([
      { role: "assistant", content: "A 回答", summary: { v: 1, kind: "roadmap", data: {} } },
      { role: "assistant", content: "B 回答", summary: { v: 99, kind: "decision", card: CARD } },
      { role: "assistant", content: "C 回答", summary: "{坏 JSON" },
    ]);
    render(<ChatUI />);
    fireEvent.click(await screen.findByTitle("会话一"));

    expect(await screen.findByText("A 回答")).toBeTruthy();
    expect(screen.getByText("B 回答")).toBeTruthy();
    expect(screen.getByText("C 回答")).toBeTruthy();
    expect(screen.queryByLabelText("决策要点")).toBeNull();
    expect(screen.queryByText(/摘要卡/)).toBeNull();
  });
});

describe("task-4：对话降噪——取数过程与决策要点", () => {
  function mountChat(history: unknown[] = []) {
    let stream: StreamControl | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string, init?: RequestInit) => {
        if (url === "/api/chat/sessions") return Promise.resolve(response({ sessions }));
        if (url === "/api/chat/sessions/s1") return Promise.resolve(response({ messages: history }));
        stream = controlledStream(init);
        return Promise.resolve(stream.response);
      }),
    );
    return { get: () => stream! };
  }

  async function openSessionAndSend(text = "帮我查一下行情和走势") {
    render(<ChatUI />);
    fireEvent.click(await screen.findByTitle("会话一"));
    await screen.findByText("试试问我：");
    fireEvent.change(screen.getByPlaceholderText("输入问题…（Enter 发送）"), {
      target: { value: text },
    });
    fireEvent.click(screen.getByText("发送"));
    await act(async () => {
      await Promise.resolve();
    });
  }

  it("流式期间多步工具合并且默认折叠，失败计数与当前一步可见", async () => {
    const s = mountChat();
    await openSessionAndSend();

    await act(async () => {
      s.get().push('event: status\ndata: {"name":"get_quote"}\n\n');
      s.get().push('event: status\ndata: {"name":"get_kline"}\n\n');
    });

    const summary = screen.getByText("查看取数过程（2 步）");
    const details = summary.closest("details");
    expect(details).toBeTruthy();
    expect(details?.open).toBe(false);
    // 流式期间保留当前一步状态与进行中指示
    expect(screen.getByText("正在调用「查询走势」…")).toBeTruthy();
    expect(screen.getByText("进行中…")).toBeTruthy();
    expect(screen.getByText("调用 查询走势")).toBeTruthy();

    await act(async () => {
      s.get().push('event: tool_result\ndata: {"name":"get_quote","ok":true,"summary":"现价 1500 元"}\n\n');
      s.get().push('event: tool_result\ndata: {"name":"get_kline","ok":false,"summary":"数据源超时"}\n\n');
    });

    expect(screen.queryByText("进行中…")).toBeNull();
    expect(screen.queryByText(/正在调用/)).toBeNull();
    expect(screen.getByText("查询行情 完成：现价 1500 元")).toBeTruthy();
    expect(screen.getByText("查询走势 失败：数据源超时")).toBeTruthy();
    // 折叠时失败不吞掉：摘要显示失败计数
    expect(screen.getByText("1 个查询失败")).toBeTruthy();
    expect(screen.getByText("查看取数过程（2 步）").closest("details")?.open).toBe(false);
  });

  it("历史回放：跳过空 assistant 占位，连续 tool 合并并保留失败信息", async () => {
    mountChat([
      { role: "user", content: "看行情和走势" },
      { role: "assistant", content: "", toolCalls: [{ id: "c1", name: "get_quote" }] },
      { role: "tool", name: "get_quote", content: JSON.stringify({ ok: false, summary: "上游超时" }) },
      { role: "tool", name: "get_kline", content: JSON.stringify({ ok: true, summary: "ok" }) },
      { role: "assistant", content: "最终回答" },
    ]);
    render(<ChatUI />);
    fireEvent.click(await screen.findByTitle("会话一"));

    expect(await screen.findByText("最终回答")).toBeTruthy();
    const summary = screen.getByText("查看取数过程（2 步）");
    expect(summary.closest("details")?.open).toBe(false);
    expect(screen.getByText("1 个查询失败")).toBeTruthy();
    expect(screen.getByText("查询行情 失败：上游超时")).toBeTruthy();
    expect(screen.getByText("查询走势 完成")).toBeTruthy();
    expect(screen.queryByText("…")).toBeNull();
  });

  it("被 assistant 正文隔开的 tool 不合并到同一过程组", async () => {
    mountChat([
      { role: "tool", name: "get_quote", content: JSON.stringify({ ok: true, summary: "ok" }) },
      { role: "assistant", content: "中间回答" },
      { role: "tool", name: "get_kline", content: JSON.stringify({ ok: true, summary: "ok" }) },
    ]);
    render(<ChatUI />);
    fireEvent.click(await screen.findByTitle("会话一"));

    expect(await screen.findByText("中间回答")).toBeTruthy();
    expect(screen.getAllByText("查看取数过程（1 步）")).toHaveLength(2);
  });
});

describe("智能助手展示层：基金向空态、建议卡与可访问语义", () => {
  const suggestions = [
    "分析一下 110022 的近期走势",
    "110022 重仓了哪些股票？",
    "最近有哪些基金相关的热点？",
  ];

  it("空态展示品牌图标、基金向标题与三个建议卡，不再出现股票示例", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        void url;
        return response({ sessions: [] });
      }),
    );
    const { container } = render(<ChatUI />);

    expect(await screen.findByText("从一个基金问题开始")).toBeTruthy();
    expect(screen.getByText(/查基金走势、重仓与热点线索/)).toBeTruthy();
    expect(screen.getByText("试试问我：")).toBeTruthy();
    expect(container.querySelector("svg")).toBeTruthy();

    for (const q of suggestions) {
      expect(screen.getByRole("button", { name: q })).toBeTruthy();
    }
    expect(screen.queryByText("贵州茅台现在多少钱？")).toBeNull();
    expect(screen.queryByText("最近有什么热点？")).toBeNull();
  });

  it("点击三个建议卡只填入输入框，不自动发送", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      void url;
      return response({ sessions });
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<ChatUI />);
    await screen.findByTitle("会话一");

    const input = screen.getByPlaceholderText("输入问题…（Enter 发送）") as HTMLInputElement;
    expect(input.value).toBe("");
    expect((screen.getByRole("button", { name: "发送" }) as HTMLButtonElement).disabled).toBe(true);

    for (const q of suggestions) {
      fireEvent.click(screen.getByRole("button", { name: q }));
      expect(input.value).toBe(q);
      expect((screen.getByRole("button", { name: "发送" }) as HTMLButtonElement).disabled).toBe(false);
      // 仍是空态，未产生消息气泡或发送请求
      expect(screen.getByText("从一个基金问题开始")).toBeTruthy();
    }

    expect(fetchMock.mock.calls.map((call) => call[0])).toEqual(["/api/chat/sessions"]);
  });

  it("initialInput 契约：只预填输入框，不自动发送", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      void url;
      return response({ sessions: [] });
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<ChatUI initialInput="110022 最近走势怎么样？" />);

    await screen.findByText("暂无历史会话");
    const input = screen.getByPlaceholderText("输入问题…（Enter 发送）") as HTMLInputElement;
    expect(input.value).toBe("110022 最近走势怎么样？");
    expect(fetchMock.mock.calls.map((call) => call[0])).toEqual(["/api/chat/sessions"]);
    expect(screen.getByText("从一个基金问题开始")).toBeTruthy();
  });

  it("删除按钮保留 title=删除会话 并提供可访问名称", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        void url;
        return response({ sessions });
      }),
    );
    render(<ChatUI />);
    await screen.findByTitle("会话一");

    expect(screen.getAllByRole("button", { name: /^删除会话/ })).toHaveLength(2);
    const first = screen.getByRole("button", { name: "删除会话：会话一" });
    expect(first.getAttribute("title")).toBe("删除会话");
    expect(first.textContent).toBe("×");
    const second = screen.getByRole("button", { name: "删除会话：会话二" });
    expect(second.getAttribute("title")).toBe("删除会话");
    expect(screen.getAllByTitle("删除会话")).toHaveLength(2);
  });
});

describe("P2-6 流式正文与系统提示交错", () => {
  function mountStreaming(history: unknown[] = []) {
    let stream: StreamControl | undefined;
    vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
      if (url === "/api/chat/sessions") return Promise.resolve(response({ sessions }));
      if (url === "/api/chat/sessions/s1") return Promise.resolve(response({ messages: history }));
      stream = controlledStream(init);
      return Promise.resolve(stream.response);
    }));
    return { get: () => stream! };
  }

  async function send() {
    fireEvent.change(screen.getByPlaceholderText("输入问题…（Enter 发送）"), {
      target: { value: "600519 怎么看" },
    });
    fireEvent.click(screen.getByText("发送"));
    await act(async () => { await Promise.resolve(); });
  }

  async function openFirst() {
    render(<ChatUI />);
    fireEvent.click(await screen.findByTitle("会话一"));
    await screen.findByText("试试问我：");
  }

  it("safeAppend 告警夹在正文中间：后续 delta 仍拼回原正文，告警不被污染为正文", async () => {
    const s = mountStreaming();
    await openFirst();
    await send();
    await act(async () => {
      s.get().push('event: delta\ndata: {"content":"先看行情。"}\n\n');
      s.get().push('event: status\ndata: {"name":"get_quote","args":{"code":"600519"}}\n\n');
      s.get().push('event: tool_result\ndata: {"name":"get_quote","ok":true,"summary":"现价 1500 元"}\n\n');
      s.get().push('event: warn\ndata: {"message":"消息保存失败（本条可能不会在历史中出现）","role":"assistant"}\n\n');
      s.get().push('event: delta\ndata: {"content":"结论：继续观察。"}\n\n');
    });
    expect(screen.getByText("先看行情。结论：继续观察。")).toBeTruthy();
    const alerts = screen.getAllByRole("alert");
    expect(alerts).toHaveLength(1);
    expect(alerts[0].textContent).toContain("消息保存失败");
    expect(alerts[0].textContent).not.toContain("结论：继续观察。");
    expect(alerts[0].textContent).not.toContain("先看行情。");
  });

  it("remember 提示夹在正文中间不打断正文合并，且不是告警", async () => {
    const s = mountStreaming();
    await openFirst();
    await send();
    await act(async () => {
      s.get().push('event: delta\ndata: {"content":"第一段。"}\n\n');
      s.get().push('event: remember\ndata: {"text":"已记住：简洁回答","applied":["responseVerbosity"]}\n\n');
      s.get().push('event: delta\ndata: {"content":"第二段。"}\n\n');
    });
    expect(screen.getByText("第一段。第二段。")).toBeTruthy();
    const notice = document.querySelector('[data-notice="remember"]');
    expect(notice?.textContent).toBe("🧠 已记住：简洁回答");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("研报推送夹在正文中间不打断正文合并，且不按告警渲染", async () => {
    const s = mountStreaming();
    await openFirst();
    await send();
    await act(async () => {
      s.get().push('event: delta\ndata: {"content":"先给结论。"}\n\n');
    });
    await act(async () => {
      EventSourceMock.instances[0].emit("research", {
        type: "stock",
        code: "600519",
        rating: "中性",
        summary: "研报摘要内容",
        asOf: "2026-12-10",
        bull: "主要多方依据",
        bear: "主要空方依据",
        risk: "关键风险",
        sessionIds: ["s1"],
      });
    });
    await act(async () => {
      s.get().push('event: delta\ndata: {"content":"补充：注意回撤。"}\n\n');
    });
    expect(screen.getByText("先给结论。补充：注意回撤。")).toBeTruthy();
    const notice = document.querySelector('[data-notice="research"]');
    expect(notice?.textContent).toContain("深度研究报告已完成");
    expect(notice?.textContent).toContain("主要多方依据");
    expect(notice?.textContent).not.toContain("补充：注意回撤。");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("研报失败告警夹在正文中间不吞并后续正文，仍以告警呈现", async () => {
    const s = mountStreaming();
    await openFirst();
    await send();
    await act(async () => {
      s.get().push('event: delta\ndata: {"content":"开始分析。"}\n\n');
    });
    await act(async () => {
      EventSourceMock.instances[0].emit("research", {
        failed: true,
        code: "600519",
        error: "上游超时",
        sessionIds: ["s1"],
      });
    });
    await act(async () => {
      s.get().push('event: delta\ndata: {"content":"后续正文。"}\n\n');
    });
    expect(screen.getByText("开始分析。后续正文。")).toBeTruthy();
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("深度研究未能完成");
    expect(alert.textContent).toContain("上游超时");
    expect(alert.textContent).not.toContain("后续正文。");
  });

  it("历史助手正文以告警符号开头仍按正文渲染，不凭前缀升级为系统告警", async () => {
    mountStreaming([{ role: "assistant", content: "⚠️ 风险提示：模型正文" }]);
    render(<ChatUI />);
    fireEvent.click(await screen.findByTitle("会话一"));
    expect(await screen.findByText("⚠️ 风险提示：模型正文")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.querySelector("[data-notice]")).toBeNull();
  });
});
