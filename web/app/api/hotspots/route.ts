import { NextRequest, NextResponse } from "next/server";

import { listDigests } from "@/lib/hotspots";
import { logApiError } from "@/app/api/_lib/safe-error";

function isValidCalendarDateIso(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

// 热点列表（首页/完整热点页/客户端重连后补齐）
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const dateRaw = sp.get("date");
  const daysRaw = sp.get("days");
  if (dateRaw !== null && daysRaw !== null) {
    return NextResponse.json({ error: "date 与 days 不能同时传入" }, { status: 400 });
  }
  let date: string | undefined;
  if (dateRaw !== null) {
    if (!isValidCalendarDateIso(dateRaw)) {
      return NextResponse.json({ error: "date 必须是合法日期（YYYY-MM-DD）" }, { status: 400 });
    }
    date = dateRaw;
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
  const limitRaw = sp.get("limit");
  let limit = 30;
  if (limitRaw !== null) {
    if (!/^\d+$/.test(limitRaw)) {
      return NextResponse.json({ error: "limit 必须是 1–200 的整数" }, { status: 400 });
    }
    limit = Number(limitRaw);
    if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
      return NextResponse.json({ error: "limit 必须是 1–200 的整数" }, { status: 400 });
    }
  }
  try {
    const data = await listDigests({
      ...(date ? { date } : {}),
      ...(days !== undefined ? { days } : {}),
      limit,
    });
    return NextResponse.json(data);
  } catch (e) {
    logApiError("hotspots", e);
    return NextResponse.json({ error: "热点列表加载失败，请稍后重试" }, { status: 500 });
  }
}
