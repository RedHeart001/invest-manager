// 基金事实 → 不可变评估快照；档案适配每次读取时重算，不改写历史事实。

import { createHash } from "node:crypto";

import { dsGet } from "./data-service";
import {
  FUND_METHODOLOGY_VERSION,
  FUND_STALE_DAYS,
  assertFundDossier,
  assessFundDossier,
  assessFundSuitability,
  freshnessOf,
  isFundCode,
  type FitProfile,
  type FundAssessment,
  type FundDossier,
  type FundSuitability,
} from "./fund-facts";
import { listFundPositions } from "./fund-positions";
import { getInvestorProfile } from "./investor-profile";
import { prisma } from "./prisma";

export const FUND_DOSSIER_TIMEOUT_MS = 180_000;
/** 默认评估与对话工具在 6 小时内复用同一份可用快照；用户明确点击“重新取数”时强制刷新。 */
export const FUND_SNAPSHOT_REUSE_MS = 6 * 60 * 60 * 1000;

/** 键排序的稳定序列化：上游字段顺序变化不应制造新快照。 */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj).sort().map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(",")}}`;
}

export function fundInputHash(dossier: FundDossier): string {
  return createHash("sha256").update(stableStringify(dossier), "utf8").digest("hex");
}

export type FundEvaluationView = {
  id: string;
  code: string;
  methodologyVersion: string;
  inputHash: string;
  createdAt: string;
  verifiedAt: string;
  assessment: FundAssessment;
  suitability: FundSuitability;
  dossier: FundDossier;
  conditions: {
    investmentHorizon: string | null;
    riskTolerance: string | null;
    maxDrawdownPct: number | null;
    productRestrictions: string[];
    profileDegraded: boolean;
    positionsRecorded: number;
  };
};

export type FundEvaluationSummary = {
  id: string;
  code: string;
  methodologyVersion: string;
  inputHash: string;
  status: string;
  asOf: string | null;
  createdAt: string;
  verifiedAt: string;
};

export type FundEvaluationOutcome = "reused" | "created" | "verified";

type SnapshotRow = {
  id: string; code: string; methodologyVersion: string; inputHash: string; status: string;
  asOf: string | null; factsJson: string; createdAt: Date; verifiedAt: Date;
};

function toProfileFit(profile: Awaited<ReturnType<typeof getInvestorProfile>>): FitProfile {
  return {
    investmentHorizon: profile.investmentHorizon,
    riskTolerance: profile.riskTolerance,
    maxDrawdownPct: profile.maxDrawdownPct,
    productRestrictions: profile.productRestrictions,
    degraded: profile.degraded,
  };
}

/** 从已存事实重算。个人档案或持仓变化只改变适配，不产生新的事实快照。 */
export async function viewSnapshot(row: SnapshotRow, now = new Date()): Promise<FundEvaluationView> {
  const parsed: unknown = JSON.parse(row.factsJson);
  const dossier = assertFundDossier(parsed, row.code);
  const assessment = assessFundDossier(dossier);
  const [profile, positions] = await Promise.all([getInvestorProfile(), listFundPositions()]);
  const suitability = assessFundSuitability(
    dossier,
    assessment,
    toProfileFit(profile),
    positions.map((p) => ({ code: p.code, shares: p.shares, avgCost: p.avgCost })),
    now,
  );
  return {
    id: row.id,
    code: row.code,
    methodologyVersion: row.methodologyVersion,
    inputHash: row.inputHash,
    createdAt: row.createdAt.toISOString(),
    verifiedAt: row.verifiedAt.toISOString(),
    assessment,
    suitability,
    dossier,
    conditions: {
      investmentHorizon: profile.investmentHorizon,
      riskTolerance: profile.riskTolerance,
      maxDrawdownPct: profile.maxDrawdownPct,
      productRestrictions: profile.productRestrictions,
      profileDegraded: Boolean(profile.degraded),
      positionsRecorded: positions.length,
    },
  };
}

export async function getFundEvaluationById(id: string, now = new Date()): Promise<FundEvaluationView | null> {
  const row = await prisma.fundEvaluation.findUnique({ where: { id } });
  return row ? viewSnapshot(row, now) : null;
}

export async function listFundEvaluations(opts: { code?: string; limit?: number } = {}): Promise<FundEvaluationSummary[]> {
  const limit = Math.min(Math.max(opts.limit ?? 10, 1), 50);
  const rows = await prisma.fundEvaluation.findMany({
    where: opts.code ? { code: opts.code } : {},
    orderBy: [{ verifiedAt: "desc" }, { createdAt: "desc" }],
    take: limit,
    select: { id: true, code: true, methodologyVersion: true, inputHash: true, status: true, asOf: true, createdAt: true, verifiedAt: true },
  });
  return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString(), verifiedAt: r.verifiedAt.toISOString() }));
}

export async function getLatestFundEvaluation(code: string): Promise<SnapshotRow | null> {
  return prisma.fundEvaluation.findFirst({
    where: { code },
    orderBy: [{ verifiedAt: "desc" }, { createdAt: "desc" }],
  });
}

/** 评估固定事实输入和口径指纹；同输入再次确认只更新最近核验时间，事实和首次生成时间不变。 */
export async function persistFundDossier(raw: unknown, code: string, now = new Date()) {
  const dossier = assertFundDossier(raw, code);
  const assessment = assessFundDossier(dossier);
  const inputHash = fundInputHash(dossier);
  const where = {
    code_methodologyVersion_inputHash: {
      code,
      methodologyVersion: FUND_METHODOLOGY_VERSION,
      inputHash,
    },
  };
  const existing = await prisma.fundEvaluation.findUnique({ where });
  const row = await prisma.fundEvaluation.upsert({
    where,
    create: {
      code,
      methodologyVersion: FUND_METHODOLOGY_VERSION,
      inputHash,
      status: assessment.status,
      asOf: assessment.dataAsOf,
      factsJson: JSON.stringify(dossier),
      createdAt: now,
      verifiedAt: now,
    },
    update: { verifiedAt: now },
  });
  const outcome: "created" | "verified" = existing ? "verified" : "created";
  return { row, dossier, assessment, outcome };
}

/**
 * 取当前事实并落快照。refresh=false 时，仅当最新快照是当前方法版本、资料状态 ok、
 * 最近 6 小时内核验过且净值日期未过期才复用；partial/insufficient 与旧方法版本一律重取。
 * 用户点击刷新/重新评估应传 refresh=true，不能把缓存当作今天的新事实。
 */
export async function evaluateFund(
  rawCode: string,
  opts: { refresh?: boolean; now?: Date } = {},
): Promise<{ snapshotId: string; reused: boolean; outcome: FundEvaluationOutcome }> {
  const code = String(rawCode ?? "").trim();
  if (!isFundCode(code)) throw new Error("基金代码必须是 6 位数字");
  const now = opts.now ?? new Date();
  if (!opts.refresh) {
    const latest = await getLatestFundEvaluation(code);
    const verifiedAge = latest ? now.getTime() - latest.verifiedAt.getTime() : -1;
    if (
      latest &&
      latest.methodologyVersion === FUND_METHODOLOGY_VERSION &&
      latest.status === "ok" &&
      verifiedAge >= 0 &&
      verifiedAge < FUND_SNAPSHOT_REUSE_MS &&
      !freshnessOf(latest.asOf, now).stale
    ) {
      return { snapshotId: latest.id, reused: true, outcome: "reused" };
    }
  }
  let raw: unknown;
  try {
    raw = await dsGet<unknown>("/fund/dossier", { code }, FUND_DOSSIER_TIMEOUT_MS);
  } catch (e) {
    throw new Error(`基金事实取数失败：${e instanceof Error ? e.message : String(e)}`);
  }
  const { row, outcome } = await persistFundDossier(raw, code, now);
  return { snapshotId: row.id, reused: false, outcome };
}

export function freshnessSummary(view: FundEvaluationView, now = new Date()) {
  return { staleAfterDays: FUND_STALE_DAYS, ...freshnessOf(view.assessment.dataAsOf, now) };
}
