import { NextRequest, NextResponse } from "next/server";

import { getNewsFeed } from "@/lib/news-feed";

// R23 / B6：简报、事件与运行状态统一读取。分页／日期全部运行时白名单校验。
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const rawLimit = req.nextUrl.searchParams.get("limit");
  const limit = rawLimit === null ? 20 : Number(rawLimit);
  if (!Number.isFinite(limit) || limit < 1 || limit > 50) {
    return NextResponse.json({ error: "limit must be 1..50" }, { status: 400 });
  }
  const cursor = req.nextUrl.searchParams.get("cursor");
  if (cursor && !/^[A-Za-z0-9_-]{1,64}$/.test(cursor)) {
    return NextResponse.json({ error: "invalid cursor" }, { status: 400 });
  }
  const rawWindow = req.nextUrl.searchParams.get("windowEnd");
  let windowEnd: string | undefined;
  if (rawWindow) {
    const d = new Date(rawWindow);
    if (Number.isNaN(d.getTime())) {
      return NextResponse.json({ error: "invalid windowEnd" }, { status: 400 });
    }
    windowEnd = d.toISOString();
  }
  const rawDate = req.nextUrl.searchParams.get("date");
  if (rawDate !== null) {
    if (rawWindow) {
      return NextResponse.json({ error: "date and windowEnd are mutually exclusive" }, { status: 400 });
    }
    // 严格日期：先卡格式，再用 UTC 往返排除 2026-02-30 这类会被 Date 自动进位的值。
    const parsed = new Date(`${rawDate}T00:00:00Z`);
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(rawDate) ||
      Number.isNaN(parsed.getTime()) ||
      parsed.toISOString().slice(0, 10) !== rawDate
    ) {
      return NextResponse.json({ error: "invalid date" }, { status: 400 });
    }
  }
  try {
    return NextResponse.json(
      await getNewsFeed({ limit, cursor: cursor ?? undefined, windowEnd, date: rawDate ?? undefined }),
    );
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "news feed failed" },
      { status: 500 },
    );
  }
}
