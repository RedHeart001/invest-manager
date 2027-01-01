import { NextRequest, NextResponse } from "next/server";

import { evaluateFund, getFundEvaluationById } from "@/lib/fund-evaluation";
import { isFundCode } from "@/lib/fund-facts";
import { checkRequestOrigin } from "@/lib/request-origin";
import { logApiError } from "@/app/api/_lib/safe-error";

export const dynamic = "force-dynamic";

/** 生成/复用评估快照。请求体：{ code, refresh? }；档案与持仓适配在读取时按当前值重算。 */
export async function POST(req: NextRequest) {
  const blocked = checkRequestOrigin(req);
  if (blocked) return NextResponse.json({ error: blocked }, { status: 403 });
  const body = (await req.json().catch(() => null)) as { code?: unknown; refresh?: unknown } | null;
  const code = String(body?.code ?? "").trim();
  if (!isFundCode(code)) return NextResponse.json({ error: "基金代码必须是 6 位数字" }, { status: 400 });
  if (body?.refresh !== undefined && typeof body.refresh !== "boolean") {
    return NextResponse.json({ error: "refresh 必须是布尔值" }, { status: 400 });
  }
  try {
    const { snapshotId, reused, outcome } = await evaluateFund(code, { refresh: body?.refresh === true });
    const view = await getFundEvaluationById(snapshotId);
    if (!view) return NextResponse.json({ error: "评估快照写入后无法读取" }, { status: 500 });
    return NextResponse.json({ ok: true, snapshotId, reused, outcome, view });
  } catch (e) {
    logApiError("funds-evaluate", e);
    const message = e instanceof Error ? e.message : "";
    // 取数失败属于上游不可用，明确用 502，避免前端误认为参数错误。
    const status = message.startsWith("基金事实取数失败") ? 502 : 500;
    return NextResponse.json(
      {
        error:
          status === 502
            ? "基金评估取数失败，请稍后重试"
            : "基金评估失败，请稍后重试",
      },
      { status },
    );
  }
}
