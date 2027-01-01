import { NextRequest, NextResponse } from "next/server";

import { getNewsFeed } from "@/lib/news-feed";
import { logApiError } from "@/app/api/_lib/safe-error";

// R23 / B6：当前窗口简报与运行状态读取。日期参数运行时校验。
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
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
      await getNewsFeed({ windowEnd, date: rawDate ?? undefined }),
    );
  } catch (e) {
    logApiError("news-feed", e);
    return NextResponse.json(
      { error: "资讯加载失败，请稍后重试" },
      { status: 500 },
    );
  }
}
