// 会话决策上下文（R22 / A7）
//
// 与全局档案的分工：
// - 全局档案只存稳定表达偏好和用户明确提供的投资约束；
// - 本模块存**本次会话**的标的、成本、仓位、期限、约束、缺失项与上次结论。
//
// 硬规则：
// - 只保存用户明确提供或确认的信息；不从「我买了点」推断成本或仓位。
// - 普通行情查询不触发，也不追问风险偏好。
// - 上下文随会话保存，长历史被裁剪时仍通过 system prompt 注入。

import { prisma } from "./prisma";

export type DecisionContext = {
  task?: "evaluate" | "hold_review" | "buy_candidate" | "sell_review" | "compare";
  subjects: { type: string; code: string; name?: string }[];
  profileVersion?: number;
  horizon?: string;
  riskTolerance?: string;
  maxDrawdownPct?: number;
  position?: {
    cost?: number;
    weightPct?: number;
    held?: boolean;
  };
  constraints: string[];
  missing: string[];
  lastConclusion?: {
    summary: string;
    invalidatedBy: string[];
    asOf: string;
  };
  updatedAt: string;
};

export function emptyDecisionContext(): DecisionContext {
  return {
    subjects: [],
    constraints: [],
    missing: [],
    updatedAt: new Date().toISOString(),
  };
}

