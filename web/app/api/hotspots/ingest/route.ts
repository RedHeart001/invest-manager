import { NextRequest, NextResponse } from "next/server";

import { broadcast } from "@/lib/sse";
import { requireIngestToken } from "@/lib/guard";
import {
  backfillHotspotFundRelations,
  countDigests,
  ingestDigests,
  type IngestPayload,
} from "@/lib/hotspots";
import { logApiError } from "@/app/api/_lib/safe-error";

// 热点 digest 落库回调（data-service → BFF，PLAN「产出落库的统一模式」）
// POST：落库 + SSE 广播；GET：按日期计数（供 data-service 启动补跑判断）
export async function POST(req: NextRequest) {
  const rejected = requireIngestToken(req);
  if (rejected) {
    return NextResponse.json({ error: "invalid ingest token" }, { status: 401 });
  }

  let payload: IngestPayload;
  try {
    payload = (await req.json()) as IngestPayload;
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }

  try {
    const result = await ingestDigests(payload);
    if (result.rows.length > 0) {
      broadcast("digest", {
        date: payload.date,
        trigger: payload.trigger ?? "manual",
        rows: result.rows,
      });
    }
    // 落库后顺带补齐存量 digest 的基金关联（含空 items 的手动回填触发，无 LLM/抓取副作用）。
    await backfillHotspotFundRelations();
    return NextResponse.json({
      date: payload.date,
      inserted: result.inserted,
      skipped: result.skipped,
      count: await countDigests(payload.date),
    });
  } catch (e) {
    logApiError("hotspots-ingest", e);
    const invalidDate =
      e instanceof Error && e.message === "invalid date (expect YYYY-MM-DD)";
    return NextResponse.json(
      {
        error: invalidDate
          ? "invalid date (expect YYYY-MM-DD)"
          : "热点入库失败",
      },
      { status: 400 },
    );
  }
}

export async function GET(req: NextRequest) {
  const date = req.nextUrl.searchParams.get("date");
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: "date=YYYY-MM-DD is required" }, { status: 400 });
  }
  return NextResponse.json({ date, count: await countDigests(date) });
}
