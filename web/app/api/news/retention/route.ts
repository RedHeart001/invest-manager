import { NextRequest, NextResponse } from "next/server";

import { requireIngestToken } from "@/lib/guard";
import { cleanupNewsRetention } from "@/lib/news-retention";
import { logApiError } from "@/app/api/_lib/safe-error";

// R23 / B7：90 天清理演练／运维入口。带 ingest token，不在浏览器里暴露。
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const rejected = requireIngestToken(req);
  if (rejected) {
    return NextResponse.json({ error: "invalid ingest token" }, { status: 401 });
  }
  let days = 90;
  try {
    const body = (await req.json().catch(() => ({}))) as { days?: unknown };
    if (body.days !== undefined) days = Number(body.days);
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }
  if (!Number.isFinite(days) || days < 7 || days > 3650) {
    return NextResponse.json({ error: "days must be 7..3650" }, { status: 400 });
  }
  try {
    return NextResponse.json(await cleanupNewsRetention(new Date(), days));
  } catch (e) {
    logApiError("news-retention", e);
    return NextResponse.json(
      { error: "清理任务失败" },
      { status: 500 },
    );
  }
}
