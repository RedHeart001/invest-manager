import { NextRequest, NextResponse } from "next/server";

import { DEFAULT_LIMIT, MAX_LIMIT, getNewsLatest } from "@/lib/news-latest";

// R24 / 批1：最新资讯流读取。非法入参 400，不静默兜底。
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const rawPage = req.nextUrl.searchParams.get("page");
  const rawLimit = req.nextUrl.searchParams.get("limit");

  let page = 1;
  if (rawPage !== null) {
    if (!/^\d+$/.test(rawPage) || Number(rawPage) < 1) {
      return NextResponse.json({ error: "invalid page" }, { status: 400 });
    }
    page = Number(rawPage);
  }

  let limit = DEFAULT_LIMIT;
  if (rawLimit !== null) {
    if (!/^\d+$/.test(rawLimit)) {
      return NextResponse.json({ error: "invalid limit" }, { status: 400 });
    }
    const n = Number(rawLimit);
    if (n < 1 || n > MAX_LIMIT) {
      return NextResponse.json({ error: "invalid limit" }, { status: 400 });
    }
    limit = n;
  }

  try {
    return NextResponse.json(await getNewsLatest({ page, limit }));
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "news latest failed" },
      { status: 500 },
    );
  }
}
