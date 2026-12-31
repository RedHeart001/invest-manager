import Link from "next/link";

import HotspotFeed from "../HotspotFeed";
import { listDigests, type DigestRow } from "@/lib/hotspots";
import { HOTSPOT_WINDOW_DAYS } from "@/lib/hotspot-window";

// 近期热点完整列表（最近 7 天含今天，最多 200 条）：纯读页面，写入/回填只发生在 ingest 与 run 路由。
export const dynamic = "force-dynamic";

export default async function HotspotsPage() {
  let rows: DigestRow[] = [];
  let error: string | null = null;
  try {
    const digest = await listDigests({ days: HOTSPOT_WINDOW_DAYS, limit: 200 });
    rows = digest.rows;
  } catch (e) {
    error = e instanceof Error ? e.message : "热点加载失败";
  }

  return (
    <main className="ui-page">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold tracking-widest text-brand">热点解读</p>
          <h1 className="ui-title mt-1">近期热点</h1>
          <p className="ui-subtitle">
            从最近 7 天（含今天，最多展示最近 200 条）的市场热点找基金研究线索；关联基金按基金名称关键词匹配，仅作研究线索，不代表成分、持仓或推荐。
          </p>
        </div>
        <Link href="/" className="ui-link text-sm">← 返回首页</Link>
      </div>
      <section className="mt-6">
        {error ? (
          <div role="alert" className="ui-alert-warn">近期热点读取失败：{error}</div>
        ) : (
          <HotspotFeed initialRows={rows} />
        )}
      </section>
    </main>
  );
}
