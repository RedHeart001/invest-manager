import { NextRequest } from "next/server";

import { handleProductSearch } from "@/lib/search-api";

// 智能搜索专用入口：不采信请求中的 type，浏览与关键词查询都只面向基金。
export async function GET(req: NextRequest) {
  return handleProductSearch(req, "fund");
}
