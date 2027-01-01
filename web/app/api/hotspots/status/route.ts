import { NextResponse } from "next/server";

import { dsGet } from "@/lib/data-service";
import { logApiError } from "@/app/api/_lib/safe-error";

// 热点调度状态代理（M4：手动抓取异步化后，前端经此轮询进度）
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const data = await dsGet<Record<string, unknown>>("/hotspots/status", {}, 10_000);
    return NextResponse.json(data);
  } catch (e) {
    logApiError("hotspots-status", e);
    return NextResponse.json(
      { error: "热点状态读取失败，请稍后重试" },
      { status: 502 },
    );
  }
}
