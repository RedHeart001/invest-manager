// L1 工具注册表（PLAN M4 + P4 补强：已有 API 的薄封装，不写新数据逻辑）
// 命名空间约定：builtin:*（M7 Tool Gateway 挂点）
// 结果压缩：面向 LLM 的 token 经济（只返回必要字段，条数封顶）

import { dsGet } from "./data-service";
import { getKlineRange, normalizeRange } from "./kline";
import { listDigests } from "./hotspots";
import { detectPhases } from "./phases";
import { getLatestReport, startResearch } from "./research";
import { searchProducts } from "./search";
import { priceWithCurrency } from "./currency";
import { CODE_SET, QUOTE_TYPES, checkSubject } from "./validate";
import type { LlmToolDef } from "./llm";
import { beijingToday, beijingShiftDays, beijingStamp } from "./time";
import { fetchEvents, narrowByDates, pickEventDates, type EventsResult } from "./events";
import { isProfileField, updateInvestorProfile } from "./investor-profile";
import {
  evaluateFund,
  getFundEvaluationById,
  getLatestFundEvaluation,
  viewSnapshot,
  type FundEvaluationView,
  type FundEvaluationOutcome,
} from "./fund-evaluation";
import { FUND_METHODOLOGY_VERSION, isFundCode } from "./fund-facts";
import { listFundPositions } from "./fund-positions";

export type ToolResult = { ok: boolean; summary: string; data?: unknown };

// 工具执行上下文（服务端内部传递，不进入 LLM 可见参数）：
// 仅 `deep_research` 消费 sessionId，用于把完成／失败结果推回发起会话。
export type ToolContext = { sessionId?: string };

// CR7-4/B2a（2026-09-24）：产品类型单一来源。此前四处 `enum` 各写各的——
// hk 全缺、us 只在两处，Agent 的 schema 层根本无法寻址港股（4707 只标的
// "腾讯控股多少钱"问不出）。须核对 test-p4 19 项（红线只锁工具名不锁 enum）。
// CR9-10：白名单本身也归 `lib/validate`（与 /api/quote 等路由同一来源），此处只保留
// LLM schema 用的别名——两份六元素数组曾各自演化，正是 B2a 要治的形态。
export const PRODUCT_TYPE_ENUM = QUOTE_TYPES;

// 研报类工具的子集（engine 只支持 A股/美股，见 data-service research 契约）
export const RESEARCH_TYPE_ENUM = ["stock", "us"] as const;

// CR9-10（2026-09-26 拍板：接线，不裁剪）：LLM 给的 type/code 此前直送 data-service，
// 而 /api/quote、/api/kline 早就按 CR7-6/C5 把白名单前移了。同 C33 口径：**出网前判**，
// 非法串不耗东财额度（rate_per_min=12）。research 两工具另受各自 enum + startResearch
// 的引擎支持面约束，这里只补 ds 侧的通用闸门。
const SUBJECT_TOOLS = new Set([
  "get_quote",
  "get_kline",
  "get_phase_analysis",
  "deep_research",
  "get_research_report",
]);
const CODE_ONLY_TOOLS = new Set([
  "get_fund_holdings",
  "get_fund_report",
  "evaluate_fund",
  "get_fund_evaluation",
]);

type ToolArgsGuard = { args: Record<string, unknown> } | { err: string };

/**
 * 出网前的入参闸门。**只做拒绝，不做补全**——归一化一旦替调用方填了默认值，
 * 就会改掉下游自己的形态判断（本函数初版把缺省 type 填成 "stock"，直接让
 * `deep_research(code="AAPL")` 走成 A股链路，P5 验收 ② 的美股研报失效）。
 * 唯一做的归一化：`code` 一律 `String()` + 去空白——LLM 的 function calling 常把
 * 纯数字代码发成 number，改动前 `dsGet` 会把它拼进 URL 正常工作，闸门不得把它
 * 变成失败（需求 4 的可用性优先）。
 */
export function guardToolArgs(name: string, args: Record<string, unknown>): ToolArgsGuard {
  const code = String(args.code ?? "").trim();
  if (SUBJECT_TOOLS.has(name)) {
    const t = args.type === undefined || args.type === null || args.type === ""
      ? null
      : String(args.type);
    const v = checkSubject(t, code);
    if ("error" in v) return { err: v.error };
    return { args: { ...args, code: v.code, ...(t === null ? {} : { type: v.type }) } };
  }
  if (CODE_ONLY_TOOLS.has(name)) {
    if (!CODE_SET.test(code)) {
      return { err: `invalid code: ${code.replace(/\s+/g, " ").slice(0, 40) || "(空)"}` };
    }
    return { args: { ...args, code } };
  }
  return { args };
}

