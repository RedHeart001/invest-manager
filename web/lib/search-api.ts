import { NextRequest, NextResponse } from "next/server";

import { browseProducts, normalizeBrowse } from "./browse";
import { searchProducts } from "./search";
import { logApiError } from "@/app/api/_lib/safe-error";

// 共享搜索接口的请求处理；智能搜索入口以 lockedType 固定为 fund，
// 旧 /api/search 不传 lockedType，继续保留全资产筛选能力。
export async function handleProductSearch(
  req: NextRequest,
  lockedType?: "fund",
): Promise<NextResponse> {
  // CR4（P3）：q 长度上限——超长 CJK 查询经 buildMatchQuery 展开成巨大 FTS5
  // MATCH 表达式，SQLite 解析耗时随 token 数增长。
  const rawQ = req.nextUrl.searchParams.get("q") ?? "";
  const q = rawQ.slice(0, 100);
  const typeParam = lockedType ?? req.nextUrl.searchParams.get("type") ?? "all";
  const limitParam = Number(req.nextUrl.searchParams.get("limit") ?? "20");
  const limit = Number.isFinite(limitParam) ? Math.min(Math.max(limitParam, 1), 50) : 20;
  const sort = req.nextUrl.searchParams.get("sort"); // relevance(默认) | changePct | name
  const order = req.nextUrl.searchParams.get("order") === "asc" ? "asc" : "desc";
  const started = Date.now();

  // 浏览模式（R14）：无关键词 + 选中分类 → 展示该类全部产品，支持涨幅/名称/代码排序
  if (!q.trim()) {
    const norm = normalizeBrowse({
      sort: req.nextUrl.searchParams.get("browse-sort"),
      order: req.nextUrl.searchParams.get("order"),
      page: req.nextUrl.searchParams.get("page"),
      pageSize: req.nextUrl.searchParams.get("pageSize"),
    });
    try {
      const data = await browseProducts({
        type: typeParam,
        sort: norm.sort,
        order: norm.order,
        page: norm.page,
        pageSize: norm.pageSize,
      });
      return NextResponse.json({ browse: true, type: typeParam, ...data });
    } catch (e) {
      logApiError("search-browse", e);
      return NextResponse.json(
        { error: "搜索失败，请稍后重试" },
        { status: 500 },
      );
    }
  }

  try {
    let results = await searchProducts({
      q,
      type: typeParam === "all" ? undefined : typeParam,
      limit,
    });
    // 查询模式可选排序：涨幅 / 名称（默认保持贴合度）
    if (sort === "changePct") {
      results = [...results].sort((a, b) =>
        order === "asc"
          ? (a.changePct ?? Infinity) - (b.changePct ?? Infinity)
          : (b.changePct ?? -Infinity) - (a.changePct ?? -Infinity),
      );
    } else if (sort === "name") {
      results = [...results].sort((a, b) => a.name.localeCompare(b.name, "zh"));
    }
    return NextResponse.json({
      q,
      type: typeParam,
      count: results.length,
      tookMs: Date.now() - started,
      results,
    });
  } catch (e) {
    logApiError("search", e);
    return NextResponse.json(
      { error: "搜索失败，请稍后重试" },
      { status: 500 },
    );
  }
}
