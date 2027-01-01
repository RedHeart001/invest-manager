import { NextRequest, NextResponse } from "next/server";

import { requireIngestToken } from "@/lib/guard";
import { runNewsBriefs } from "@/lib/news-brief";
import { logApiError } from "@/app/api/_lib/safe-error";

// R23 / B5：共享简报生成入口。data-service 在事件投影回调后调用；
// 手动更新继续走现有 POST /api/hotspots/run，不另造采集入口。
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function POST(req: NextRequest) {
  const rejected = requireIngestToken(req);
  if (rejected) {
    return NextResponse.json({ error: "invalid ingest token" }, { status: 401 });
  }
  let body: { windowEnd?: string; trigger?: string } = {};
  try {
    body = (await req.json().catch(() => ({}))) as { windowEnd?: string; trigger?: string };
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }
  let windowEnd: Date | undefined;
  if (body.windowEnd) {
    const d = new Date(String(body.windowEnd));
    if (Number.isNaN(d.getTime())) {
      return NextResponse.json({ error: "invalid windowEnd" }, { status: 400 });
    }
    // 只接受合理窗口，防止外部把幂等键推到任意历史／未来。
    const now = Date.now();
    if (d.getTime() < now - 48 * 3600_000 || d.getTime() > now + 6 * 3600_000) {
      return NextResponse.json({ error: "windowEnd out of range" }, { status: 400 });
    }
    windowEnd = d;
  }
  try {
    const result = await runNewsBriefs({ windowEnd, trigger: body.trigger });
    return NextResponse.json(result, { status: result.status === "failed" ? 500 : 200 });
  } catch (e) {
    logApiError("news-brief", e);
    return NextResponse.json(
      { error: "资讯简报生成失败" },
      { status: 500 },
    );
  }
}