const JSON_SCHEMA = {
  type: "object",
  properties: {},
  required: [],
} as const;

export const L1_TOOLS: LlmToolDef[] = [
  {
    type: "function",
    function: {
      name: "search_products",
      description:
        "按名称/代码/拼音/标签搜索理财产品（股票、基金、债券等），返回匹配列表与实时价格",
      parameters: {
        type: "object",
        properties: {
          q: { type: "string", description: "搜索关键词，如 贵州茅台、600519、gzmt" },
          type: {
            type: "string",
            enum: [...PRODUCT_TYPE_ENUM],
            description: "可选，限定产品类型",
          },
          limit: { type: "number", description: "可选，返回条数（默认 8，最大 10）" },
        },
        required: ["q"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_quote",
      description: "获取单个产品的实时行情快照（价格、涨跌幅、开高低、成交量等）",
      parameters: {
        type: "object",
        properties: {
          type: {
            type: "string",
            enum: [...PRODUCT_TYPE_ENUM],
            description: "产品类型",
          },
          code: { type: "string", description: "产品代码，如 600519" },
        },
        required: ["type", "code"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_kline",
      description: "获取日 K 概要：最新收盘、区间涨跌、最高最低与最近几个交易日的数据",
      parameters: {
        type: "object",
        properties: {
          type: {
            type: "string",
            enum: [...PRODUCT_TYPE_ENUM],
            description: "产品类型",
          },
          code: { type: "string", description: "产品代码" },
          days: { type: "number", description: "回看天数（默认 30，最大 365）" },
        },
        required: ["type", "code"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_hotspots",
      description: "获取最近的市场热点 digest（标题、板块标签）",
      parameters: { ...JSON_SCHEMA },
    },
  },
  {
    type: "function",
    function: {
      name: "get_fund_holdings",
      description: "获取场外基金的最新披露重仓持股（Top10）",
      parameters: {
        type: "object",
        properties: {
          code: { type: "string", description: "场外基金代码，如 110022" },
        },
        required: ["code"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_phase_analysis",
      description:
        "获取某产品近期走势的阶段划分（上涨/下跌/震荡各段的幅度与天数）与可能相关事件，用于回答'最近为什么涨/跌'类问题",
      parameters: {
        type: "object",
        properties: {
          type: {
            type: "string",
            enum: [...PRODUCT_TYPE_ENUM],
            description: "产品类型",
          },
          code: { type: "string", description: "产品代码" },
          days: { type: "number", description: "回看天数（默认 90）" },
        },
        required: ["type", "code"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_fund_report",
      description:
        "获取场外基金的定期报告解数据：报告清单（季报/半年报/年报披露记录）与最新披露的行业配置占比",
      parameters: {
        type: "object",
        properties: {
          code: { type: "string", description: "场外基金代码，如 110022" },
        },
        required: ["code"],
      },
    },
  },
];

// L2 深度研究工具（P5 / M5：分钟级异步，与详情页按钮同一链路）
export const L2_TOOLS: LlmToolDef[] = [
  {
    type: "function",
    function: {
      name: "deep_research",
      description:
        "触发某标的的深度研究（多角色研报：技术/基本面/新闻情绪分析师 + 多空辩论 + 评级，约 2~5 分钟异步完成）。当日同一标的限一次。",
      parameters: {
        type: "object",
        properties: {
          type: {
            type: "string",
            enum: [...RESEARCH_TYPE_ENUM],
            description: "市场类型（stock=A股，us=美股）",
          },
          code: { type: "string", description: "标的代码，如 600519 或 AAPL" },
        },
        required: ["code"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_research_report",
      description: "获取某标的最近一次深度研报（评级、综合结论与降级说明）",
      parameters: {
        type: "object",
        properties: {
          type: {
            type: "string",
            enum: [...RESEARCH_TYPE_ENUM],
            description: "市场类型（stock=A股，us=美股）",
          },
          code: { type: "string", description: "标的代码" },
        },
        required: ["code"],
      },
    },
  },
];

// Agent 实际暴露给 LLM 的完整工具集（L1 即时 + L2 深度）
export const AGENT_TOOLS: LlmToolDef[] = [...L1_TOOLS, ...L2_TOOLS];

// R22 / A6：受限档案工具。刻意不放进 AGENT_TOOLS（P4 兼容红线：原有工具名逐项不变），
// 由聊天路由显式追加。模型提出的修改一律落 pending，用户确认后才生效。
export const PROFILE_TOOL: LlmToolDef = {
  type: "function",
  function: {
    name: "update_investor_profile",
    description:
      "当用户明确要求记住稳定的表达偏好或投资约束时，提出一条待确认的档案修改；不会立即生效。只接受白名单字段，不要根据推测调用。",
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["set", "clear"], description: "set=写入建议，clear=建议清除" },
        field: {
          type: "string",
          enum: [
            "experienceLevel",
            "explanationStyle",
            "responseVerbosity",
            "explainJargon",
            "investmentHorizon",
            "riskTolerance",
            "maxDrawdownPct",
            "productRestrictions",
          ],
          description: "白名单字段",
        },
        value: {
          description: "set 时的值；数字字段传数字，布尔字段传布尔值，其余传字符串",
          oneOf: [{ type: "string" }, { type: "number" }, { type: "boolean" }],
        },
        reason: { type: "string", description: "为什么建议记住（1 句话）" },
      },
      required: ["action", "field"],
    },
  },
};

// 基金专注工具集：与历史投资工具（AGENT_TOOLS）分开注册，聊天路由只注入这一组。
// 「评估事实」「个人适配」「建议快照引用」由服务端快照产出，模型不得自行编造或改算。
export const FUND_TOOLS: LlmToolDef[] = [
  {
    type: "function",
    function: {
      name: "search_funds",
      description: "按名称、代码或拼音搜索场外基金，返回匹配列表。用户只给基金名称时先查代码。",
      parameters: {
        type: "object",
        properties: {
          q: { type: "string", description: "基金名称、六位代码或拼音关键词" },
          limit: { type: "number", description: "可选，返回条数（默认 8，最大 10）" },
        },
        required: ["q"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "evaluate_fund",
      description:
        "获取并评估一只场外基金：生成或复用不可变事实快照，返回数据完整性、与用户档案/已录持仓的适配。回答基金评估或投资建议前必须调用，并引用返回的 snapshotId / evidenceUrl。缺档案或持仓时会返回 needs_information，应请用户补充而不是猜测。",
      parameters: {
        type: "object",
        properties: {
          code: { type: "string", description: "六位基金代码" },
          refresh: {
            type: "boolean",
            description: "可选；仅当用户明确要求重新取数时设 true，默认复用 6 小时内有效快照",
          },
        },
        required: ["code"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_fund_evaluation",
      description:
        "读取已保存的基金评估快照（指定 snapshotId，或该基金最新一份）。只读，不访问外部数据源；用于解释已有结论或核对历史快照。",
      parameters: {
        type: "object",
        properties: {
          code: { type: "string", description: "六位基金代码" },
          snapshotId: { type: "string", description: "可选；已有快照 id" },
        },
        required: ["code"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_fund_positions",
      description:
        "读取用户手动录入的基金持仓（份额、平均成本、确认时间）。只读；空表表示尚未录入，不等于确认零持仓；不得替用户写入或修改持仓。",
      parameters: { type: "object", properties: {}, required: [] },
    },
  },
];

const round2 = (v: number | null | undefined) =>
  v == null || !Number.isFinite(v) ? null : Math.round(v * 100) / 100;

/** 行情字段转换（代码审查修复）：Number(null)===0 会把"缺价"上报成 0 元，
 *  LLM 会据此回答"现价 0 元"。缺失一律保持 null。 */
// D1（CR7-11）导出以供单测：C4 唯一防线——缺价必须为 null 不得上报 0 元
export const numOrNull = (v: unknown): number | null => {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
};

async function toolSearchProducts(args: {
  q: string;
  type?: string;
  limit?: number;
}): Promise<ToolResult> {
  const q = String(args.q ?? "").trim();
  if (!q) return { ok: false, summary: "缺少搜索关键词 q" };
  const results = await searchProducts({
    q,
    type: args.type,
    limit: Math.min(Math.max(args.limit ?? 8, 1), 10),
  });
  return {
    ok: true,
    summary: `找到 ${results.length} 条`,
    data: results.map((r) => ({
      type: r.type,
      code: r.code,
      name: r.name,
      price: round2(r.price),
      changePct: round2(r.changePct),
      tags: r.tags.slice(0, 3),
    })),
  };
}

async function toolGetQuote(args: { type: string; code: string }): Promise<ToolResult> {
  const q = await dsGet<Record<string, unknown>>("/quote", { type: args.type, code: args.code }, 20_000);
  const price = numOrNull(q.price);
  // CR7-4/B2c：非 CNY 报价带币种单位（HKD→港币 / USD→美元），LLM 回答与 UI 同口径
  const priceSummary =
    price != null
      ? priceWithCurrency(
          `${q.name ?? args.code} 现价 ${price}`,
          typeof q.currency === "string" ? q.currency : null,
        )
      : `${q.name ?? args.code} 暂无可用报价（外部源未返回价格）`;
  return {
    ok: price != null,
    summary: priceSummary,
    data: {
      name: q.name ?? null,
      price,
      currency: typeof q.currency === "string" ? q.currency : null,
      changePct: numOrNull(q.changePct),
      open: numOrNull(q.open),
      high: numOrNull(q.high),
      low: numOrNull(q.low),
      prevClose: numOrNull(q.prevClose),
      volume: numOrNull(q.volume),
      source: q.source ?? null,
      // R22 / A2：行情时点必须来自上游。没有就返回 null，由模型明说"上游未提供"，
      // 不能拿服务器当前时间冒充行情时间。
      asOf: typeof q.asOf === "string" && q.asOf ? q.asOf : null,
    },
  };
}

async function toolGetKline(args: { type: string; code: string; days?: number }) {
  const days = Math.min(Math.max(args.days ?? 30, 5), 365);
  const range = normalizeRange(null, null);
  if ("error" in range) return { ok: false, summary: range.error };
  const start = beijingShiftDays(-days);
  const k = await getKlineRange(args.type, args.code, start, range.end);
  if (k.candles.length === 0) return { ok: false, summary: "无 K 线数据（可能外部源不可用）" };
  const first = k.candles[0];
  const last = k.candles[k.candles.length - 1];
  const pct = first.close ? ((last.close / first.close - 1) * 100).toFixed(2) : null;
  return {
    ok: true,
    summary: `${args.code} 近 ${k.candles.length} 个交易日，区间涨跌 ${pct}%`,
    data: {
      interval: "1d",
      rangeStart: first.date,
      rangeEnd: last.date,
      latestClose: round2(last.close),
      rangeChangePct: pct == null ? null : Number(pct),
      rangeHigh: round2(Math.max(...k.candles.map((c) => c.high))),
      rangeLow: round2(Math.min(...k.candles.map((c) => c.low))),
      recent: k.candles.slice(-5).map((c) => ({
        date: c.date,
        close: round2(c.close),
        volume: c.volume,
      })),
      source: k.source,
    },
  };
}

async function toolGetHotspots(): Promise<ToolResult> {
  const { rows } = await listDigests({ limit: 5 });
  if (rows.length === 0) return { ok: true, summary: "暂无热点 digest 数据" };
  const latestStamp = beijingStamp(new Date(rows[0].createdAt));
  return {
    ok: true,
    summary: `最近 ${rows.length} 条热点（最新 ${latestStamp}）`,
    data: rows.map((r) => ({
      title: r.title,
      summary: r.summary,
      boards: r.boardTags,
      sources: r.newsSources,
      sourceUrls: r.sourceUrls.slice(0, 3).map((s) => ({ url: s.url, title: s.title })),
      related: r.related.slice(0, 5).map((p) => ({ type: p.type, code: p.code, name: p.name })),
      engine: r.engine,
      degraded: r.degraded,
      note: r.note,
    })),
  };
}

async function toolGetFundHoldings(args: { code: string }) {
  const data = await dsGet<{
    degraded: boolean;
    note: string | null;
    quarter: string | null;
    holdings: { code: string; name: string; weight: number | null }[];
  }>("/fund/holdings", { code: args.code }, 30_000);
  if (data.degraded) {
    return { ok: false, summary: `重仓数据不可用（${data.note ?? "数据源缺失"}）` };
  }
  if (data.holdings.length === 0) {
    // CR10-56：DS 只在两年都明确答空时才回空数组，这是"没有股票持仓"而不是取数失败。
    return { ok: true, summary: "该基金未披露股票持仓（ETF 联接基金通常只持有目标 ETF）" };
  }
  return {
    ok: true,
    summary: `${data.quarter} 前十大重仓`,
    data: {
      // R22 / A2：披露期来自结构化字段，不再让模型从摘要里反解析。
      quarter: data.quarter,
      holdings: data.holdings.map((h) => ({
        name: h.name,
        code: h.code,
        weight: h.weight == null ? null : Math.round(h.weight * 100) / 100,
      })),
    },
  };
}

async function toolGetFundReport(args: { code: string }): Promise<ToolResult> {
  const data = await dsGet<{
    degraded: boolean;
    note: string | null;
    reports: { title: string; date: string; id: string }[];
    industry: { asOf: string; items: { name: string; weight: number }[] } | null;
    industryNote?: string | null;
  }>("/fund/report", { code: args.code }, 30_000);
  if (data.degraded || (data.reports.length === 0 && !data.industry)) {
    return { ok: false, summary: `定期报告数据不可用（${data.note ?? "未披露"}）` };
  }
  // CR10-56：报告清单成功而行业腿失败时，`industryNote` 带原因；不能再说成"未披露"。
  const industrySummary = data.industry
    ? `行业配置截至 ${data.industry.asOf}`
    : data.industryNote
      ? `行业配置获取失败（${data.industryNote}）`
      : "行业配置未披露";
  return {
    ok: true,
    summary: `报告 ${data.reports.length} 条；${industrySummary}`,
    data: {
      报告清单: data.reports.map((r) => ({ 标题: r.title, 日期: r.date })),
      行业配置: data.industry
        ? {
            截至: data.industry.asOf,
            占比: data.industry.items.map((i) => `${i.name} ${i.weight}%`),
          }
        : null,
    },
  };
}

async function toolGetPhaseAnalysis(args: { type: string; code: string; days?: number }) {
  const days = Math.min(Math.max(args.days ?? 90, 30), 365);
  const start = beijingShiftDays(-days);
  const k = await getKlineRange(args.type, args.code, start, normalizeRangeEnd());
  if (k.candles.length < 2) return { ok: false, summary: "无足够 K 线数据" };
  const rawPhases = detectPhases(k.candles);
  const phases = rawPhases.map((p) => ({
    阶段: p.label,
    时段: `${p.startDate} → ${p.endDate}`,
    幅度: `${p.changePct >= 0 ? "+" : ""}${p.changePct}%`,
    交易日: p.tradingDays,
  }));

  // R11 / PLAN M4：复用详情页同一套"阶段转折点 + 大波动日"选日逻辑，
  // 再把事件收窄到这些日期；事件只表示时间相近、可能相关，不做因果断言。
  // 事件源失败时阶段结果仍可用，缺口必须显式标注（R16）。
  const eventDates = pickEventDates(
    k.candles.map((c) => ({ date: c.date, close: c.close })),
    rawPhases.map((p) => p.endDate),
  );
  let eventsRes: EventsResult;
  try {
    eventsRes = await fetchEvents(args.type, args.code);
  } catch (e) {
    eventsRes = {
      degraded: true,
      note: `事件源不可达：${e instanceof Error ? e.message : "unknown"}`,
      byDate: {},
    };
  }
  const events = Object.entries(narrowByDates(eventsRes.byDate, eventDates))
    .flatMap(([date, items]) => items.map((it) => ({ date, title: it.title, source: it.source ?? null, url: it.url ?? null })))
    .slice(0, 30);

  return {
    ok: true,
    summary: `近 ${k.candles.length} 个交易日划分出 ${phases.length} 个阶段，可能相关事件 ${events.length} 条${
      eventsRes.degraded ? "（事件源降级）" : ""
    }`,
    data: {
      phases,
      events,
      eventsDegraded: eventsRes.degraded,
      eventsNote: eventsRes.note ?? null,
      ...(eventsRes.fromStock ? { fromStock: eventsRes.fromStock } : {}),
      ...(eventsRes.mapStatus ? { mapStatus: eventsRes.mapStatus } : {}),
      source: k.source,
      提示: "阶段为算法划分；事件仅表示日期相近、可能相关，不构成因果结论或投资建议",
    },
  };
}

// ---------- L2 深度研究工具（P5 / M5：分钟级异步，与详情页按钮同一链路） ----------

async function toolDeepResearch(
  args: { type?: string; code: string },
  context?: ToolContext,
): Promise<ToolResult> {
  const code = String(args.code ?? "").trim();
  if (!code) return { ok: false, summary: "缺少标的代码" };
  const type = String(args.type ?? (/\d{6}/.test(code) ? "stock" : "us"));
  // 进程内直调（会做当日 done 复用 / running 判重 / 每日限 1 次）
  // 会话归属只走服务端上下文：模型看不到、也无法伪造 sessionId。
  const result = await startResearch(type, code, undefined, context?.sessionId);
  if (result.status === "done") {
    return { ok: true, summary: "该标的今日研报已完成，可用 get_research_report 获取" };
  }
  if (result.status === "running") {
    return {
      ok: true,
      summary: `深度研究已启动（约 2~5 分钟）：${result.reason ?? "执行中"}。完成后可用 get_research_report 获取。`,
    };
  }
  return { ok: false, summary: `研究任务未能启动：${result.reason ?? "unknown"}` };
}

async function toolGetResearchReport(args: { type?: string; code: string }): Promise<ToolResult> {
  const code = String(args.code ?? "").trim();
  if (!code) return { ok: false, summary: "缺少标的代码" };
  const type = String(args.type ?? (/\d{6}/.test(code) ? "stock" : "us"));
  const row = await getLatestReport(type, code);
  if (!row) return { ok: false, summary: "该标的暂无研报（可先触发 deep_research）" };
  if (row.status === "running") {
    return { ok: true, summary: "深度研究执行中，稍后再用本工具获取" };
  }
  if (row.status === "failed") {
    return { ok: false, summary: `最近一次研究失败：${row.error ?? "unknown"}` };
  }
  const full = row.fullReport;
  const meta = full?.meta;
  const degraded = Boolean(meta?.degraded);
  const note = meta?.note ?? null;
  const asOf = meta?.asOf ?? row.date;
  const degradedNote = degraded ? `（降级产出：${note ?? "部分数据源不可用"}）` : "";

  // R22 / A1：不是把 fullReport 整份塞回去，而是字段级限量。
  // 追问「多空分歧是什么」「风险在哪」时，模型需要的是论点和风险本身。
  const clip = (s: unknown, n: number): string => {
    const t = String(s ?? "").trim();
    return t.length > n ? `${t.slice(0, n)}…` : t;
  };
  const analysts = (full?.analysts ?? []).slice(0, 5).map((a) => ({
    role: clip(a.role, 40),
    view: clip(a.view, 400),
    points: (a.points ?? []).slice(0, 3).map((p) => clip(p, 240)),
  }));
  const debate = {
    bull: (full?.debate?.bull ?? []).slice(0, 3).map((p) => clip(p, 300)),
    bear: (full?.debate?.bear ?? []).slice(0, 3).map((p) => clip(p, 300)),
    note: full?.debate?.note ? clip(full.debate.note, 300) : null,
  };
  const risks = (full?.risk ?? []).slice(0, 4).map((r) => clip(r, 300));

  return {
    ok: true,
    summary: `评级：${row.rating ?? "中性"}（截至 ${asOf}）。${row.summary ?? ""}${
      degraded ? `（降级产出：${note ?? "部分维度缺失"}）` : ""
    }`,
    data: {
      rating: row.rating,
      summary: row.summary,
      asOf,
      reportDate: row.date,
      degraded,
      note,
      missingAnalysts: (meta?.missingAnalysts ?? []).slice(0, 5),
      gaps: (meta?.gaps ?? []).slice(0, 6),
      sources: (meta?.sources ?? []).slice(0, 8),
      analysts,
      debate,
      risks,
      degradedNote: degradedNote || undefined,
    },
  };
}

function normalizeRangeEnd(): string {
  return beijingToday(); // B4：统一走公共 util
}

async function toolUpdateInvestorProfile(
  args: Record<string, unknown>,
  context?: ToolContext,
): Promise<ToolResult> {
  const field = String(args.field ?? "");
  if (!isProfileField(field)) {
    return { ok: false, summary: `不允许的档案字段：${field || "(空)"}` };
  }
  const action = String(args.action ?? "set");
  const value = action === "clear" ? null : args.value;
  const r = await updateInvestorProfile([{ field, value }], {
    source: "model",
    sessionId: context?.sessionId,
    reason: String(args.reason ?? "模型提出的档案修改，等待用户确认").slice(0, 300),
  });
  if (r.errors.length) {
    return { ok: false, summary: `档案建议未记录：${r.errors.join("；")}` };
  }
  if (r.pending.length === 0) {
    return { ok: true, summary: "这条偏好与现有档案相同，无需修改", data: { pending: [] } };
  }
  return {
    ok: true,
    summary: `已记录一条待确认的档案建议（${r.pending.join("、")}）。告诉用户可在聊天里确认或到设置页处理；本轮不生效。`,
    data: { pending: r.pending },
  };
}

const FUND_SUITABILITY_TEXT: Record<string, string> = {
  insufficient_data: "数据不足，暂不能给出建议",
  needs_information: "需要补充个人信息或确认资料时效",
  not_suitable: "与已填条件的硬约束冲突",
  can_discuss_conditions: "资料条件下可讨论，附条件与局限",
};

/** 给 LLM 的证据包：快照引用 + 服务端已算好的事实/缺口/适配，不发送整份原始披露。 */
function fundEvidence(view: FundEvaluationView, outcome?: FundEvaluationOutcome) {
  const identity = view.dossier.identity;
  const performance = view.dossier.performance;
  const disclosure = view.dossier.disclosure;
  return {
    snapshotId: view.id,
    evidenceUrl: `/funds/${view.code}?snapshot=${view.id}`,
    code: view.code,
    methodologyVersion: view.methodologyVersion,
    methodologyCurrent: view.methodologyVersion === FUND_METHODOLOGY_VERSION,
    createdAt: view.createdAt,
    verifiedAt: view.verifiedAt,
    ...(outcome === undefined ? {} : { outcome, reused: outcome === "reused" }),
    asOf: view.dossier.asOf,
    assessment: view.assessment,
    suitability: view.suitability,
    conditions: view.conditions,
    identity: identity
      ? {
          name: identity.name,
          fullName: identity.fullName,
          type: identity.type,
          manager: identity.manager,
          company: identity.company,
          inceptionDate: identity.inceptionDate,
          sizeText: identity.sizeText,
          sizeAsOf: identity.sizeAsOf,
          benchmark: identity.benchmark,
          trackingTarget: identity.trackingTarget,
          annualFees: identity.annualFees,
          supported: identity.supported,
          unsupportedReason: identity.unsupportedReason,
        }
      : null,
    performance: performance
      ? {
          basis: performance.basis,
          startDate: performance.startDate,
          endDate: performance.endDate,
          observations: performance.observations,
          windows: performance.windows.map((w) => ({
            key: w.key,
            label: w.label,
            startDate: w.startDate,
            endDate: w.endDate,
            spanDays: w.spanDays,
            observations: w.observations,
            totalReturnPct: w.totalReturnPct,
            annualizedReturnPct: w.annualizedReturnPct,
            annualizedVolatilityPct: w.annualizedVolatilityPct,
            maxDrawdownPct: w.maxDrawdownPct,
            drawdownPeakDate: w.drawdownPeakDate,
            drawdownTroughDate: w.drawdownTroughDate,
            recoveryDate: w.recoveryDate,
            recoveryDays: w.recoveryDays,
          })),
          dataGaps: performance.dataGaps,
          peer: performance.peer,
        }
      : null,
    disclosure: disclosure
      ? {
          holdings: disclosure.holdings
            ? { quarter: disclosure.holdings.quarter, top: disclosure.holdings.holdings.slice(0, 5) }
            : null,
          industry: disclosure.industry
            ? { asOf: disclosure.industry.asOf, top: disclosure.industry.items.slice(0, 5) }
            : null,
          reports: disclosure.reports.slice(0, 3),
          announcements: disclosure.announcements.slice(0, 4),
        }
      : null,
    gaps: view.dossier.gaps,
    sources: view.dossier.sources,
    note: view.dossier.note,
  };
}

async function toolSearchFunds(args: { q?: unknown; limit?: unknown }): Promise<ToolResult> {
  const q = String(args.q ?? "").trim();
  if (!q) return { ok: false, summary: "缺少搜索关键词 q" };
  const limit = Math.min(Math.max(Number(args.limit) || 8, 1), 10);
  const results = (await searchProducts({ q, type: "fund", limit })).filter((r) => r.type === "fund");
  return {
    ok: results.length > 0,
    summary: results.length ? `找到 ${results.length} 只基金` : "未找到匹配的基金",
    data: results.map((r) => ({ code: r.code, name: r.name, price: round2(r.price), changePct: round2(r.changePct) })),
  };
}

async function toolEvaluateFund(args: { code?: unknown; refresh?: unknown }): Promise<ToolResult> {
  const code = String(args.code ?? "").trim();
  if (!isFundCode(code)) return { ok: false, summary: "基金代码必须是 6 位数字" };
  const { snapshotId, outcome } = await evaluateFund(code, { refresh: args.refresh === true });
  const view = await getFundEvaluationById(snapshotId);
  if (!view) return { ok: false, summary: "评估快照写入后无法读取，请重试" };
  const dataStatus = view.assessment.status === "insufficient" ? "数据不足" : view.assessment.status === "partial" ? "资料部分可用" : "资料可用";
  const fit = FUND_SUITABILITY_TEXT[view.suitability.status] ?? view.suitability.status;
  const action = outcome === "reused"
    ? "本次复用近期快照"
    : outcome === "created"
      ? "本次新保存快照"
      : "数据源事实与已有快照相同，仅更新最近核验时间";
  return {
    ok: true,
    summary: `评估快照 ${view.id}（${dataStatus}；适配：${fit}；${action}；生成于 ${view.createdAt}，最近核验 ${view.verifiedAt}）`,
    data: fundEvidence(view, outcome),
  };
}

async function toolGetFundEvaluation(args: { code?: unknown; snapshotId?: unknown }): Promise<ToolResult> {
  const code = String(args.code ?? "").trim();
  if (!isFundCode(code)) return { ok: false, summary: "基金代码必须是 6 位数字" };
  const snapshotId = String(args.snapshotId ?? "").trim();
  let view: FundEvaluationView | null;
  if (snapshotId) {
    view = await getFundEvaluationById(snapshotId);
    if (view && view.code !== code) return { ok: false, summary: "该快照不属于所给基金代码" };
  } else {
    const row = await getLatestFundEvaluation(code);
    view = row ? await viewSnapshot(row) : null;
  }
  if (!view) return { ok: false, summary: "暂无已保存的评估快照，请先调用 evaluate_fund 生成" };
  const fit = FUND_SUITABILITY_TEXT[view.suitability.status] ?? view.suitability.status;
  const outdated = view.methodologyVersion !== FUND_METHODOLOGY_VERSION
    ? "；注意：该快照使用旧评估口径，仅可参考，请调用 evaluate_fund（refresh=true）重新核验后再给建议"
    : "";
  return {
    ok: true,
    summary: `读取评估快照 ${view.id}（适配：${fit}；生成于 ${view.createdAt}，最近核验 ${view.verifiedAt}；适配按当前档案/持仓重算，事实仍为该快照）${outdated}`,
    data: fundEvidence(view),
  };
}

async function toolGetFundPositions(): Promise<ToolResult> {
  const items = await listFundPositions();
  return {
    ok: true,
    summary: items.length
      ? `已录入 ${items.length} 只基金持仓`
      : "尚未录入基金持仓；空表不等于确认零持仓",
    data: { positions: items, note: "份额与平均成本由用户手动录入；平均成本口径未核实前只用于成本集中度提示，不代表市值占比" },
  };
}

export async function executeTool(
  name: string,
  args: Record<string, unknown>,
  context?: ToolContext,
): Promise<ToolResult> {
  const g = guardToolArgs(name, args);
  if ("err" in g) return { ok: false, summary: `入参不合法：${g.err}` };
  try {
    switch (name) {
      case "search_products":
        return await toolSearchProducts(g.args as { q: string; type?: string; limit?: number });
      case "get_quote":
        return await toolGetQuote(g.args as { type: string; code: string });
      case "get_kline":
        return await toolGetKline(g.args as { type: string; code: string; days?: number });
      case "get_hotspots":
        return await toolGetHotspots();
      case "get_fund_holdings":
        return await toolGetFundHoldings(g.args as { code: string });
      case "get_fund_report":
        return await toolGetFundReport(g.args as { code: string });
      case "get_phase_analysis":
        return await toolGetPhaseAnalysis(g.args as { type: string; code: string; days?: number });
      case "deep_research":
        return await toolDeepResearch(g.args as { type?: string; code: string }, context);
      case "get_research_report":
        return await toolGetResearchReport(g.args as { type?: string; code: string });
      case "update_investor_profile":
        return await toolUpdateInvestorProfile(args, context);
      case "search_funds":
        return await toolSearchFunds(g.args as { q?: unknown; limit?: unknown });
      case "evaluate_fund":
        return await toolEvaluateFund(g.args as { code?: unknown; refresh?: unknown });
      case "get_fund_evaluation":
        return await toolGetFundEvaluation(g.args as { code?: unknown; snapshotId?: unknown });
      case "get_fund_positions":
        return await toolGetFundPositions();
      default:
        return { ok: false, summary: `未知工具：${name}` };
    }
  } catch (e) {
    return { ok: false, summary: e instanceof Error ? e.message : "工具执行失败" };
  }
}
