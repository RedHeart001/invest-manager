// 基金事实 → 可追溯评价 → 与个人条件的适配。
// 三件事刻意分开：事实缺失、风险不匹配、资料未填写互不冒充；不产生单一总分。

export const FUND_METHODOLOGY_VERSION = "fund-facts-v1";
export const FUND_STALE_DAYS = 10;
export const FUND_PEER_MIN_SAMPLE = 20;

export type FundDossierStatus = "ok" | "partial" | "unavailable";

export type FundAnnualFees = {
  managementPct: number | null;
  custodianPct: number | null;
  salesServicePct: number | null;
};

export type FundIdentity = {
  fullName: string | null;
  name: string | null;
  type: string | null;
  inceptionDate: string | null;
  sizeText: string | null;
  sizeAsOf: string | null;
  manager: string | null;
  company: string | null;
  custodian: string | null;
  benchmark: string | null;
  trackingTarget: string | null;
  annualFees: FundAnnualFees;
  supported: boolean | null;
  unsupportedReason: string | null;
};

export type FundWindowKey = "1y" | "3y" | "sinceInception";

export type FundWindow = {
  key: FundWindowKey;
  label: string;
  startDate: string | null;
  endDate: string | null;
  spanDays: number;
  totalReturnPct: number | null;
  annualizedReturnPct: number | null;
  annualizedVolatilityPct: number | null;
  maxDrawdownPct: number | null;
  drawdownPeakDate: string | null;
  drawdownTroughDate: string | null;
  recoveryDate: string | null;
  recoveryDays: number | null;
  observations: number;
};

export type FundDataGap = { date: string | null; reason: string };

export type FundPeer = {
  group: string;
  asOf: string | null;
  sampleSize: number;
  sampleSizes: { oneYear: number; threeYear: number; sinceInception: number };
  percentiles: { oneYearPct: number | null; threeYearPct: number | null; sinceInceptionPct: number | null };
};

export type FundPerformance = {
  basis: string;
  startDate: string | null;
  endDate: string | null;
  observations: number;
  windows: FundWindow[];
  dataGaps: FundDataGap[];
  peer: FundPeer | null;
};

export type FundHolding = { code: string; name: string; weight: number | null };
export type FundIndustry = { name: string; weight: number };

export type FundDisclosure = {
  holdings: { quarter: string | null; holdings: FundHolding[] } | null;
  industry: { asOf: string | null; items: FundIndustry[] } | null;
  reports: { title: string; date: string; id: string }[];
  announcements: {
    title: string;
    date: string;
    reportId: string;
    category: string;
    listUrl: string;
    sourceName: string;
  }[];
};

export type FundDossier = {
  code: string;
  asOf: string | null;
  status: FundDossierStatus;
  degraded: boolean;
  note: string | null;
  source: string;
  identity: FundIdentity | null;
  performance: FundPerformance | null;
  disclosure: FundDisclosure | null;
  gaps: string[];
  sources: string[];
};

export type FundAssessmentStatus = "ok" | "partial" | "insufficient";

export type FundAssessment = {
  methodologyVersion: string;
  status: FundAssessmentStatus;
  dataAsOf: string | null;
  /** 数据层面为何不能用于建议（非个人适配） */
  blockers: string[];
  /** 仍可展示但必须同时显示的局限 */
  caveats: string[];
};

export type FitProfile = {
  investmentHorizon: string | null;
  riskTolerance: string | null;
  maxDrawdownPct: number | null;
  productRestrictions?: string[];
  degraded?: boolean;
};

export type FitPosition = { code: string; shares: number; avgCost: number | null };

export type SuitabilityCode = "riskTolerance" | "investmentHorizon" | "maxDrawdownPct" | "holdings" | "profile";

export type SuitabilityReason = {
  code: "data" | "staleness" | "horizon" | "risk" | "drawdown" | "restriction" | "concentration" | "profile";
  severity: "blocker" | "warning" | "info";
  message: string;
};

