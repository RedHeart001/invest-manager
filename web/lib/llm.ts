// LLM 客户端（PLAN M4：OpenAI 兼容端点，适配 DeepSeek/GLM 等）
// - 流式解析（token 增量 + tool_calls 碎片累积）
// - 未配置时抛 LlmNotConfiguredError（路由层转 SSE 错误事件，页面给出明确指引）

export class LlmNotConfiguredError extends Error {
  constructor() {
    super(
      "LLM 未配置：请在 web/.env 设置 LLM_API_KEY / LLM_MODEL（可选 LLM_BASE_URL，DeepSeek/GLM 模型可自动推断）",
    );
    this.name = "LlmNotConfiguredError";
  }
}

export type LlmToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};

export type LlmMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: LlmToolCall[];
  tool_call_id?: string;
  name?: string;
};

export type LlmToolDef = {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
};

export type LlmChunk =
  | { type: "delta"; content: string }
  | { type: "tool_calls"; toolCalls: LlmToolCall[] };

// CR4（2026-09-15 review）：LLM 流超时防护——首字节连接与读流空闲双看门狗，
// 防止上游"连接建立但停止吐字"时请求永久挂起占住连接（对话停在转圈）。
const CONNECT_TIMEOUT_MS = 60_000;
const IDLE_TIMEOUT_MS = 60_000;

/** 服务端诊断日志脱敏：不写入密钥、Bearer、sk- 凭据或 URL 用户信息，并截断上游响应体。 */
function redactLlmLog(input: string, maxChars = 300): string {
  let out = input;
  const key = process.env.LLM_API_KEY;
  if (key) out = out.split(key).join("[REDACTED]");
  out = out
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [REDACTED]")
    .replace(/sk-[A-Za-z0-9_-]{4,}/g, "sk-[REDACTED]")
    .replace(/\b(https?:\/\/)[^/\s:@]+:[^/\s@]+@/gi, "$1[REDACTED]@");
  return out.length > maxChars ? `${out.slice(0, maxChars)}…` : out;
}

export function llmConfig(): { base: string; key: string; model: string } | null {
  const key = process.env.LLM_API_KEY;
  const model = process.env.LLM_MODEL;
  if (!key || !model) return null;
  // LLM_BASE_URL 缺省时按模型名推断常见供应商（DeepSeek/GLM，PLAN 暂定选型）
  let base = process.env.LLM_BASE_URL;
  if (!base) {
    const m = model.toLowerCase();
    if (m.includes("deepseek")) base = "https://api.deepseek.com";
    else if (m.includes("glm")) base = "https://open.bigmodel.cn/api/paas/v4";
  }
  if (!base) return null;
  return { base: base.replace(/\/+$/, ""), key, model };
}

export function llmReady(): boolean {
  return llmConfig() !== null;
}

/**
 * 主聊天温度（R22 / A9）。默认保持 0.3；真实 A/B 通过 `CHAT_TEMPERATURE` 覆盖，
 * 不在离线 CI 里调用真实 LLM。分析师／结构化提取仍走低温固定值。
 */
export function chatTemperature(): number {
  const raw = Number(process.env.CHAT_TEMPERATURE);
  if (!Number.isFinite(raw)) return 0.3;
  return Math.min(1.2, Math.max(0, raw));
}

/**
 * 非流式 JSON 调用（G4 兜底召回用）。
 * 未配置/请求失败/解析失败一律返回 null（调用方降级），不抛异常。
 *
 * `signal`（批3 新增，可选）：调用方传自己的中止信号（如聊天路由的 `req.signal`），
 * 客户端断开后不再白烧 token。不传时行为与旧版逐字节一致。
 */
export async function chatJson(
  system: string,
  user: string,
  timeoutMs = 20_000,
  signal?: AbortSignal,
): Promise<unknown> {
  // 批4：薄壳。旧签名与旧语义逐字节保留（`search.ts`／`chat-summary.ts`／
  // `chat/route.ts` 三个调用点零改动），用量由 `chatJsonWithUsage` 另开出口。
  return (await chatJsonWithUsage(system, user, timeoutMs, signal)).data;
}

/** 上游用量。拿不到就是 `null`，**不补 0**：0 与「不知道」在账本里必须是两件事。 */
export type LlmUsage = { inputTokens: number | null; outputTokens: number | null };

export type LlmJsonResult = {
  /** 与旧 `chatJson` 的返回值逐字节相同：未配置／请求失败／解析失败一律 null。 */
  data: unknown;
  usage: LlmUsage;
  /** 未配置时为 null（此时请求根本没发出）。 */
  model: string | null;
  /** 这一次 HTTP 调用的墙钟耗时，供调用方自用；本批不落库（见 §2.1）。 */
  tookMs: number;
};

/** 只认正整数；负数／非数字／缺失一律 `null`，不用 `Math.max(0, …)` 硬掰成 0。 */
function tokenCount(x: unknown): number | null {
  // `null`／`undefined`／空串必须先摘掉：`Number(null)` 与 `Number("")` 都是 0，
  // 直接转数字会把「上游没给」读成「明确给了 0」——那两件事在账本里不能合并。
  if (x === null || x === undefined || x === "") return null;
  const n = typeof x === "number" ? x : Number(x);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
}

