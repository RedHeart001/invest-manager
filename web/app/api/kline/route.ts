import { NextRequest, NextResponse } from "next/server";

import { DataServiceError } from "@/lib/data-service";
import { getFreshKlineRange, getKlineRange, normalizeRange } from "@/lib/kline";
import { CODE_SET, QUOTE_TYPES } from "@/lib/validate";
import { logApiError } from "@/app/api/_lib/safe-error";

// 日 K（增量缓存）/ 当日分钟线（透传）：
// 浏览器 → /api/kline → KlineDaily（miss 回源 data-service → upsert）
export async function GET(req: NextRequest) {
  const type = req.nextUrl.searchParams.get("type") ?? "stock";
  const code = req.nextUrl.searchParams.get("code");
  const interval = req.nextUrl.searchParams.get("interval") ?? "1d";
  // CR7-6/C5（2026-09-25）：code/type 白名单前移——此前只判非空，任意串都会
  // 直传 ds 消耗一发东财令牌（rate_per_min=12），页面内 <img>/no-cors GET 即可
  // 被利用刷额度（R15）。与 research/start、watchlist 同口径。
  if (!QUOTE_TYPES.includes(type as (typeof QUOTE_TYPES)[number])) {
    return NextResponse.json({ error: `unsupported type: ${type}` }, { status: 400 });
  }
  if (!code || !CODE_SET.test(code)) {
    return NextResponse.json({ error: "invalid code" }, { status: 400 });
  }
  if (!["1d", "1m"].includes(interval)) {
    return NextResponse.json({ error: "interval must be 1d or 1m" }, { status: 400 });
  }

  let start = "";
  let end = "";
  if (interval === "1d") {
    const range = normalizeRange(
      req.nextUrl.searchParams.get("start"),
      req.nextUrl.searchParams.get("end"),
    );
    if ("error" in range) {
      return NextResponse.json({ error: range.error }, { status: 400 });
    }
    start = range.start;
    end = range.end;
  }

  try {
    // P1-1：详情页图表/对比请求带内部参数 fresh=1；默认调用仍走 getKlineRange（30 分钟复查窗口）。
    const fresh = req.nextUrl.searchParams.get("fresh") === "1";
    const result = fresh
      ? await getFreshKlineRange(type, code, start, end, interval)
      : await getKlineRange(type, code, start, end, interval);
    return NextResponse.json(result);
  } catch (e) {
    logApiError("kline", e);
    if (e instanceof DataServiceError) {
      const status = e.status === 502 ? 502 : e.status === 501 ? 501 : 503;
      return NextResponse.json(
        { error: "K 线数据暂不可用，请稍后重试" },
        { status },
      );
    }
    return NextResponse.json(
      { error: "K 线数据加载失败，请稍后重试" },
      { status: 500 },
    );
  }
}
