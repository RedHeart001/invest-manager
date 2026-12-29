// 工具结果序列化边界（R22 / A2）
//
// 为什么需要它：聊天路由此前对所有工具结果统一 `JSON.stringify(...).slice(0, 4000)`。
// 超长时切出来的是**半截 JSON**，模型既读不懂尾部，也看不到风险、缺口和来源。
// 本模块把「截断」变成「有界序列化」：
//   - 输出始终是合法 JSON；
//   - 按工具类型给定字段优先级与限量（数组条数、单条文本长度）；
//   - 超限时先删低价值字段，再压缩文本，并在顶层标 `truncated: true` + `omitted`；
//   - 风险、缺口、来源、时间等字段优先保留。
//
// 约束：不改变工具原始返回结构（详情页仍用完整数据），只影响发给 LLM 的那一份。

import type { ToolResult } from "./tools";

export type SerializeOptions = { maxChars?: number };

type Policy = {
  /** 单条字符串保留上限 */
  maxString: number;
  /** 数组保留条数 */
  maxArray: number;
  /** 字段优先级（越靠前越先保留） */
  priority: string[];
};

const DEFAULT_POLICY: Policy = {
  maxString: 600,
  maxArray: 8,
  priority: ["ok", "summary", "asOf", "degraded", "note", "gaps", "risk", "risks", "sources"],
};

const POLICIES: Record<string, Policy> = {
  get_research_report: {
    maxString: 500,
    maxArray: 6,
    priority: [
      "rating",
      "summary",
      "asOf",
      "degraded",
      "missingAnalysts",
      "gaps",
      "analysts",
      "debate",
      "risks",
      "sources",
      "timeRange",
      "note",
    ],
  },
  get_hotspots: {
    maxString: 500,
    maxArray: 5,
    priority: ["title", "summary", "boards", "sources", "related", "note", "engine", "degraded"],
  },
  get_phase_analysis: {
    maxString: 300,
    maxArray: 12,
    priority: ["phases", "events", "eventsDegraded", "eventsNote", "source", "提示"],
  },
  get_kline: {
    maxString: 200,
    maxArray: 10,
    priority: ["rangeStart", "rangeEnd", "latestClose", "rangeChangePct", "rangeHigh", "rangeLow", "recent", "source"],
  },
  search_products: { maxString: 160, maxArray: 10, priority: ["type", "code", "name", "price", "changePct", "tags"] },
  get_quote: {
    maxString: 160,
    maxArray: 5,
    priority: ["name", "price", "currency", "changePct", "open", "high", "low", "prevClose", "volume", "source", "asOf"],
  },
  get_fund_holdings: { maxString: 160, maxArray: 10, priority: ["quarter", "holdings", "note"] },
  get_fund_report: { maxString: 220, maxArray: 10, priority: ["报告清单", "行业配置"] },
  search_funds: { maxString: 160, maxArray: 10, priority: ["code", "name", "price", "changePct"] },
  evaluate_fund: {
    maxString: 500,
    maxArray: 12,
    priority: [
      "snapshotId",
      "evidenceUrl",
      "assessment",
      "suitability",
      "conditions",
      "asOf",
      "methodologyVersion",
      "methodologyCurrent",
      "verifiedAt",
      "outcome",
      "reused",
      "createdAt",
      "performance",
      "disclosure",
      "gaps",
      "identity",
      "sources",
      "note",
      "code",
    ],
  },
  get_fund_evaluation: {
    maxString: 500,
    maxArray: 12,
    priority: [
      "snapshotId",
      "evidenceUrl",
      "assessment",
      "suitability",
      "conditions",
      "asOf",
      "methodologyVersion",
      "methodologyCurrent",
      "verifiedAt",
      "outcome",
      "reused",
      "createdAt",
      "performance",
      "disclosure",
      "gaps",
      "identity",
      "sources",
      "note",
      "code",
    ],
  },
  get_fund_positions: {
    maxString: 200,
    maxArray: 30,
    priority: ["positions", "note"],
  },
  load_skill: { maxString: 2400, maxArray: 4, priority: ["name", "body", "truncated"] },
};

export function toolPolicy(name: string): Policy {
  if (name.startsWith("mcp_")) {
    return { maxString: 2400, maxArray: 20, priority: ["text", "server", "tool", "isError", "truncated"] };
  }
  return POLICIES[name] ?? DEFAULT_POLICY;
}

type BoundState = { truncated: boolean };

function truncateText(text: string, cap: number): string {
  if (text.length <= cap) return text;
  // 头和尾都保留：很多证据字段把结论／风险放在句末，只留开头会正好丢它。
  const head = Math.max(1, Math.floor(cap * 0.7));
  const tail = Math.max(1, cap - head - 1);
  return `${text.slice(0, head)}…${text.slice(-tail)}`;
}

