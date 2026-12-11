import { NextRequest, NextResponse } from "next/server";

import { ingestNewsItems, type NewsIngestPayload } from "@/lib/news-ingest";

// R23 / B4：data-service → Web 的内部事件回调。带 ingest token，Web 是唯一业务库写方。
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const expected = process.env.INGEST_TOKEN;
  if (expected && req.headers.get("x-ingest-token") !== expected) {
    return NextResponse.json({ error: "invalid ingest token" }, { status: 401 });
  }
  let payload: NewsIngestPayload;
  try {
    payload = (await req.json()) as NewsIngestPayload;
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }
  if (!payload || !Array.isArray(payload.items)) {
    return NextResponse.json({ error: "items must be an array" }, { status: 400 });
  }
  if (payload.items.length > 500) {
    payload.items = payload.items.slice(0, 500);
  }
  try {
    const result = await ingestNewsItems(payload);
    return NextResponse.json({ ...result, trigger: payload.trigger ?? "manual" });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "news ingest failed" },
      { status: 500 },
    );
  }
}
