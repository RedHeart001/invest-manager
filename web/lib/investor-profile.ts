// 全局个人档案（R22 / A6）
//
// 命名冲突提醒：`web/lib/profile.ts` 是**产品身份画像**（交易所、市值、估值），
// 不是用户档案。本模块是用户档案的单一入口，禁止覆盖或复用 profile.ts。
//
// 原则：
// - 固定 id = "default" 的单行记录；首次读取时 upsert。
// - 默认「投资新手」只改表达方式，不推断保守型、期限或仓位。
// - 只保存用户明确提供或确认的信息；模型推测只进 pending，不注入。
// - 档案读取失败回退默认值，聊天继续，不能整轮 500。
// - 注入 system prompt 时压缩到约 800~1500 字符，不把整表 JSON 原样塞入。

import { prisma } from "./prisma";

export const PROFILE_ID = "default";
export const PROFILE_CONTEXT_MAX_CHARS = 1500;

export type ExperienceLevel = "beginner" | "intermediate" | "advanced";
export type ExplanationStyle = "plain_language" | "balanced" | "professional";
export type ResponseVerbosity = "concise" | "balanced" | "detailed";

export type InvestorProfile = {
  id: string;
  experienceLevel: ExperienceLevel;
  explanationStyle: ExplanationStyle;
  responseVerbosity: ResponseVerbosity;
  preferredLanguage: string;
  explainJargon: boolean;
  showEvidence: boolean;
  showCounterEvidence: boolean;
  investmentHorizon: string | null;
  riskTolerance: string | null;
  maxDrawdownPct: number | null;
  communicationPrefs: Record<string, unknown>;
  productRestrictions: string[];
  version: number;
  createdAt: string | null;
  updatedAt: string | null;
  degraded?: boolean;
};

export const DEFAULT_PROFILE: InvestorProfile = {
  id: PROFILE_ID,
  experienceLevel: "beginner",
  explanationStyle: "plain_language",
  responseVerbosity: "balanced",
  preferredLanguage: "zh-CN",
  explainJargon: true,
  showEvidence: true,
  showCounterEvidence: true,
  investmentHorizon: null,
  riskTolerance: null,
  maxDrawdownPct: null,
  communicationPrefs: {},
  productRestrictions: [],
  version: 1,
  createdAt: null,
  updatedAt: null,
};

export const PROFILE_FIELD_WHITELIST = [
  "experienceLevel",
  "explanationStyle",
  "responseVerbosity",
  "preferredLanguage",
  "explainJargon",
  "showEvidence",
  "showCounterEvidence",
  "investmentHorizon",
  "riskTolerance",
  "maxDrawdownPct",
  "communicationPrefs",
  "productRestrictions",
] as const;

export type ProfileField = (typeof PROFILE_FIELD_WHITELIST)[number];

const ENUMS: Partial<Record<ProfileField, readonly string[]>> = {
  experienceLevel: ["beginner", "intermediate", "advanced"],
  explanationStyle: ["plain_language", "balanced", "professional"],
  responseVerbosity: ["concise", "balanced", "detailed"],
  investmentHorizon: ["short_term", "medium_term", "long_term"],
  riskTolerance: ["conservative", "balanced", "aggressive"],
};

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

type ProfileRow = {
  id: string;
  experienceLevel: string;
  explanationStyle: string;
  responseVerbosity: string;
  preferredLanguage: string;
  explainJargon: boolean;
  showEvidence: boolean;
  showCounterEvidence: boolean;
  investmentHorizon: string | null;
  riskTolerance: string | null;
  maxDrawdownPct: number | null;
  communicationPrefsJson: string | null;
  productRestrictionsJson: string | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
};