/**
 * 带用量的非流式 JSON 调用（批4：LLM 用量账本）。
 *
 * 与 `chatJson` 的唯一区别是多返回 `usage`／`model`／`tookMs`——请求体、解析规则、
 * 失败降级全部逐字节不变。这保证「只为了记账」的改造不会改变任何既有行为。
 */
export async function chatJsonWithUsage(
  system: string,
  user: string,
  timeoutMs = 20_000,
  signal?: AbortSignal,
): Promise<LlmJsonResult> {
  const empty: LlmJsonResult = {
    data: null,
    usage: { inputTokens: null, outputTokens: null },
    model: null,
    tookMs: 0,
  };
  const cfg = llmConfig();
  if (!cfg) return empty;
  const t0 = Date.now();
  const timeout = AbortSignal.timeout(timeoutMs);
  try {
    const res = await fetch(`${cfg.base}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: cfg.model,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        temperature: 0.2,
        response_format: { type: "json_object" },
      }),
      cache: "no-store",
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (!res.ok) return { ...empty, model: cfg.model, tookMs: Date.now() - t0 };
    const body = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
      usage?: { prompt_tokens?: unknown; completion_tokens?: unknown };
    };
    const tookMs = Date.now() - t0;
    // 用量独立于内容解析：HTTP 成功了但内容不是 JSON 时，账不该跟着丢
    // （钱是真花了，只是产物没用上）。
    const usage: LlmUsage = {
      inputTokens: tokenCount(body.usage?.prompt_tokens),
      outputTokens: tokenCount(body.usage?.completion_tokens),
    };
    const content = body.choices?.[0]?.message?.content ?? "";
    const m = content.match(/\{[^]*\}/) ?? content.match(/\[[^]*\]/);
    if (!m) return { data: null, usage, model: cfg.model, tookMs };
    try {
      return { data: JSON.parse(m[0]), usage, model: cfg.model, tookMs };
    } catch {
      return { data: null, usage, model: cfg.model, tookMs };
    }
  } catch {
    return { ...empty, model: cfg.model, tookMs: Date.now() - t0 };
  }
}

/**
 * 流式对话（function calling）。
 * yield 顺序：若干 {type:"delta"}（正文增量）→ 若模型要求工具，最后 yield 一次
 * {type:"tool_calls"}（已按 index 拼装完整）。无 tool_calls 则无第二个事件。
 */
export async function* chatStream(opts: {
  messages: LlmMessage[];
  tools?: LlmToolDef[];
  temperature?: number;
  signal?: AbortSignal;
}): AsyncGenerator<LlmChunk, void, unknown> {
  const cfg = llmConfig();
  if (!cfg) throw new LlmNotConfiguredError();

  const body: Record<string, unknown> = {
    model: cfg.model,
    messages: opts.messages,
    temperature: opts.temperature ?? chatTemperature(),
    stream: true,
  };
  if (opts.tools && opts.tools.length > 0) {
    body.tools = opts.tools;
    body.tool_choice = "auto";
  }

  const t0 = Date.now();
  // CR-02（本轮 code review）：连接超时只能约束**握手/首字节**。
  // 此前把 `AbortSignal.timeout(CONNECT_TIMEOUT_MS)` 并进 fetch 的 signal——
  // 而 fetch 的 signal 作用于**整个请求生命周期（含响应体流）**，导致任何
  // 单轮流式输出超过 60s 的长回答被中途 abort（delta 截断 + error），
  // 且真正的"无数据才超时"保护 IDLE_TIMEOUT_MS 形同失效。
  // 正确做法：仅在等待响应头（res）阶段设超时，拿到 res 后立即清除，
  // body 读取阶段交由下方的 withIdle 空闲看门狗 + 用户 opts.signal 约束。
  const connectTimer = new AbortController();
  const connectTimeout = setTimeout(
    () => connectTimer.abort(new Error(`LLM 连接超时（>${CONNECT_TIMEOUT_MS}ms 未返回响应头）`)),
    CONNECT_TIMEOUT_MS,
  );
  const connectSignals = [opts.signal, connectTimer.signal].filter(
    (s): s is AbortSignal => Boolean(s),
  );
  let res: Response;
  try {
    res = await fetch(`${cfg.base}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      // Next.js patched fetch 会缓冲 SSE 流（等待完整响应以判定缓存），
      // 必须 no-store 才能让流式 chunk 直通（P4 实测修复挂起问题）
      cache: "no-store",
      signal: connectSignals.length > 0 ? AbortSignal.any(connectSignals) : undefined,
    });
  } finally {
    // 响应头已到（或已失败）：清除连接超时，后续 body 读取不再受它约束。
    clearTimeout(connectTimeout);
  }
  // B3：默认静默；需要排查时设 LLM_DEBUG=1 再输出（此前每次请求无条件打印）
  if (process.env.LLM_DEBUG) {
    console.log(`[llm] fetch status=${res.status} in ${Date.now() - t0}ms (base=${redactLlmLog(cfg.base)})`);
  }
  if (!res.ok || !res.body) {
    const detail = await res.text().catch(() => "");
    // 诊断细节只进服务端脱敏日志；抛出的错误仅含状态码，避免 SSE / 上层日志把上游响应、URL、模型名带出去。
    console.error(
      `[llm] chatStream upstream error status=${res.status} url=${redactLlmLog(`${cfg.base}/chat/completions`)} ` +
        `model=${redactLlmLog(cfg.model)} body=${redactLlmLog(detail)}`,
    );
    throw new Error(`LLM 请求失败（${res.status}）`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const toolAcc = new Map<number, { id: string; name: string; arguments: string }>();

  // 处理一行 SSE data 载荷（抽成闭包，供循环与收尾 flush 复用）
  const handleLine = (raw: string): LlmChunk | null => {
    const line = raw.trim();
    if (!line.startsWith("data:")) return null;
    const data = line.slice(5).trim();
    if (data === "[DONE]") return null;
    let parsed: {
      choices?: {
        delta?: {
          content?: string | null;
          tool_calls?: {
            index?: number;
            id?: string;
            function?: { name?: string; arguments?: string };
          }[];
        };
      }[];
    };
    try {
      parsed = JSON.parse(data);
    } catch {
      return null; // 非 JSON 行（心跳等）
    }
    const choice = parsed.choices?.[0];
    if (!choice) return null;
    // CR-15：不再读取 finish_reason（工具调用产出只看累积结果，见文件末尾说明）
    const delta = choice.delta;
    if (!delta) return null;
    if (delta.tool_calls) {
      for (const tc of delta.tool_calls) {
        const i = tc.index ?? 0;
        const acc = toolAcc.get(i) ?? { id: "", name: "", arguments: "" };
        if (tc.id) acc.id = tc.id;
        // CR4：name 仅首片赋值（部分兼容端点重复发全名 → 累加损坏工具名）
        if (tc.function?.name && !acc.name) acc.name = tc.function.name;
        if (tc.function?.arguments) acc.arguments += tc.function.arguments;
        toolAcc.set(i, acc);
      }
    }
    return delta.content ? { type: "delta", content: delta.content } : null;
  };

  const takeLine = (): string | null => {
    const idx = buffer.indexOf("\n");
    if (idx < 0) return null;
    const line = buffer.slice(0, idx);
    buffer = buffer.slice(idx + 1);
    return line;
  };

  // CR4：读流空闲看门狗——每个 chunk 必须在 IDLE_TIMEOUT_MS 内到达，否则中止。
  let idleTimer: NodeJS.Timeout | null = null;
  const withIdle = <T>(p: Promise<T>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      idleTimer = setTimeout(
        () => reject(new Error(`LLM 流空闲超时（>${IDLE_TIMEOUT_MS}ms 无数据）`)),
        IDLE_TIMEOUT_MS,
      );
      p.then(
        (v) => {
          if (idleTimer) {
            clearTimeout(idleTimer);
            idleTimer = null;
          }
          resolve(v);
        },
        (e) => {
          if (idleTimer) {
            clearTimeout(idleTimer);
            idleTimer = null;
          }
          reject(e);
        },
      );
    });

  try {
    while (true) {
      const { value, done } = await withIdle(reader.read());
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let raw: string | null;
      while ((raw = takeLine()) !== null) {
        const chunk = handleLine(raw);
        if (chunk) yield chunk;
      }
    }
  } finally {
    if (idleTimer) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
  }

  // 收尾 flush（代码审查修复）：最后一帧常常**没有换行结尾**，此前直接被丢弃；
  // 若该帧恰好携带 finish_reason / tool_calls 分片，就会导致工具调用静默失效
  // （用户只看到空回复）。此处补处理残留 buffer。
  // CR-15（本轮 code review）：先做 decoder 收尾 flush——`{ stream: true }` 模式下
  // 跨 chunk 的多字节字符可能被暂存在 decoder 内部，不 flush 会丢末尾字符。
  buffer += decoder.decode();
  if (buffer.trim()) {
    const chunk = handleLine(buffer);
    if (chunk) yield chunk;
    buffer = "";
  }

  // 只要累积到工具调用就产出，不再强依赖 finish 值（部分供应商收尾帧缺失或不为
  // "tool_calls"）；finish="length" 属输出被截断，可用于告警但不应吞掉工具调用。
  if (toolAcc.size > 0) {
    const toolCalls = [...toolAcc.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([, v]) => ({
        id: v.id || `call_${v.name}_${Date.now()}`,
        type: "function" as const,
        function: { name: v.name, arguments: v.arguments || "{}" },
      }))
      .filter((c) => c.function.name.length > 0);
    if (toolCalls.length > 0) {
      yield { type: "tool_calls", toolCalls };
    }
  }
}
