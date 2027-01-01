import { NextRequest, NextResponse } from "next/server";

import { DEFAULT_LIMIT, MAX_LIMIT, getNewsLatest } from "@/lib/news-latest";
import { logApiError } from "@/app/api/_lib/safe-error";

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
    logApiError("news-latest", e);
    return NextResponse.json(
      { error: "资讯加载失败，请稍后重试" },
      { status: 500 },
    );
  }
}
