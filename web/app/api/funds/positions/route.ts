import { NextRequest, NextResponse } from "next/server";

import { FUND_CODE_RE, FundPositionValidationError } from "@/lib/fund-portfolio";
import { deleteFundPosition, listFundPositions, saveFundPosition } from "@/lib/fund-positions";
import { checkRequestOrigin } from "@/lib/request-origin";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json({ items: await listFundPositions() });
  } catch {
    return NextResponse.json({ error: "持仓读取失败，请稍后重试" }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  const blocked = checkRequestOrigin(req);
  if (blocked) return NextResponse.json({ error: blocked }, { status: 403 });
  const body = await req.json().catch(() => null);
  try {
    return NextResponse.json({ ok: true, item: await saveFundPosition(body) });
  } catch (e) {
    if (e instanceof FundPositionValidationError) {
      return NextResponse.json({ error: e.message }, { status: 400 });
    }
    // 数据库等运行错误不是用户输入问题，不回 400；不向客户端泄露底层错误细节。
    return NextResponse.json({ error: "持仓保存失败，请稍后重试" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const blocked = checkRequestOrigin(req);
  if (blocked) return NextResponse.json({ error: blocked }, { status: 403 });
  const code = req.nextUrl.searchParams.get("code") ?? "";
  if (!FUND_CODE_RE.test(code)) return NextResponse.json({ error: "基金代码必须是 6 位数字" }, { status: 400 });
  try {
    const count = await deleteFundPosition(code);
    return NextResponse.json({ ok: true, count });
  } catch {
    return NextResponse.json({ error: "持仓删除失败，请稍后重试" }, { status: 500 });
  }
}
