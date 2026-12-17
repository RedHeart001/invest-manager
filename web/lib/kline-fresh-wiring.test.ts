import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CHARTS_SRC = readFileSync(
  path.join(HERE, "..", "app", "product", "[type]", "[code]", "ProductCharts.tsx"),
  "utf-8",
);
const ROUTE_SRC = readFileSync(
  path.join(HERE, "..", "app", "api", "kline", "route.ts"),
  "utf-8",
);

describe("P1-1 fresh 接线（源码字面）", () => {
  it("ProductCharts 主图/切档/自定义/对比请求都带 fresh=1", () => {
    // 主图 q 与对比 cq 两处 URLSearchParams
    expect(CHARTS_SRC.match(/fresh: "1"/g)).toHaveLength(2);
  });

  it("/api/kline 识别 fresh=1 并分派 getFreshKlineRange，默认仍走 getKlineRange", () => {
    expect(ROUTE_SRC).toContain('req.nextUrl.searchParams.get("fresh") === "1"');
    expect(ROUTE_SRC).toContain("getFreshKlineRange(type, code, start, end, interval)");
    expect(ROUTE_SRC).toContain("getKlineRange(type, code, start, end, interval)");
  });
});
