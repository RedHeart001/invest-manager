import Link from "next/link";

import HotspotFeed from "../HotspotFeed";
import { listDigests, type DigestRow } from "@/lib/hotspots";

// 近期热点完整列表（最多 30 条）：纯读页面，写入/回填只发生在 ingest 与 run 路由。
export const dynamic = "force-dynamic";

export default async function HotspotsPage() {
  let date: string | null = null;
  let rows: DigestRow[] = [];
  let error: string | null = null;
  try {
    const digest = await listDigests({ limit: 30 });
    date = digest.date;
    rows = digest.rows;
  } catch (e) {
    error = e instanceof Error ? e.message : "热点加载失败";
  }

  return (
    <main className="mx-auto max-w-4xl px-6 py-8">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-2xl font-bold tracking-tight">近期热点</h1>
        <Link href="/" className="text-sm text-blue-600 hover:underline">
          ← 返回基金工作台
        </Link>
      </div>
      <p className="mt-1 text-sm text-zinc-500">
        从市场热点找基金研究线索；关联基金按基金名称关键词匹配，仅作研究线索，不代表成分、持仓或推荐。
      </p>
      <section className="mt-6 rounded-lg border border-zinc-200 p-4">
        {error ? (
          <p
            role="alert"
            className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800"
          >
            近期热点读取失败：{error}
          </p>
        ) : (
          <HotspotFeed initialDate={date} initialRows={rows} />
        )}
      </section>
    </main>
  );
}
