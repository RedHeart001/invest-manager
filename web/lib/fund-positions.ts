import { prisma } from "./prisma";
import { FundPositionValidationError, parseFundPositionInput, type FundPositionView } from "./fund-portfolio";

export async function listFundPositions(): Promise<FundPositionView[]> {
  const rows = await prisma.fundPosition.findMany({ orderBy: [{ confirmedAt: "desc" }, { code: "asc" }] });
  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    shares: r.shares,
    avgCost: r.avgCost,
    confirmedAt: r.confirmedAt.toISOString(),
    note: r.note,
    updatedAt: r.updatedAt.toISOString(),
  }));
}

export async function saveFundPosition(raw: unknown, now = new Date()): Promise<FundPositionView> {
  const parsed = parseFundPositionInput(raw, now);
  if (!parsed.ok) throw new FundPositionValidationError(parsed.error);
  const v = parsed.value;
  const data = { shares: v.shares, avgCost: v.avgCost, confirmedAt: new Date(v.confirmedAt), note: v.note };
  const r = await prisma.fundPosition.upsert({
    where: { code: v.code },
    create: { code: v.code, ...data },
    update: data,
  });
  return {
    id: r.id, code: r.code, shares: r.shares, avgCost: r.avgCost,
    confirmedAt: r.confirmedAt.toISOString(), note: r.note, updatedAt: r.updatedAt.toISOString(),
  };
}

export async function deleteFundPosition(code: string): Promise<number> {
  const r = await prisma.fundPosition.deleteMany({ where: { code } });
  return r.count;
}
