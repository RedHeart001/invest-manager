import { NextRequest, NextResponse } from "next/server";

import {
  DataServiceError,
  dsGet,
  QUOTE_TIMEOUT_MS,
  type Quote,
} from "@/lib/data-service";
import { CODE_SET, QUOTE_TYPES } from "@/lib/validate";
import { logApiError } from "@/app/api/_lib/safe-error";

// BFF 代理行情查询：浏览器 → /api/quote → data-service /quote
export async function GET(req: NextRequest) {
  const type = req.nextUrl.searchParams.get("type") ?? "stock";
  const code = req.nextUrl.searchParams.get("code");
  // CR7-6/C5（2026-09-25）：code/type 白名单前移（同 /api/kline，防任意串耗东财额度）
  if (!QUOTE_TYPES.includes(type as (typeof QUOTE_TYPES)[number])) {
    return NextResponse.json({ error: `unsupported type: ${type}` }, { status: 400 });
  }
  if (!code || !CODE_SET.test(code)) {
    return NextResponse.json({ error: "invalid code" }, { status: 400 });
  }

  try {
    // CR4／#63：本路由此前裸 fetch，自行复制超时与两分法；现统一走 dsGet。
    // 预算仍显式传 `QUOTE_TIMEOUT_MS`（30s，全站单一来源），不回落 dsGet 默认值，
    // 避免只改常量却漏改 route 的旧伤复发：ds 侧 stock get_quote 最坏路径＝
    // `acquire()` 20s ＋ 多 host 两轮 × 每发 15s，15s 会在降级途中被掐断。
    return NextResponse.json(
      await dsGet<Quote>("/quote", { type, code }, QUOTE_TIMEOUT_MS),
    );
  } catch (e) {
    logApiError("quote", e);
    if (e instanceof DataServiceError && typeof e.status === "number") {
      // CR5-P2：400（非法 type）／501（不支持）透传，其余非 2xx 统一 502。
      const status = e.status === 400 || e.status === 501 ? e.status : 502;
      const error =
        status === 400
          ? "行情查询参数不合法"
          : status === 501
            ? "行情查询暂不支持"
            : "行情查询失败，请稍后重试";
      return NextResponse.json({ error }, { status });
    }
    // 超时／连不上（含非 DataServiceError 的异常响应体）：统一 503 安全文案。
    return NextResponse.json(
      { error: "行情查询失败，请稍后重试" },
      { status: 503 },
    );
  }
}
