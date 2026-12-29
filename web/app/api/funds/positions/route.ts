import { NextRequest, NextResponse } from "next/server";

import { FUND_CODE_RE } from "@/lib/fund-portfolio";
import { deleteFundPosition, listFundPositions, saveFundPosition } from "@/lib/fund-positions";
import { checkRequestOrigin } from "@/lib/request-origin";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json({ items: await listFundPositions() });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "持仓读取失败" }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  const blocked = checkRequestOrigin(req);
  if (blocked) return NextResponse.json({ error: blocked }, { status: 403 });
  const body = await req.json().catch(() => null);
  try {
    return NextResponse.json({ ok: true, item: await saveFundPosition(body) });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "持仓保存失败" }, { status: 400 });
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
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "持仓删除失败" }, { status: 500 });
  }
}