export type FundSuitability = {
  status: "insufficient_data" | "needs_information" | "not_suitable" | "can_discuss_conditions";
  missing: SuitabilityCode[];
  reasons: SuitabilityReason[];
};

const FUND_CODE_RE = /^\d{6}$/;

export function isFundCode(v: unknown): v is string {
  return typeof v === "string" && FUND_CODE_RE.test(v);
}

export function isFinitePct(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function failDossier(path: string, expected: string): never {
  throw new Error(`基金事实格式无效：${path} 应为${expected}`);
}

function recordAt(v: unknown, path: string): Record<string, unknown> {
  if (v == null || typeof v !== "object" || Array.isArray(v)) failDossier(path, "对象");
  return v as Record<string, unknown>;
}

function stringAt(v: unknown, path: string): string {
  if (typeof v !== "string") failDossier(path, "字符串");
  return v;
}

function nullableStringAt(v: unknown, path: string): string | null {
  if (v === undefined) failDossier(path, "字符串或 null（字段不能缺失）");
  if (v !== null && typeof v !== "string") failDossier(path, "字符串或 null");
  return v as string | null;
}

function booleanAt(v: unknown, path: string): boolean {
  if (typeof v !== "boolean") failDossier(path, "布尔值");
  return v;
}

function finiteNumberAt(v: unknown, path: string, opts: { integer?: boolean; min?: number; max?: number } = {}): number {
  if (typeof v !== "number" || !Number.isFinite(v)) failDossier(path, "有限数值");
  if (opts.integer && !Number.isInteger(v)) failDossier(path, "整数");
  if (opts.min != null && v < opts.min) failDossier(path, `不小于 ${opts.min} 的数值`);
  if (opts.max != null && v > opts.max) failDossier(path, `不大于 ${opts.max} 的数值`);
  return v;
}

function nullableNumberAt(v: unknown, path: string, opts: { integer?: boolean; min?: number; max?: number } = {}): number | null {
  if (v === undefined) failDossier(path, "有限数值或 null（字段不能缺失）");
  if (v === null) return null;
  return finiteNumberAt(v, path, opts);
}

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function isValidDateString(v: string): boolean {
  const m = ISO_DATE_RE.exec(v);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

function dateAt(v: unknown, path: string, nullable = true): string | null {
  if (v === undefined) failDossier(path, nullable ? "有效的 YYYY-MM-DD 日期或 null（字段不能缺失）" : "YYYY-MM-DD 日期");
  if (v === null) return nullable ? null : failDossier(path, "YYYY-MM-DD 日期");
  if (typeof v !== "string" || !isValidDateString(v)) failDossier(path, "有效的 YYYY-MM-DD 日期");
  return v;
}

function stringArrayAt(v: unknown, path: string): string[] {
  if (!Array.isArray(v)) failDossier(path, "字符串数组");
  v.forEach((item, i) => stringAt(item, `${path}[${i}]`));
  return v as string[];
}

function validateIdentity(raw: unknown): void {
  const p = "identity";
  const id = recordAt(raw, p);
  for (const key of [
    "fullName", "name", "type", "sizeText", "sizeAsOf", "manager", "company", "custodian",
    "benchmark", "trackingTarget", "unsupportedReason",
  ] as const) {
    nullableStringAt(id[key], `${p}.${key}`);
  }
  dateAt(id.inceptionDate, `${p}.inceptionDate`);
  const fees = recordAt(id.annualFees, `${p}.annualFees`);
  for (const key of ["managementPct", "custodianPct", "salesServicePct"] as const) {
    nullableNumberAt(fees[key], `${p}.annualFees.${key}`, { min: 0 });
  }
  if (!("supported" in id) || (id.supported !== null && typeof id.supported !== "boolean")) failDossier(`${p}.supported`, "布尔值或 null");
}

const WINDOW_KEYS = new Set(["1y", "3y", "sinceInception"]);
const PERFORMANCE_BASIS = "dividend_reinvested_nav_growth";

function validateWindow(raw: unknown, path: string, seen: Set<string>): void {
  const w = recordAt(raw, path);
  if (typeof w.key !== "string" || !WINDOW_KEYS.has(w.key)) failDossier(`${path}.key`, "1y、3y 或 sinceInception");
  if (seen.has(w.key)) failDossier(`${path}.key`, "不重复的窗口键");
  seen.add(w.key);
  stringAt(w.label, `${path}.label`);
  dateAt(w.startDate, `${path}.startDate`);
  dateAt(w.endDate, `${path}.endDate`);
  finiteNumberAt(w.spanDays, `${path}.spanDays`, { integer: true, min: 0 });
  for (const key of ["totalReturnPct", "annualizedReturnPct"] as const) {
    nullableNumberAt(w[key], `${path}.${key}`);
  }
  for (const key of ["annualizedVolatilityPct", "maxDrawdownPct"] as const) {
    nullableNumberAt(w[key], `${path}.${key}`, { min: 0 });
  }
  for (const key of ["drawdownPeakDate", "drawdownTroughDate", "recoveryDate"] as const) {
    dateAt(w[key], `${path}.${key}`);
  }
  nullableNumberAt(w.recoveryDays, `${path}.recoveryDays`, { integer: true, min: 0 });
  finiteNumberAt(w.observations, `${path}.observations`, { integer: true, min: 0 });
}

function validatePerformance(raw: unknown): void {
  const p = "performance";
  const perf = recordAt(raw, p);
  if (perf.basis !== PERFORMANCE_BASIS) failDossier(`${p}.basis`, PERFORMANCE_BASIS);
  dateAt(perf.startDate, `${p}.startDate`);
  dateAt(perf.endDate, `${p}.endDate`);
  finiteNumberAt(perf.observations, `${p}.observations`, { integer: true, min: 0 });
  if (!Array.isArray(perf.windows)) failDossier(`${p}.windows`, "数组");
  const seen = new Set<string>();
  perf.windows.forEach((w, i) => validateWindow(w, `${p}.windows[${i}]`, seen));
  if (!Array.isArray(perf.dataGaps)) failDossier(`${p}.dataGaps`, "数组");
  perf.dataGaps.forEach((g, i) => {
    const gap = recordAt(g, `${p}.dataGaps[${i}]`);
    dateAt(gap.date, `${p}.dataGaps[${i}].date`);
    stringAt(gap.reason, `${p}.dataGaps[${i}].reason`);
  });
  if (!("peer" in perf)) failDossier(`${p}.peer`, "同类数据对象或 null（字段不能缺失）");
  if (perf.peer !== null) {
    const peer = recordAt(perf.peer, `${p}.peer`);
    stringAt(peer.group, `${p}.peer.group`);
    dateAt(peer.asOf, `${p}.peer.asOf`);
    finiteNumberAt(peer.sampleSize, `${p}.peer.sampleSize`, { integer: true, min: 0 });
    const sizes = recordAt(peer.sampleSizes, `${p}.peer.sampleSizes`);
    for (const key of ["oneYear", "threeYear", "sinceInception"] as const) {
      finiteNumberAt(sizes[key], `${p}.peer.sampleSizes.${key}`, { integer: true, min: 0 });
    }
    const pct = recordAt(peer.percentiles, `${p}.peer.percentiles`);
    for (const key of ["oneYearPct", "threeYearPct", "sinceInceptionPct"] as const) {
      nullableNumberAt(pct[key], `${p}.peer.percentiles.${key}`, { min: 0, max: 100 });
    }
  }
}

function validateDisclosure(raw: unknown): void {
  const p = "disclosure";
  const d = recordAt(raw, p);
  if (!("holdings" in d)) failDossier(`${p}.holdings`, "重仓披露对象或 null（字段不能缺失）");
  if (!("industry" in d)) failDossier(`${p}.industry`, "行业披露对象或 null（字段不能缺失）");
  if (d.holdings !== null) {
    const h = recordAt(d.holdings, `${p}.holdings`);
    nullableStringAt(h.quarter, `${p}.holdings.quarter`);
    if (!Array.isArray(h.holdings)) failDossier(`${p}.holdings.holdings`, "数组");
    h.holdings.forEach((item, i) => {
      const ip = `${p}.holdings.holdings[${i}]`;
      const hh = recordAt(item, ip);
      stringAt(hh.code, `${ip}.code`);
      stringAt(hh.name, `${ip}.name`);
      nullableNumberAt(hh.weight, `${ip}.weight`, { min: 0 });
    });
  }
  if (d.industry !== null) {
    const ind = recordAt(d.industry, `${p}.industry`);
    nullableStringAt(ind.asOf, `${p}.industry.asOf`);
    if (!Array.isArray(ind.items)) failDossier(`${p}.industry.items`, "数组");
    ind.items.forEach((item, i) => {
      const ip = `${p}.industry.items[${i}]`;
      const it = recordAt(item, ip);
      stringAt(it.name, `${ip}.name`);
      finiteNumberAt(it.weight, `${ip}.weight`, { min: 0 });
    });
  }
  if (!Array.isArray(d.reports)) failDossier(`${p}.reports`, "数组");
  d.reports.forEach((item, i) => {
    const rp = `${p}.reports[${i}]`;
    const r = recordAt(item, rp);
    stringAt(r.title, `${rp}.title`);
    stringAt(r.date, `${rp}.date`);
    stringAt(r.id, `${rp}.id`);
  });
  if (!Array.isArray(d.announcements)) failDossier(`${p}.announcements`, "数组");
  d.announcements.forEach((item, i) => {
    const ap = `${p}.announcements[${i}]`;
    const a = recordAt(item, ap);
    for (const key of ["title", "date", "reportId", "category", "listUrl", "sourceName"] as const) {
      stringAt(a[key], `${ap}.${key}`);
    }
  });
}

/** 服务端响应的完整边界校验；不补造缺失字段，不把结构漂移带进页面。 */
export function assertFundDossier(raw: unknown, code: string): FundDossier {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("基金事实响应不是对象");
  const d = raw as Partial<FundDossier>;
  if (d.code !== code) throw new Error("基金事实响应的代码与请求不一致");
  if (!["ok", "partial", "unavailable"].includes(String(d.status))) {
    throw new Error("基金事实响应状态无法识别");
  }
  if (!Array.isArray(d.gaps) || !Array.isArray(d.sources)) {
    throw new Error("基金事实响应缺少缺口或来源清单");
  }
  stringArrayAt(d.gaps, "gaps");
  stringArrayAt(d.sources, "sources");
  dateAt(d.asOf, "asOf");
  booleanAt(d.degraded, "degraded");
  nullableStringAt(d.note, "note");
  stringAt(d.source, "source");
  if (!("identity" in d)) failDossier("identity", "基本信息对象或 null（字段不能缺失）");
  if (!("performance" in d)) failDossier("performance", "业绩对象或 null（字段不能缺失）");
  if (!("disclosure" in d)) failDossier("disclosure", "披露对象或 null（字段不能缺失）");
  if (d.identity !== null && typeof d.identity !== "object") throw new Error("基金基本信息格式无效");
  if (d.identity !== null) validateIdentity(d.identity);
  if (d.performance !== null) {
    if (typeof d.performance !== "object" || !Array.isArray(d.performance.windows)) {
      throw new Error("基金业绩格式无效");
    }
    validatePerformance(d.performance);
  }
  if (d.disclosure !== null) validateDisclosure(d.disclosure);
  return d as FundDossier;
}

export function windowFor(dossier: FundDossier, key: FundWindowKey): FundWindow | null {
  return dossier.performance?.windows.find((w) => w.key === key) ?? null;
}

function fmtPct(v: number): string {
  return `${v >= 0 ? "+" : ""}${v.toFixed(2)}%`;
}

export { fmtPct };

/** 评价只陈述事实与局限，不输出“推荐/优选/分数”。 */
export function assessFundDossier(dossier: FundDossier): FundAssessment {
  const blockers: string[] = [];
  const caveats: string[] = [];
  const identity = dossier.identity;
  const perf = dossier.performance;

  if (!identity) blockers.push("未取得基金基本资料，无法确认产品类型与名称。");
  else if (identity.supported === false) {
    blockers.push(identity.unsupportedReason || "该基金不在首版可评价范围内（仅支持场外股票型、混合型、指数型含 ETF 联接、债券型；货币基金仅展示）。");
  } else if (identity.supported == null) {
    blockers.push(identity.unsupportedReason || "无法确认基金类型，不能判断是否属于首版评价范围。");
  }

  if (dossier.status === "unavailable" || !perf) {
    blockers.push("未取得可用的净值序列，不能评估历史收益或风险。");
  } else {
    const oneYear = perf.windows.find((w) => w.key === "1y");
    if (!oneYear) blockers.push("净值历史不足 1 年，首版不据此给建议。");
    else if (oneYear.totalReturnPct == null) {
      blockers.push("近 1 年收益因净值或日增长率缺口无法计算，首版不据此给建议。");
    }
  }

  const dataAsOf = dossier.asOf ?? perf?.endDate ?? null;
  if (!dataAsOf) caveats.push("未提供净值截止日期，无法判断数据是否过期。");
  if (blockers.length > 0) {
    return { methodologyVersion: FUND_METHODOLOGY_VERSION, status: "insufficient", dataAsOf, blockers, caveats };
  }

  // 能走到这里，1 年收益与受支持类型均已具备。
  const oneYear = windowFor(dossier, "1y")!;
  const threeYear = windowFor(dossier, "3y");
  const since = windowFor(dossier, "sinceInception");
  let status: FundAssessmentStatus = "ok";

  if (!threeYear || threeYear.totalReturnPct == null) {
    status = "partial";
    caveats.push("成立或可用净值历史不足 3 年（或该窗口无法计算），不评价长期稳定性；短历史收益不代表未来。");
  }
  if (since && since.totalReturnPct == null) {
    status = "partial";
    caveats.push("成立以来收益因数据缺口无法计算，未用其他口径替代。");
  }
  if (dossier.status !== "ok" || dossier.degraded) {
    status = "partial";
    if (dossier.note) caveats.push(`数据端提示降级：${dossier.note}`);
  }
  if (!perf || perf.dataGaps.length > 0) {
    status = "partial";
    const shown = perf ? perf.dataGaps.slice(0, 3).map((g) => `${g.date ?? "未知日期"}：${g.reason}`).join("；") : "";
    caveats.push(`净值序列存在 ${perf?.dataGaps.length ?? 0} 处日增长率缺口，相关窗口可能不可算。${shown}${(perf?.dataGaps.length ?? 0) > 3 ? "（仅列前 3 处）" : ""}`);
  }

  if (!identity) {
    // 受支持类型判定已由 blockers 保证，identity 不会为空。
  } else {
    const fees = identity.annualFees;
    const missingFees: string[] = [];
    if (!isFinitePct(fees.managementPct)) missingFees.push("管理费");
    if (!isFinitePct(fees.custodianPct)) missingFees.push("托管费");
    if (!isFinitePct(fees.salesServicePct)) missingFees.push("销售服务费");
    if (missingFees.length > 0) {
      caveats.push(`年费信息不完整（缺：${missingFees.join("、")}）；且未核验申购费、赎回费与持有期费率。`);
    } else {
      caveats.push("已展示管理费、托管费、销售服务费；申购费、赎回费及持有期约束未纳入本快照。");
    }
    if (!identity.sizeText) caveats.push("未取得净资产规模，不推断基金体量或流动性。");
    if (!identity.benchmark) caveats.push("未取得业绩比较基准，不能判断是否跑赢基准。");
    if (!identity.manager) caveats.push("未取得基金经理信息，不评价经理稳定性。");
  }

  if (!perf?.peer) caveats.push("无可用同类收益样本，不给出同类位置评价。");
  else {
    const p = perf.peer;
    const hasAny = [p.percentiles.oneYearPct, p.percentiles.threeYearPct, p.percentiles.sinceInceptionPct].some((x) => x != null);
    if (!hasAny) caveats.push("同类样本不足 20 只，不给出收益百分位。");
    else caveats.push("同类百分位只描述对应窗口的收益排名，不是风险调整后评价，也不代表未来；同类表的各行日期可能不同。");
  }

  for (const gap of dossier.gaps) caveats.push(`数据缺口：${gap}`);
  return { methodologyVersion: FUND_METHODOLOGY_VERSION, status, dataAsOf, blockers, caveats };
}

function dateOnlyUtc(date: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const d = new Date(`${date}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? null : d.getTime();
}

/** 北京时间的自然日（只比较日期，不因一天内几点运行而变化）。 */
export function beijingDate(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function freshnessOf(asOf: string | null, now = new Date()): { stale: boolean; ageDays: number | null; reason: string | null } {
  if (!asOf) return { stale: true, ageDays: null, reason: "缺少最新净值日期，无法确认数据时效。" };
  const a = dateOnlyUtc(asOf);
  const t = dateOnlyUtc(beijingDate(now));
  if (a == null || t == null) return { stale: true, ageDays: null, reason: "净值日期无法解析，无法确认数据时效。" };
  const ageDays = Math.floor((t - a) / 86_400_000);
  if (ageDays < 0) return { stale: true, ageDays: null, reason: "净值日期晚于当前日期，数据不可信。" };
  if (ageDays > FUND_STALE_DAYS) return { stale: true, ageDays, reason: `最新净值日期距当前已 ${ageDays} 天，超过 ${FUND_STALE_DAYS} 天时效阈值，需刷新后再讨论。` };
  return { stale: false, ageDays, reason: null };
}

function riskClassOf(type: string | null): "equity" | "bond" | "unknown" {
  if (!type) return "unknown";
  if (/债券/.test(type)) return "bond";
  if (/股票|混合|指数|联接/.test(type)) return "equity";
  return "unknown";
}

const HORIZON_LABEL: Record<string, string> = { short_term: "短期", medium_term: "中期", long_term: "长期" };
const RISK_LABEL: Record<string, string> = { conservative: "稳健／低风险", balanced: "平衡／中等风险", aggressive: "进取／较高风险" };
const WINDOW_LABEL: Record<FundWindowKey, string> = { "1y": "近 1 年", "3y": "近 3 年", sinceInception: "成立以来" };

/**
 * 把公开事实与用户明确填写/确认的条件对齐。输出是讨论条件，不是买入指令。
 * 历史回撤不能保证未来最大亏损；风险偏好标签也不能替代用户填写的可接受回撤。
 */
export function assessFundSuitability(
  dossier: FundDossier,
  assessment: FundAssessment,
  profile: FitProfile,
  positions: FitPosition[],
  now = new Date(),
): FundSuitability {
  const missing: SuitabilityCode[] = [];
  const profileUnavailable = profile.degraded === true;
  if (profileUnavailable) {
    missing.push("profile");
  } else {
    if (!profile.investmentHorizon) missing.push("investmentHorizon");
    if (!profile.riskTolerance) missing.push("riskTolerance");
    if (profile.maxDrawdownPct == null || !Number.isFinite(profile.maxDrawdownPct) || profile.maxDrawdownPct < 0 || profile.maxDrawdownPct > 100) missing.push("maxDrawdownPct");
  }
  if (positions.length === 0) missing.push("holdings");

  const reasons: SuitabilityReason[] = [];
  for (const b of assessment.blockers) reasons.push({ code: "data", severity: "blocker", message: b });

  const fresh = freshnessOf(assessment.dataAsOf, now);
  if (fresh.stale) reasons.push({ code: "staleness", severity: "blocker", message: fresh.reason! });

  if (missing.includes("holdings")) {
    reasons.push({ code: "profile", severity: "blocker", message: "尚未录入手动持仓，无法判断这只基金在你组合中的占比；空表不等于已确认零持仓。" });
  }
  if (profileUnavailable) {
    reasons.push({ code: "profile", severity: "blocker", message: "个人档案本次读取失败，无法确认你的投资期限、风险承受与可接受回撤；读取失败时的默认值不作为已确认条件，请刷新重试后再做适配判断。" });
  } else if (missing.some((c) => c !== "holdings")) {
    const names: string[] = [];
    if (missing.includes("riskTolerance")) names.push("风险承受偏好");
    if (missing.includes("investmentHorizon")) names.push("投资期限");
    if (missing.includes("maxDrawdownPct")) names.push("最大可接受回撤");
    reasons.push({ code: "profile", severity: "blocker", message: `个人档案缺少：${names.join("、")}；补齐前不能做适配判断。` });
  }

  // 即使档案未填全，已填写的条件仍给出确定结论；档案读取失败则完全不做适配判断。
  if (!profileUnavailable && assessment.status !== "insufficient" && dossier.identity) {
    const riskClass = riskClassOf(dossier.identity.type);
    const horizon = profile.investmentHorizon;
    if (horizon === "short_term" && riskClass === "equity") {
      reasons.push({ code: "horizon", severity: "blocker", message: "投资期限为短期，与本基金权益类资产的历史波动特征不匹配；首版不据此给短期资金配置建议。" });
    } else if (horizon === "short_term" && riskClass === "bond") {
      reasons.push({ code: "horizon", severity: "warning", message: "短期资金也需核对赎回费、到账时间和债券基金回撤；历史最大回撤不代表未来。" });
    } else if (horizon === "short_term" && riskClass === "unknown") {
      reasons.push({ code: "horizon", severity: "warning", message: "投资期限为短期，但基金风险类别无法确认，暂不能判断是否匹配。" });
    }

    if (profile.riskTolerance === "conservative" && riskClass === "equity") {
      reasons.push({ code: "risk", severity: "blocker", message: "档案风险承受为稳健／低风险，与本基金权益类资产的历史波动特征不匹配。" });
    }

    const tolerance = profile.maxDrawdownPct;
    if (tolerance != null && Number.isFinite(tolerance) && tolerance >= 0 && tolerance <= 100 && dossier.performance) {
      const measured = dossier.performance.windows.filter((w) => w.maxDrawdownPct != null && Number.isFinite(w.maxDrawdownPct));
      if (measured.length > 0) {
        const worst = measured.reduce((a, b) => (Math.abs(b.maxDrawdownPct!) > Math.abs(a.maxDrawdownPct!) ? b : a));
        const dd = Math.abs(worst.maxDrawdownPct!);
        if (dd > tolerance) {
          reasons.push({
            code: "drawdown",
            severity: "blocker",
            message: `${WINDOW_LABEL[worst.key]}历史最大回撤约 ${dd.toFixed(2)}%，超过你填写的可接受回撤 ${tolerance}%。回撤区间 ${worst.drawdownPeakDate ?? "未知"} → ${worst.drawdownTroughDate ?? "未知"}；历史回撤不是未来保证。`,
          });
        } else {
          reasons.push({
            code: "drawdown",
            severity: "info",
            message: `${WINDOW_LABEL[worst.key]}历史最大回撤约 ${dd.toFixed(2)}%，未超过你填写的 ${tolerance}%；这只是历史表现，不是未来最大亏损保证。`,
          });
        }
      } else {
        reasons.push({ code: "drawdown", severity: "warning", message: "缺少可用的历史回撤数值，无法与你的可接受回撤比较。" });
      }
    }

    if (horizon && !HORIZON_LABEL[horizon]) {
      reasons.push({ code: "profile", severity: "blocker", message: "档案中的投资期限值无法识别，请重新填写。" });
    }
    if (profile.riskTolerance && !RISK_LABEL[profile.riskTolerance]) {
      reasons.push({ code: "profile", severity: "blocker", message: "档案中的风险承受值无法识别，请重新填写。" });
    }
    if (horizon && RISK_LABEL[profile.riskTolerance ?? ""]) {
      reasons.push({ code: "profile", severity: "info", message: `档案条件：投资期限 ${HORIZON_LABEL[horizon]}，风险承受 ${RISK_LABEL[profile.riskTolerance!]}，最大可接受回撤 ${tolerance ?? "未填"}%。` });
    }
    if (profile.productRestrictions && profile.productRestrictions.length > 0) {
      reasons.push({ code: "restriction", severity: "warning", message: `档案含产品限制（${profile.productRestrictions.join("；")}），请逐条核对本基金；系统不会自动推断已满足。` });
    }
  }

  if (positions.length > 0) {
    const totalKnown = positions.reduce((s, p) => s + (p.avgCost != null ? p.shares * p.avgCost : 0), 0);
    const mine = positions.find((p) => p.code === dossier.code);
    if (mine && mine.avgCost != null && totalKnown > 0) {
      const share = ((mine.shares * mine.avgCost) / totalKnown) * 100;
      reasons.push({
        code: "concentration",
        severity: share >= 50 ? "warning" : "info",
        message: `按已录入成本估算，该基金占已知成本合计约 ${share.toFixed(1)}%；这不是市值占比，且未包含未录均价的部分。${share >= 50 ? "占到一半或以上，集中度需你确认，不能当作已分散。" : ""}`,
      });
    } else if (mine) {
      reasons.push({ code: "concentration", severity: "info", message: "你录入了该基金持仓，但缺少平均成本，无法估算组合占比。" });
    }
    if (positions.some((p) => p.avgCost == null)) {
      reasons.push({ code: "concentration", severity: "info", message: "部分持仓未填平均成本，成本占比合计不完整。" });
    }
  }

  let status: FundSuitability["status"];
  if (assessment.status === "insufficient") status = "insufficient_data";
  else if (reasons.some((r) => ["horizon", "risk", "drawdown"].includes(r.code) && r.severity === "blocker")) {
    // 已有明确冲突时直说不适配；不因缺少其他字段而淡化。
    status = "not_suitable";
  } else if (fresh.stale || missing.length > 0) status = "needs_information";
  else status = "can_discuss_conditions";

  return { status, missing, reasons };
}

export function suitabilityHeadline(status: FundSuitability["status"]): string {
  switch (status) {
    case "insufficient_data": return "数据不足，暂不能评估或讨论建议";
    case "needs_information": return "还需补充信息，先不讨论是否适合";
    case "not_suitable": return "按你已确认的条件，当前不适配";
    default: return "仅可在条件与风险边界内继续讨论，不构成买入建议";
  }
}

export function peerNote(peer: FundPeer | null): string[] {
  if (!peer) return [];
  const labels: Record<keyof FundPeer["percentiles"], string> = { oneYearPct: "近 1 年", threeYearPct: "近 3 年", sinceInceptionPct: "成立以来" };
  return (Object.keys(labels) as (keyof FundPeer["percentiles"])[])
    .filter((k) => isFinitePct(peer.percentiles[k]))
    .map((k) => `${labels[k]}：收益表位置约 ${peer.percentiles[k]!.toFixed(1)}%（同类样本 ${peer.sampleSizes[k === "oneYearPct" ? "oneYear" : k === "threeYearPct" ? "threeYear" : "sinceInception"] ?? "?"} 只，越高表示该窗口收益排名越靠前；非风险排名）。`);
}