export function parseDecisionContext(raw: string | null | undefined): DecisionContext | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<DecisionContext>;
    if (!v || typeof v !== "object") return null;
    return {
      task: v.task,
      subjects: Array.isArray(v.subjects)
        ? v.subjects
            .filter((s) => s && typeof s.code === "string")
            .slice(0, 8)
            .map((s) => ({ type: String(s.type ?? "stock"), code: String(s.code), name: s.name ? String(s.name) : undefined }))
        : [],
      profileVersion: typeof v.profileVersion === "number" ? v.profileVersion : undefined,
      horizon: typeof v.horizon === "string" ? v.horizon : undefined,
      riskTolerance: typeof v.riskTolerance === "string" ? v.riskTolerance : undefined,
      maxDrawdownPct: typeof v.maxDrawdownPct === "number" ? v.maxDrawdownPct : undefined,
      position:
        v.position && typeof v.position === "object"
          ? {
              cost: typeof v.position.cost === "number" ? v.position.cost : undefined,
              weightPct: typeof v.position.weightPct === "number" ? v.position.weightPct : undefined,
              held: typeof v.position.held === "boolean" ? v.position.held : undefined,
            }
          : undefined,
      constraints: Array.isArray(v.constraints) ? v.constraints.filter((x) => typeof x === "string").slice(0, 10) : [],
      missing: Array.isArray(v.missing) ? v.missing.filter((x) => typeof x === "string").slice(0, 10) : [],
      lastConclusion:
        v.lastConclusion && typeof v.lastConclusion.summary === "string"
          ? {
              summary: v.lastConclusion.summary.slice(0, 600),
              invalidatedBy: Array.isArray(v.lastConclusion.invalidatedBy)
                ? v.lastConclusion.invalidatedBy.filter((x) => typeof x === "string").slice(0, 6)
                : [],
              asOf: typeof v.lastConclusion.asOf === "string" ? v.lastConclusion.asOf : new Date().toISOString(),
            }
          : undefined,
      updatedAt: typeof v.updatedAt === "string" ? v.updatedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

/** 普通行情查询不触发决策上下文。 */
export function isDecisionRequest(message: string): boolean {
  const text = String(message ?? "");
  if (!text.trim()) return false;
  if (/^(多少钱|现价|价格|最新价|涨了多少|跌了多少|行情)/.test(text.trim())) return false;
  return /该不该|能不能买|值不值得|要不要|持有|加仓|减仓|卖出|买入|比较|评估|换仓|仓位|止盈|止损|风险|回撤|长期|短期|资产配置|组合配置/.test(
    text,
  );
}

function inferTask(text: string): DecisionContext["task"] | undefined {
  if (/比较|对比|哪个好/.test(text)) return "compare";
  if (/卖出|减仓|止盈|止损/.test(text)) return "sell_review";
  if (/持有|继续拿|要不要卖/.test(text)) return "hold_review";
  if (/该不该买|能不能买|值得买|买入|加仓/.test(text)) return "buy_candidate";
  if (/评估|分析|怎么看|风险/.test(text)) return "evaluate";
  return undefined;
}

function clip(s: string, n = 240): string {
  return s.length > n ? `${s.slice(0, n)}…` : s;
}

/**
 * 从本轮消息抽取决策上下文。只做规则抽取，不调用 LLM。
 * `existing` 中的信息保留；本轮明确提供的新信息覆盖。
 */
export function extractDecisionContext(
  message: string,
  existing?: DecisionContext | null,
  opts: { type?: string; code?: string; name?: string } = {},
): DecisionContext | null {
  const text = String(message ?? "").trim();
  if (!text || !isDecisionRequest(text)) return existing ?? null;

  const base: DecisionContext = {
    ...(existing ?? emptyDecisionContext()),
    subjects: [...(existing?.subjects ?? [])],
    constraints: [...(existing?.constraints ?? [])],
    missing: [...(existing?.missing ?? [])],
    updatedAt: new Date().toISOString(),
  };
  base.task = inferTask(text) ?? base.task;

  // 标的：用户直接给出的 6 位 A 股代码；名称不做猜测。
  const codes = [...text.matchAll(/(?<!\d)(\d{6})(?!\d)/g)].map((m) => m[1]).slice(0, 4);
  for (const code of codes) {
    if (!base.subjects.some((s) => s.code === code)) base.subjects.push({ type: "stock", code });
  }
  if (opts.code && !base.subjects.some((s) => s.code === opts.code)) {
    base.subjects.push({ type: opts.type ?? "stock", code: opts.code, name: opts.name });
  }

  if (/长期持有|长期投资|长期/.test(text)) base.horizon = "long_term";
  else if (/中期/.test(text)) base.horizon = "medium_term";
  else if (/短期|短线/.test(text)) base.horizon = "short_term";
  const years = text.match(/(\d{1,2})\s*年(?:以上|左右|持有|投资)?/);
  if (years) base.horizon = `${years[1]}y`;

  if (/稳健|保守|低风险/.test(text)) base.riskTolerance = "conservative";
  else if (/激进|高风险|进取/.test(text)) base.riskTolerance = "aggressive";
  else if (/平衡型|中等风险/.test(text)) base.riskTolerance = "balanced";

  const dd = text.match(/(?:最大(?:只能)?接受|能承受|可接受)?\s*(?:回撤|亏损)\s*(?:不超过|最多|最高)?\s*(\d{1,3}(?:\.\d+)?)\s*%/) ??
    text.match(/(\d{1,3}(?:\.\d+)?)\s*%\s*(?:的)?\s*(?:回撤|亏损)/);
  if (dd) {
    const n = Number(dd[1]);
    if (Number.isFinite(n) && n >= 0 && n <= 100) base.maxDrawdownPct = n;
  }

  // 成本 / 仓位 / 持有状态：只有明确数字或明确「持有」才写。
  const cost = text.match(/成本(?:价)?\s*(?:是|为|在)?\s*(\d+(?:\.\d+)?)/);
  const weight = text.match(/(?:仓位|持仓(?:占比)?)\s*(?:是|为|在)?\s*(\d{1,3}(?:\.\d+)?)\s*%/);
  const held = /已经?持有|目前持有|手里有|已经?买入|已经?买了(?!点)/.test(text);
  if (cost || weight || held) {
    base.position = { ...(base.position ?? {}) };
    if (cost) base.position.cost = Number(cost[1]);
    if (weight) base.position.weightPct = Math.min(100, Number(weight[1]));
    if (held) base.position.held = true;
  }

  // 约束：明确说「不要／只／必须／不能」的短句，最多 5 条。
  const sentences = text.split(/[。；;\n]/).map((s) => s.trim()).filter(Boolean);
  for (const s of sentences) {
    if (/(不要|不能|只买|只做|必须|不超过|不考虑)/.test(s) && s.length <= 120) {
      const c = clip(s, 120);
      if (!base.constraints.includes(c)) base.constraints.push(c);
    }
  }
  base.constraints = base.constraints.slice(-8);

  const last = text.match(/上次(?:的)?结论(?:是|为)?[：:]?\s*([^。\n]{4,300})/);
  if (last) {
    const summary = clip(
      last[1]
        .split(/失效条件/)[0]
        .replace(/[，,；;]\s*$/, "")
        .trim(),
      300,
    );
    base.lastConclusion = {
      summary,
      invalidatedBy: base.lastConclusion?.invalidatedBy ?? [],
      asOf: new Date().toISOString(),
    };
  }
  const invalid = text.match(/(?:失效条件|什么情况下失效)(?:是|为)?[：:]?\s*([^。\n]{2,200})/);
  if (invalid) {
    base.lastConclusion = base.lastConclusion ?? {
      summary: "",
      invalidatedBy: [],
      asOf: new Date().toISOString(),
    };
    base.lastConclusion.invalidatedBy = [clip(invalid[1], 200)];
  }

  // 缺失项：只列会改变结论的项目。
  const missing: string[] = [];
  if (!base.horizon && !base.position?.held) missing.push("投资期限");
  if (!base.riskTolerance && base.maxDrawdownPct == null) missing.push("风险承受或最大回撤");
  if ((base.task === "buy_candidate" || base.task === "hold_review" || base.task === "sell_review") && base.position?.weightPct == null) {
    missing.push("组合权重／仓位");
  }
  base.missing = missing;
  return base;
}

function labelHorizon(v: string): string {
  const map: Record<string, string> = {
    short_term: "短期",
    medium_term: "中期",
    long_term: "长期",
  };
  return map[v] ?? v;
}

function labelRisk(v: string): string {
  const map: Record<string, string> = {
    conservative: "稳健／低风险",
    balanced: "平衡／中等风险",
    aggressive: "进取／较高风险",
  };
  return map[v] ?? v;
}

export function decisionContextToPrompt(ctx: DecisionContext | null): string {
  if (!ctx) return "";
  const parts: string[] = [
    "【本次会话决策上下文】只使用下列用户明确提供的信息；未提供的不要补全或猜测。",
  ];
  if (ctx.task) parts.push(`任务类型：${ctx.task}`);
  if (ctx.subjects.length) {
    parts.push(
      `标的：${ctx.subjects.map((s) => `${s.name ?? ""}${s.code}(${s.type})`).join("、")}`,
    );
  }
  if (ctx.horizon) parts.push(`期限：${labelHorizon(ctx.horizon)}（${ctx.horizon}）`);
  if (ctx.riskTolerance) parts.push(`风险承受：${labelRisk(ctx.riskTolerance)}（${ctx.riskTolerance}）`);
  if (ctx.maxDrawdownPct != null) parts.push(`最大回撤：${ctx.maxDrawdownPct}%`);
  const needsWeight =
    ctx.task === "buy_candidate" || ctx.task === "hold_review" || ctx.task === "sell_review";
  if (ctx.position && (ctx.position.cost != null || ctx.position.weightPct != null || ctx.position.held != null)) {
    const p: string[] = [];
    if (ctx.position.cost != null) p.push(`成本 ${ctx.position.cost}`);
    if (ctx.position.weightPct != null) p.push(`仓位 ${ctx.position.weightPct}%`);
    else p.push("组合权重未提供（不得编造具体仓位比例）");
    if (ctx.position.held != null) p.push(ctx.position.held ? "已持有" : "未持有");
    parts.push(`持仓：${p.join("；")}`);
  } else if (needsWeight) {
    parts.push("持仓：组合权重未提供（不得编造具体仓位比例）");
  }
  if (ctx.constraints.length) parts.push(`约束：${ctx.constraints.join("；")}`);
  if (ctx.missing.length) parts.push(`缺失信息：${ctx.missing.join("、")}（说明它影响哪一步判断，不要先问完所有问题）`);
  if (ctx.lastConclusion?.summary) {
    parts.push(`上次结论：${ctx.lastConclusion.summary}`);
    if (ctx.lastConclusion.invalidatedBy.length) {
      parts.push(`失效条件：${ctx.lastConclusion.invalidatedBy.join("；")}`);
    }
  }
  parts.push("若本条只是简单行情查询，忽略本段，不追问风险偏好。");
  return parts.join("\n");
}

/** 合并决策上下文（newer 覆盖 older 的已提供字段，数组去重）。 */
export function mergeDecisionContext(
  older: DecisionContext | null | undefined,
  newer: DecisionContext | null | undefined,
): DecisionContext | null {
  if (!older) return newer ?? null;
  if (!newer) return older;
  const subjects = [...older.subjects];
  for (const s of newer.subjects) {
    if (!subjects.some((x) => x.code === s.code && x.type === s.type)) subjects.push(s);
  }
  return {
    ...older,
    ...newer,
    subjects: subjects.slice(0, 8),
    position: newer.position ? { ...(older.position ?? {}), ...newer.position } : older.position,
    constraints: [...new Set([...older.constraints, ...newer.constraints])].slice(-8),
    missing: newer.missing,
    lastConclusion: newer.lastConclusion ?? older.lastConclusion,
    updatedAt: new Date().toISOString(),
  };
}

export async function saveDecisionContext(sessionId: string, ctx: DecisionContext | null): Promise<void> {
  if (!sessionId || !ctx) return;
  try {
    await prisma.chatSession.update({
      where: { id: sessionId },
      data: { decisionContext: JSON.stringify(ctx) },
    });
  } catch (e) {
    // 决策上下文失败不能阻塞对话；它只是增强，不是事实源。
    console.error(`[chat] decisionContext 保存失败：${e instanceof Error ? e.message : e}`);
  }
}
