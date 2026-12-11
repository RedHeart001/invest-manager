import { NextRequest, NextResponse } from "next/server";

import { cleanupNewsRetention } from "@/lib/news-retention";

// R23 / B7：90 天清理演练／运维入口。带 ingest token，不在浏览器里暴露。
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const expected = process.env.INGEST_TOKEN;
  if (expected && req.headers.get("x-ingest-token") !== expected) {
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
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "retention cleanup failed" },
      { status: 500 },
    );
  }
}