function boundValue(value: unknown, policy: Policy, depth: number, state: BoundState): unknown {
  if (value == null) return value;
  if (typeof value === "string") {
    if (value.length > policy.maxString) {
      state.truncated = true;
      return truncateText(value, policy.maxString);
    }
    return value;
  }
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (depth >= 6) {
    state.truncated = true;
    return "[层级过深已省略]";
  }
  if (Array.isArray(value)) {
    const kept = value.slice(0, policy.maxArray).map((v) => boundValue(v, policy, depth + 1, state));
    if (value.length > policy.maxArray) {
      state.truncated = true;
      kept.push(`…（另有 ${value.length - policy.maxArray} 条已省略）`);
    }
    return kept;
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = boundValue(v, policy, depth + 1, state);
    }
    return out;
  }
  return String(value);
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** 按优先级删字段；未列入 priority 的字段先删，列表末尾先删 */
function dropLowPriority(data: Record<string, unknown>, policy: Policy, count = 1): string[] {
  const rank = new Map(policy.priority.map((k, i) => [k, i]));
  const keys = Object.keys(data).sort((a, b) => {
    const ra = rank.get(a);
    const rb = rank.get(b);
    if (ra == null && rb == null) return 0;
    if (ra == null) return -1;
    if (rb == null) return 1;
    return ra - rb;
  });
  const removed: string[] = [];
  for (const k of keys) {
    if (removed.length >= count) break;
    if (data[k] === undefined) continue;
    delete data[k];
    removed.push(k);
  }
  return removed;
}

/**
 * 超预算时先丢掉「未列入优先级、且单字段极大」的对象字段。
 * 典型例子：研报里的整段原始文本／调试字段。它不属于证据，却会挤掉多空与缺口。
 * 只处理顶层对象，避免误删嵌套证据；阈值取 600 字符，远高于正常证据字段。
 */
function pruneOversizedUnknown(
  value: unknown,
  policy: Policy,
  rawLength: number,
  maxChars: number,
): unknown {
  if (!isRecord(value) || rawLength <= maxChars) return value;
  const priority = new Set(policy.priority);
  const candidates = Object.entries(value)
    .filter(([k, v]) => !priority.has(k) && v !== undefined)
    .map(([k, v]) => {
      let size = 0;
      try {
        size = JSON.stringify(v)?.length ?? 0;
      } catch {
        size = 0;
      }
      return { k, size };
    })
    .filter((x) => x.size >= 600)
    .sort((a, b) => b.size - a.size);
  if (candidates.length === 0) return value;
  const copy = { ...value };
  let budget = rawLength;
  for (const c of candidates) {
    if (budget <= maxChars) break;
    delete copy[c.k];
    budget -= c.size + c.k.length + 4;
  }
  return copy;
}

/**
 * 序列化工具结果为有界 JSON 文本。
 * `maxChars` 默认 4000，与改造前预算一致，但不再产生非法 JSON。
 */
export function serializeToolResult(
  name: string,
  result: ToolResult,
  opts: SerializeOptions = {},
): string {
  const maxChars = Math.max(600, opts.maxChars ?? 4000);
  const policy = toolPolicy(name);
  const summary = truncateText(String(result.summary ?? ""), 600);
  const base: Record<string, unknown> = { ok: Boolean(result.ok), summary };
  if (result.data !== undefined) base.data = result.data;
  const raw = JSON.stringify(base);
  if (raw.length <= maxChars) return raw;

  const state: BoundState = { truncated: false };
  const dataIn = pruneOversizedUnknown(result.data, policy, raw.length, maxChars);
  if (dataIn !== result.data) state.truncated = true;
  const bounded = boundValue(dataIn, policy, 0, state);
  const out: Record<string, unknown> = { ok: Boolean(result.ok), summary, data: bounded };
  if (state.truncated) out.truncated = true;
  let text = JSON.stringify(out);
  if (text.length <= maxChars) return text;

  // 结构化裁剪：只对对象 data 按优先级删字段；数组按比例减半。
  const omitted: string[] = [];
  let data: unknown = bounded;
  for (let guard = 0; guard < 24 && text.length > maxChars; guard++) {
    if (isRecord(data)) {
      const removed = dropLowPriority(data, policy, 1);
      if (removed.length === 0) break;
      omitted.push(...removed);
    } else if (Array.isArray(data) && data.length > 1) {
      const originalLength = data.length;
      data = data.slice(0, Math.max(1, Math.floor(originalLength / 2)));
      omitted.push(`数组尾部 ${originalLength - (data as unknown[]).length} 条`);
      state.truncated = true;
    } else {
      break;
    }
    const next: Record<string, unknown> = { ok: Boolean(result.ok), summary, data };
    if (state.truncated) next.truncated = true;
    if (omitted.length) next.omitted = [...new Set(omitted)].slice(0, 20);
    text = JSON.stringify(next);
  }
  if (text.length <= maxChars) return text;

  // 末路兜底：只保留摘要 + 省略说明。仍然是合法 JSON。
  const fallback: Record<string, unknown> = {
    ok: Boolean(result.ok),
    summary: truncateText(summary, Math.max(100, maxChars - 160)),
    truncated: true,
    omitted: [...new Set(["data", ...omitted])].slice(0, 20),
  };
  return JSON.stringify(fallback);
}
