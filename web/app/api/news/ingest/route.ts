import { NextRequest, NextResponse } from "next/server";

import { requireIngestToken } from "@/lib/guard";
import { MAX_SOURCE_FAILURES, normalizeSourceFailures } from "@/lib/news-collection";
import { ingestNewsItems, type NewsIngestPayload } from "@/lib/news-ingest";
import { logApiError } from "@/app/api/_lib/safe-error";

// R23 / B4：data-service → Web 的内部事件回调。带 ingest token，Web 是唯一业务库写方。
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * 采集账的两个可选字段属于**诊断数据**，不是落库契约主体：
 * 它们的形状不对时丢弃并照常处理事件，绝不 400。理由——把「来源失败字段坏了」
 * 升级成「整批资讯没落库」，是拿主链给别人陪葬；而丢掉的后果只是账本记成
 * 「不知道」，UI 会因此不说「无异常」（§6.3 口径）。
 */
export async function POST(req: NextRequest) {
  const rejected = requireIngestToken(req);
  if (rejected) {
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
  // 失败逐条归一（丢空 source、封顶条数）；非数组 ⇒ 空数组。
  payload.sourceFailures = normalizeSourceFailures(payload.sourceFailures, MAX_SOURCE_FAILURES);
  // startedAt 非法即丢弃：账本据「有没有」区分 payload／unknown，不在这里编一个时间。
  const rawStarted = String(payload.startedAt ?? "").trim();
  if (rawStarted) {
    const d = new Date(rawStarted);
    if (Number.isNaN(d.getTime())) delete payload.startedAt;
  } else {
    delete payload.startedAt;
  }
  try {
    const result = await ingestNewsItems(payload);
    return NextResponse.json({ ...result, trigger: payload.trigger ?? "manual" });
  } catch (e) {
    logApiError("news-ingest", e);
    return NextResponse.json(
      { error: "资讯入库失败" },
      { status: 500 },
    );
  }
}
