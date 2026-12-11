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
  try {
    return NextResponse.json(await getNewsFeed({ limit, cursor: cursor ?? undefined, windowEnd }));
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "news feed failed" },
      { status: 500 },
    );
  }
}
