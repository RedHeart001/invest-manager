import { NextRequest } from "next/server";

import { handleProductSearch } from "@/lib/search-api";

export async function GET(req: NextRequest) {
  return handleProductSearch(req);
}
