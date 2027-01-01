import { notFound } from "next/navigation";

import FundDecisionClient from "@/app/components/FundDecisionClient";
import {
  getFundEvaluationById,
  getLatestFundEvaluation,
  type FundEvaluationView,
  viewSnapshot,
} from "@/lib/fund-evaluation";
import { isFundCode } from "@/lib/fund-facts";
import { listFundPositions } from "@/lib/fund-positions";
import type { FundPositionView } from "@/lib/fund-portfolio";
import { prisma } from "@/lib/prisma";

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

  let view: FundEvaluationView | null = null;
  let latestSnapshotId: string | null = null;
  let latestSnapshotState: "ok" | "missing" | "error" = "missing";
  let snapshotError: string | null = null;
  if (snapshotId) {
    try {
      const found = await getFundEvaluationById(snapshotId);
      // 深链必须指向该基金自己的快照；否则不展示错配证据。
      if (!found || found.code !== code) {
        snapshotError = "指定的评估快照不存在或不属于这只基金，未展示该快照。你仍可点击“开始评估”重新取数。";
      } else {
        view = found;
        // 仅用于提示“正在看历史记录”；读取最新记录失败不影响已加载的证据，
        // 但必须如实记为 error（无法确认是否最新），不能当成“没有最新记录”。
        try {
          const latest = await getLatestFundEvaluation(code);
          if (latest) {
            latestSnapshotId = latest.id;
            latestSnapshotState = "ok";
          } else {
            latestSnapshotState = "missing";
          }
        } catch {
          latestSnapshotId = null;
          latestSnapshotState = "error";
        }
      }
    } catch (e) {
      snapshotError = `评估快照读取或校验失败：${e instanceof Error ? e.message : "未知错误"}。未展示该快照；可重新取数生成。`;
    }
  } else {
    try {
      const row = await getLatestFundEvaluation(code);
      if (row) {
        latestSnapshotId = row.id;
        latestSnapshotState = "ok";
        view = await viewSnapshot(row);
      }
    } catch (e) {
      latestSnapshotState = "error";
      snapshotError = `最近评估快照读取或校验失败：${e instanceof Error ? e.message : "未知错误"}。未展示该快照；可重新取数生成。`;
    }
  }

  let positions: FundPositionView[] = [];
  let positionsError: string | null = null;
  try {
    positions = await listFundPositions();
  } catch (e) {
    positionsError = `持仓读取失败：${e instanceof Error ? e.message : "未知错误"}；持仓区为空仅表示本次未加载，不代表没有持仓。`;
  }

  let initialWatched: boolean | null = null;
  try {
    const watch = await prisma.watchlist.findUnique({
      where: { type_code: { type: "fund", code } },
      select: { code: true },
    });
    initialWatched = Boolean(watch);
  } catch {
    // 关注状态读取失败不遮挡详情；传给客户端 null，由客户端再探测一次。
    initialWatched = null;
  }

  return (
    <FundDecisionClient
      code={code}
      initialWatched={initialWatched}
      initialView={view}
      latestSnapshotId={latestSnapshotId}
      latestSnapshotState={latestSnapshotState}
      positions={positions}
      snapshotError={snapshotError}
      positionsError={positionsError}
    />
  );
}
