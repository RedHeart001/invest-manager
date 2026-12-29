import { notFound } from "next/navigation";

import FundDecisionClient from "@/app/components/FundDecisionClient";
import {
  getFundEvaluationById,
  getLatestFundEvaluation,
  viewSnapshot,
} from "@/lib/fund-evaluation";
import { isFundCode } from "@/lib/fund-facts";
import { listFundPositions } from "@/lib/fund-positions";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ snapshot?: string | string[] }>;
};

export default async function FundPage({ params, searchParams }: PageProps) {
  const { code } = await params;
  if (!isFundCode(code)) notFound();
  const sp = await searchParams;
  const rawSnapshot = sp.snapshot;
  const snapshotId = typeof rawSnapshot === "string" ? rawSnapshot.trim() : "";

  let view = null;
  if (snapshotId) {
    const found = await getFundEvaluationById(snapshotId);
    // 深链必须指向该基金自己的快照；否则不展示错配证据。
    if (!found || found.code !== code) notFound();
    view = found;
  } else {
    const row = await getLatestFundEvaluation(code);
    if (row) view = await viewSnapshot(row);
  }
  const positions = await listFundPositions();
  return <FundDecisionClient code={code} initialView={view} positions={positions} />;
}
