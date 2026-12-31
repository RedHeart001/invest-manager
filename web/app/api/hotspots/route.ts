import { NextRequest, NextResponse } from "next/server";

import { listDigests } from "@/lib/hotspots";

// 热点列表（首页/完整热点页/客户端重连后补齐）
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const date = sp.get("date");
  const daysRaw = sp.get("days");
  if (date && daysRaw !== null) {
    return NextResponse.json({ error: "date 与 days 不能同时传入" }, { status: 400 });
  }
  let days: number | undefined;
  if (daysRaw !== null) {
    if (!/^\d+$/.test(daysRaw)) {
      return NextResponse.json({ error: "days 必须是 1–30 的整数" }, { status: 400 });
    }
    days = Number(daysRaw);
    if (!Number.isInteger(days) || days < 1 || days > 30) {
      return NextResponse.json({ error: "days 必须是 1–30 的整数" }, { status: 400 });
    }
  }
  const limitParam = Number(sp.get("limit") ?? "30");
  const limit = Number.isFinite(limitParam) ? limitParam : 30;
  try {
    const data = await listDigests({
      ...(date ? { date } : {}),
      ...(days !== undefined ? { days } : {}),
      limit,
    });
    return NextResponse.json(data);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "list failed" },
      { status: 500 },
    );
  }
}
