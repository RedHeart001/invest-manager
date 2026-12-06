// @vitest-environment jsdom

// WP4：聊天会话列表／历史／删除的加载与失败反馈。
// 关键竞态用可控 Promise 验证，不做源码字符串断言。

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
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

const sessions = [
  { id: "s1", title: "会话一", messageCount: 2 },
  { id: "s2", title: "会话二", messageCount: 1 },
];

class EventSourceMock {
  static instances: EventSourceMock[] = [];
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  constructor(public url: string) { EventSourceMock.instances.push(this); }
  addEventListener() {}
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
});
