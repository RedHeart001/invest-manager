// 摘要卡的**同构**类型与解析（批 3）
//
// 为什么单独一个文件：卡片要同时被服务端（`chat-summary.ts` 生成／落库）和
// 客户端（`ChatUI.tsx` 渲染／重放）使用。`chat-summary.ts` 依赖
// `decision-context.ts` → `prisma`，客户端一旦 import 它就会把 Prisma 打进浏览器 bundle。
// 故把**纯数据形状与解析**放这里，零依赖；服务端逻辑在 `chat-summary.ts`。

export const SUMMARY_VERSION = 1;

/** 卡片种类。加新类别＝这里加一项 + `chat-summary.ts` 的注册表加一项。 */
export type SummaryKind = "decision";

/** 决策卡九分区，对应 AI-ENHANCEMENTS §4.3.2 的「至少包含」清单。 */
export type DecisionCard = {
  conclusion: string;
  fit: string;
  known: string[];
  missing: string[];
  evidence: string[];
  alternatives: string[];
  risks: string[];
  invalidatedBy: string[];
  nextSteps: string[];
};

/**
 * 落库信封。`v` 管字段演进（读取侧见 `v > SUMMARY_VERSION` 即跳过渲染），
 * `kind` 管类别演进：**不认识的 kind 由 `parseStoredSummary` 解析成 `null`**，
 * 因此这里的联合只在「已实现类别」上展开——加新类别时在这里加一个分支。
 */
export type StoredSummary = {
  v: typeof SUMMARY_VERSION;
  kind: "decision";
  asOf: string;
  card: DecisionCard;
};

export const DECISION_CARD_KEYS = [
  "conclusion",
  "fit",
  "known",
  "missing",
  "evidence",
  "alternatives",
  "risks",
  "invalidatedBy",
  "nextSteps",
] as const;

type ParseResult = { ok: true; card: DecisionCard } | { ok: false; reason: string };

function strList(v: unknown, max = 5, maxChars = 120): string[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((x): x is string => typeof x === "string")
    .map((x) => x.trim())
    .filter(Boolean)
    .slice(0, max)
    .map((x) => (x.length > maxChars ? `${x.slice(0, maxChars)}…` : x));
}

function str(v: unknown, maxChars: number): string {
  if (typeof v !== "string") return "";
  const t = v.trim();
  return t.length > maxChars ? `${t.slice(0, maxChars)}…` : t;
}

/**
 * 解析模型输出为决策卡。容错风格照 `parseDecisionContext`：
 * 逐字段类型校验，关键字段（`conclusion`）为空即判失败——**不返回半张空卡**，
 * 因为空卡比没有卡更容易被读成「这轮没有结论」。
 */
export function parseDecisionCard(raw: unknown): ParseResult {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, reason: "模型输出不是 JSON 对象" };
  }
  const o = raw as Record<string, unknown>;
  const card: DecisionCard = {
    conclusion: str(o.conclusion, 200),
    fit: str(o.fit, 300),
    known: strList(o.known),
    missing: strList(o.missing),
    evidence: strList(o.evidence),
    alternatives: strList(o.alternatives),
    risks: strList(o.risks),
    invalidatedBy: strList(o.invalidatedBy),
    nextSteps: strList(o.nextSteps),
  };
  if (!card.conclusion) return { ok: false, reason: "模型未给出结论" };
  return { ok: true, card };
}

/**
 * 读取侧解析：坏 JSON／未知形状一律 `null`（卡片是派生视图，缺了不影响正文）。
 * 更高版本或不认识的 kind 也返回 `null`——前端因此自然不渲染，不报错。
 */
export function parseStoredSummary(raw: unknown): StoredSummary | null {
  let v: unknown = raw;
  if (typeof raw === "string") {
    try {
      v = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (typeof o.v !== "number" || typeof o.kind !== "string") return null;
  if (o.v > SUMMARY_VERSION) return null; // 未来版本：跳过渲染，不猜字段
  if (o.kind === "decision") {
    const parsed = parseDecisionCard(o.card);
    if (!parsed.ok) return null;
    return {
      v: SUMMARY_VERSION,
      kind: "decision",
      asOf: typeof o.asOf === "string" ? o.asOf : "",
      card: parsed.card,
    };
  }
  return null; // 未知 kind：前向兼容，不渲染
}