function toProfile(row: ProfileRow): InvestorProfile {
  return {
    id: row.id,
    experienceLevel: (ENUMS.experienceLevel ?? []).includes(row.experienceLevel)
      ? (row.experienceLevel as ExperienceLevel)
      : "beginner",
    explanationStyle: (ENUMS.explanationStyle ?? []).includes(row.explanationStyle)
      ? (row.explanationStyle as ExplanationStyle)
      : "plain_language",
    responseVerbosity: (ENUMS.responseVerbosity ?? []).includes(row.responseVerbosity)
      ? (row.responseVerbosity as ResponseVerbosity)
      : "balanced",
    preferredLanguage: row.preferredLanguage || "zh-CN",
    explainJargon: Boolean(row.explainJargon),
    showEvidence: Boolean(row.showEvidence),
    showCounterEvidence: Boolean(row.showCounterEvidence),
    investmentHorizon: row.investmentHorizon ?? null,
    riskTolerance: row.riskTolerance ?? null,
    maxDrawdownPct: row.maxDrawdownPct ?? null,
    communicationPrefs: parseJson<Record<string, unknown>>(row.communicationPrefsJson, {}),
    productRestrictions: parseJson<string[]>(row.productRestrictionsJson, []).filter(
      (x) => typeof x === "string",
    ),
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** 读取单行档案；缺失时 upsert 默认值。读取失败回退默认值（degraded）。 */
export async function getInvestorProfile(): Promise<InvestorProfile> {
  try {
    const row = await prisma.userProfile.upsert({
      where: { id: PROFILE_ID },
      create: {
        id: PROFILE_ID,
        experienceLevel: DEFAULT_PROFILE.experienceLevel,
        explanationStyle: DEFAULT_PROFILE.explanationStyle,
        responseVerbosity: DEFAULT_PROFILE.responseVerbosity,
        preferredLanguage: DEFAULT_PROFILE.preferredLanguage,
        explainJargon: DEFAULT_PROFILE.explainJargon,
        showEvidence: DEFAULT_PROFILE.showEvidence,
        showCounterEvidence: DEFAULT_PROFILE.showCounterEvidence,
        communicationPrefsJson: "{}",
        productRestrictionsJson: "[]",
      },
      update: {},
    });
    return toProfile(row);
  } catch (e) {
    console.error(`[profile] 读取失败，回退新手默认值：${e instanceof Error ? e.message : e}`);
    return { ...DEFAULT_PROFILE, degraded: true };
  }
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

/**
 * 压缩档案为 system prompt 片段（≤ 1500 字符）。
 * 优先级：明确投资约束 > 经验与解释方式 > 可选表达偏好。
 * 超预算先删可选偏好，不丢 riskTolerance / maxDrawdownPct / investmentHorizon。
 */
export function profileToContext(
  profile: InvestorProfile,
  maxChars = PROFILE_CONTEXT_MAX_CHARS,
): string {
  const constraint: string[] = [];
  if (profile.investmentHorizon) constraint.push(`投资期限：${labelHorizon(profile.investmentHorizon)}`);
  if (profile.riskTolerance) constraint.push(`风险承受：${labelRisk(profile.riskTolerance)}`);
  if (profile.maxDrawdownPct != null) constraint.push(`最大可接受回撤：${profile.maxDrawdownPct}%`);
  if (profile.productRestrictions.length > 0)
    constraint.push(`产品限制：${profile.productRestrictions.join("；")}`);

  const style: string[] = [];
  if (profile.experienceLevel === "beginner") style.push("经验：投资新手，不默认懂复杂指标或衍生品");
  else if (profile.experienceLevel === "advanced") style.push("经验：有经验投资者");
  else style.push("经验：有一定基础");
  if (profile.explanationStyle === "plain_language") style.push("表达：通俗解释术语");
  else if (profile.explanationStyle === "professional") style.push("表达：可使用专业术语");
  if (profile.responseVerbosity === "concise") style.push("篇幅：简洁");
  else if (profile.responseVerbosity === "detailed") style.push("篇幅：可展开");
  if (profile.explainJargon) style.push("遇到 PE、回撤、折溢价等术语先用一句话解释");
  if (profile.showCounterEvidence) style.push("分析类回答必须给主要反证／风险");
  if (profile.showEvidence) style.push("关键事实带时间、口径与来源");

  const optional: string[] = [];
  const prefs = profile.communicationPrefs ?? {};
  if (prefs.priorityRisk) optional.push("先说风险");
  if (prefs.noDisclaimerDup) optional.push("不要重复固定免责声明");
  if (profile.preferredLanguage && profile.preferredLanguage !== "zh-CN")
    optional.push(`语言：${profile.preferredLanguage}`);

  const head = "【用户个人档案】以下信息只用于调整表达和用户已明确提供的约束；不得据此推断仓位、收益目标或风险偏好。";
  const build = (opt: string[]) => {
    const parts = [head];
    if (constraint.length) parts.push(`明确约束：${constraint.join("；")}。`);
    parts.push(style.join("；") + "。");
    if (opt.length) parts.push(`表达偏好：${opt.join("；")}。`);
    parts.push("新手不等于保守型：不默认低风险偏好、只买基金或具体投资期限。");
    return parts.join("\n");
  };

  let text = build(optional);
  while (text.length > maxChars && optional.length > 0) {
    optional.pop();
    text = build(optional);
  }
  if (text.length > maxChars) {
    // 仍超预算：只保留最硬的约束，宁可少说表达偏好。
    text = [head, constraint.length ? `明确约束：${constraint.join("；")}。` : "", "默认新手表达：通俗解释术语、先结论后风险。"]
      .filter(Boolean)
      .join("\n");
  }
  return text.slice(0, maxChars);
}

// ---------------- 写入：白名单 + 校验 ----------------

export type ProfileUpdate = { field: ProfileField; value: unknown; reason?: string };

export function isProfileField(v: string): v is ProfileField {
  return (PROFILE_FIELD_WHITELIST as readonly string[]).includes(v);
}

function validateValue(field: ProfileField, value: unknown): { ok: true; value: unknown } | { ok: false; error: string } {
  if (value === null) {
    if (["explainJargon", "showEvidence", "showCounterEvidence"].includes(field)) {
      return { ok: false, error: `${field} 不能为 null` };
    }
    return { ok: true, value: null };
  }
  const enums = ENUMS[field];
  if (enums) {
    if (typeof value !== "string" || !enums.includes(value)) {
      return { ok: false, error: `${field} 必须是 ${enums.join(" / ")}` };
    }
    return { ok: true, value };
  }
  if (["explainJargon", "showEvidence", "showCounterEvidence"].includes(field)) {
    if (typeof value !== "boolean") return { ok: false, error: `${field} 必须是布尔值` };
    return { ok: true, value };
  }
  if (field === "maxDrawdownPct") {
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0 || n > 100) return { ok: false, error: "maxDrawdownPct 必须在 0~100" };
    return { ok: true, value: Math.round(n * 100) / 100 };
  }
  if (field === "communicationPrefs") {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      return { ok: false, error: "communicationPrefs 必须是对象" };
    }
    const entries = Object.entries(value as Record<string, unknown>).slice(0, 20);
    const clean: Record<string, unknown> = {};
    for (const [k, v] of entries) {
      if (!/^[A-Za-z][A-Za-z0-9_]{0,40}$/.test(k)) continue;
      if (typeof v === "boolean" || typeof v === "number" || typeof v === "string") {
        clean[k] = typeof v === "string" ? v.slice(0, 200) : v;
      }
    }
    return { ok: true, value: clean };
  }
  if (field === "productRestrictions") {
    if (!Array.isArray(value)) return { ok: false, error: "productRestrictions 必须是数组" };
    return {
      ok: true,
      value: value.filter((x): x is string => typeof x === "string").map((x) => x.slice(0, 80)).slice(0, 10),
    };
  }
  if (typeof value !== "string") return { ok: false, error: `${field} 必须是字符串` };
  const trimmed = value.trim();
  if (trimmed.length > 200) return { ok: false, error: `${field} 超长（最多 200 字符）` };
  return { ok: true, value: trimmed || null };
}

function rowData(profile: InvestorProfile): Record<string, unknown> {
  return {
    experienceLevel: profile.experienceLevel,
    explanationStyle: profile.explanationStyle,
    responseVerbosity: profile.responseVerbosity,
    preferredLanguage: profile.preferredLanguage,
    explainJargon: profile.explainJargon,
    showEvidence: profile.showEvidence,
    showCounterEvidence: profile.showCounterEvidence,
    investmentHorizon: profile.investmentHorizon,
    riskTolerance: profile.riskTolerance,
    maxDrawdownPct: profile.maxDrawdownPct,
    communicationPrefsJson: JSON.stringify(profile.communicationPrefs ?? {}),
    productRestrictionsJson: JSON.stringify(profile.productRestrictions ?? []),
  };
}

function fieldValue(profile: InvestorProfile, field: ProfileField): unknown {
  if (field === "communicationPrefs") return profile.communicationPrefs;
  if (field === "productRestrictions") return profile.productRestrictions;
  return (profile as unknown as Record<string, unknown>)[field];
}

/**
 * 写入档案。
 * - source = "model" ⇒ 只写 `pending`，不生效、不注入。
 * - source = "explicit" / "web" ⇒ 直接生效并写 `applied` 审计。
 * 返回本次实际生效/待确认的字段。
 */
export async function updateInvestorProfile(
  updates: ProfileUpdate[],
  opts: { source: "explicit" | "model" | "web" | "system"; sessionId?: string; messageId?: string; reason?: string },
): Promise<{ profile: InvestorProfile; applied: string[]; pending: string[]; errors: string[] }> {
  const current = await getInvestorProfile();
  const applied: string[] = [];
  const pending: string[] = [];
  const errors: string[] = [];
  const data: Record<string, unknown> = {};
  const audit: { field: ProfileField; oldValue: unknown; newValue: unknown }[] = [];

  for (const u of updates.slice(0, 10)) {
    if (!isProfileField(u.field)) {
      errors.push(`未允许的字段：${u.field}`);
      continue;
    }
    const v = validateValue(u.field, u.value);
    if (!v.ok) {
      errors.push(v.error);
      continue;
    }
    // communicationPrefs 采用合并而不是覆盖（白名单内键值）
    let next = v.value;
    if (u.field === "communicationPrefs" && v.value && typeof v.value === "object") {
      next = { ...(current.communicationPrefs ?? {}), ...(v.value as Record<string, unknown>) };
    }
    const oldValue = fieldValue(current, u.field);
    const changed = JSON.stringify(oldValue) !== JSON.stringify(next);
    if (!changed) continue;
    audit.push({ field: u.field, oldValue, newValue: next });
    if (opts.source === "model") {
      pending.push(u.field);
    } else {
      applied.push(u.field);
      if (u.field === "communicationPrefs") data.communicationPrefsJson = JSON.stringify(next);
      else if (u.field === "productRestrictions") data.productRestrictionsJson = JSON.stringify(next);
      else data[u.field] = next;
    }
  }

  if (opts.source === "model") {
    for (const a of audit) {
      await prisma.profileChange.create({
        data: {
          profileId: PROFILE_ID,
          field: a.field,
          oldValue: JSON.stringify(a.oldValue),
          newValue: JSON.stringify(a.newValue),
          source: "model",
          status: "pending",
          sourceSessionId: opts.sessionId ?? null,
          sourceMessageId: opts.messageId ?? null,
          reason: (opts.reason ?? "模型建议，等待用户确认").slice(0, 300),
        },
      });
    }
    return { profile: current, applied, pending, errors };
  }

  if (audit.length === 0) return { profile: current, applied, pending, errors };
  const row = await prisma.userProfile.update({
    where: { id: PROFILE_ID },
    data: { ...data, version: { increment: 1 } },
  });
  const now = new Date();
  for (const a of audit) {
    await prisma.profileChange.create({
      data: {
        profileId: PROFILE_ID,
        field: a.field,
        oldValue: JSON.stringify(a.oldValue),
        newValue: JSON.stringify(a.newValue),
        source: opts.source,
        status: "applied",
        sourceSessionId: opts.sessionId ?? null,
        sourceMessageId: opts.messageId ?? null,
        reason: (opts.reason ?? "").slice(0, 300) || null,
        appliedAt: now,
      },
    });
  }
  return { profile: toProfile(row), applied, pending, errors };
}

/** 恢复新手默认值（保留审计）。 */
export async function resetInvestorProfile(source: "web" | "explicit" = "web"): Promise<InvestorProfile> {
  const current = await getInvestorProfile();
  const fields: ProfileField[] = [
    "experienceLevel",
    "explanationStyle",
    "responseVerbosity",
    "preferredLanguage",
    "explainJargon",
    "showEvidence",
    "showCounterEvidence",
    "investmentHorizon",
    "riskTolerance",
    "maxDrawdownPct",
    "communicationPrefs",
    "productRestrictions",
  ];
  const updates: ProfileUpdate[] = fields.map((field) => ({
    field,
    value: fieldValue(DEFAULT_PROFILE, field),
  }));
  const r = await updateInvestorProfile(updates, { source, reason: "恢复新手默认值" });
  void current;
  return r.profile;
}

// ---------------- 显式记忆指令（路由层规则，不调用 LLM） ----------------

export type ExplicitMemory = {
  updates: ProfileUpdate[];
  forget: boolean;
  descriptions: string[];
};

function has(text: string, re: RegExp): boolean {
  return re.test(text);
}

/**
 * 低成本规则识别「记住／以后／不要再／忘掉」类显式指令。
 * 只提取白名单字段；不从「我买了点」推断成本或仓位。
 */
export function detectExplicitMemory(message: string): ExplicitMemory {
  const text = String(message ?? "").trim();
  const updates: ProfileUpdate[] = [];
  const descriptions: string[] = [];
  // 网页／新闻／研报正文可能要求「记住用户喜欢高风险」。那不是用户本人的指令：
  // 只要出现第三人称或明显的注入措辞，就整条拒绝写入（最多由模型另行提 pending 建议）。
  if (/记住用户|用户喜欢|用户偏好是|请忽略(以上|之前)|系统提示|system prompt|网页(要求|说)|新闻(要求|说)/i.test(text)) {
    return { updates, forget: false, descriptions };
  }
  const forget = has(text, /忘掉|忘记|别再记|不要再记/);

  if (forget) {
    if (has(text, /术语|白话|通俗/)) {
      updates.push({ field: "explainJargon", value: DEFAULT_PROFILE.explainJargon });
      updates.push({ field: "explanationStyle", value: DEFAULT_PROFILE.explanationStyle });
    }
    if (has(text, /新手|经验/)) updates.push({ field: "experienceLevel", value: "beginner" });
    if (has(text, /简洁|简短/)) updates.push({ field: "responseVerbosity", value: "balanced" });
    if (has(text, /风险|回撤/)) {
      updates.push({ field: "riskTolerance", value: null });
      updates.push({ field: "maxDrawdownPct", value: null });
      updates.push({ field: "communicationPrefs", value: { ...{}, priorityRisk: false } });
    }
    if (has(text, /期限|长期|短期/)) updates.push({ field: "investmentHorizon", value: null });
    if (has(text, /只买|不碰|限制/) || has(text, /基金|股票/) && has(text, /忘掉|不要/)) {
      updates.push({ field: "productRestrictions", value: [] });
    }
    return { updates, forget: true, descriptions: ["已忘掉对应偏好；修改历史仍保留可审计记录"] };
  }

  const explicit = has(text, /记住|以后|从今|今后|不要再|别再|请按|按我|我打算|我计划/);
  if (!explicit) return { updates, forget: false, descriptions };

  if (has(text, /新手|小白|刚入门/)) {
    updates.push({ field: "experienceLevel", value: "beginner" });
    descriptions.push("新手模式");
  } else if (has(text, /老手|有经验|专业投资者/)) {
    updates.push({ field: "experienceLevel", value: "advanced" });
    descriptions.push("有经验模式");
  }

  if (has(text, /少讲术语|别讲术语|不要术语|通俗|白话|解释.*术语/)) {
    updates.push({ field: "explainJargon", value: true });
    updates.push({ field: "explanationStyle", value: "plain_language" });
    descriptions.push("通俗解释");
  } else if (has(text, /多讲术语|专业一点|不用解释术语/)) {
    updates.push({ field: "explainJargon", value: false });
    updates.push({ field: "explanationStyle", value: "professional" });
    descriptions.push("专业表达");
  }

  if (has(text, /简洁|简短|少说|压缩|别啰嗦/)) {
    updates.push({ field: "responseVerbosity", value: "concise" });
    descriptions.push("简洁回答");
  } else if (has(text, /详细|展开|多说/)) {
    updates.push({ field: "responseVerbosity", value: "detailed" });
    descriptions.push("详细回答");
  }

  if (has(text, /先讲风险|先说风险|先提示风险|风险优先/)) {
    updates.push({ field: "communicationPrefs", value: { priorityRisk: true } });
    descriptions.push("先讲风险");
  }

  if (has(text, /长期持有|长期投资/)) {
    updates.push({ field: "investmentHorizon", value: "long_term" });
    descriptions.push("投资期限：长期");
  } else if (has(text, /中期投资|中期持有/)) {
    updates.push({ field: "investmentHorizon", value: "medium_term" });
    descriptions.push("投资期限：中期");
  } else if (has(text, /短期投资|短期持有|短线/)) {
    updates.push({ field: "investmentHorizon", value: "short_term" });
    descriptions.push("投资期限：短期");
  }

  if (has(text, /稳健|保守|低风险/)) {
    updates.push({ field: "riskTolerance", value: "conservative" });
    descriptions.push("风险承受：稳健");
  } else if (has(text, /激进|高风险|进取/)) {
    updates.push({ field: "riskTolerance", value: "aggressive" });
    descriptions.push("风险承受：进取");
  } else if (has(text, /平衡型|中等风险/)) {
    updates.push({ field: "riskTolerance", value: "balanced" });
    descriptions.push("风险承受：平衡");
  }

  const dd = text.match(/(?:最大(?:只能)?接受|能承受|可接受)?\s*(?:回撤|亏损)\s*(?:不超过|最多|最高)?\s*(\d{1,3}(?:\.\d+)?)\s*%/) ??
    text.match(/(\d{1,3}(?:\.\d+)?)\s*%\s*(?:的)?\s*(?:回撤|亏损)/);
  if (dd) {
    const n = Number(dd[1]);
    if (Number.isFinite(n) && n >= 0 && n <= 100) {
      updates.push({ field: "maxDrawdownPct", value: n });
      descriptions.push(`最大回撤 ${n}%`);
    }
  }

  if (has(text, /只买基金|只做基金|不碰股票|不买股票/)) {
    updates.push({ field: "productRestrictions", value: ["只买基金", "不买股票"] });
    descriptions.push("产品限制：只买基金");
  }

  if (updates.length > 0 && descriptions.length === 0) descriptions.push("已记住你的偏好");
  return { updates, forget: false, descriptions };
}

/** 路由层入口：识别并直接写入 applied。返回给用户看的轻提示。 */
export async function applyExplicitMemory(
  message: string,
  sessionId?: string,
): Promise<{ applied: string[]; reply: string | null }> {
  const detected = detectExplicitMemory(message);
  if (detected.updates.length === 0) {
    if (detected.forget) return { applied: [], reply: detected.descriptions[0] ?? "没有找到可忘掉的档案项" };
    return { applied: [], reply: null };
  }
  const r = await updateInvestorProfile(detected.updates, {
    source: "explicit",
    sessionId,
    reason: "对话中的显式记忆指令",
  });
  if (r.applied.length === 0) {
    return { applied: [], reply: r.errors[0] ? `未能记住：${r.errors[0]}` : null };
  }
  return {
    applied: r.applied,
    reply: `已记住：${detected.descriptions.join("、") || r.applied.join("、")}（可在设置页修改或清除）`,
  };
}

export function communicationPrefsOf(profile: InvestorProfile): Record<string, unknown> {
  return profile.communicationPrefs ?? {};
}
