import Link from "next/link";

import { listDigests, type DigestRow } from "@/lib/hotspots";
import { compareHotspotMessageTime } from "@/lib/hotspot-window";
import { beijingStamp, beijingToday } from "@/lib/time";

// 首页只做紧凑热点摘要；完整卡片、SSE、刷新与抓取集中在 /hotspots。
export const dynamic = "force-dynamic";

const HOME_LIMIT = 6;

// 消息可能早于 digest 日期（Tavily 覆盖近几天），跨日时必须带月日，避免误读成今天。
function displayTime(iso: string | null, digestDate: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const stamp = beijingStamp(d);
  return stamp.slice(0, 10) === digestDate ? stamp.slice(11, 16) : stamp.slice(5, 16);
}

function DigestCard({ row }: { row: DigestRow }) {
  const funds = (row.related ?? []).filter((p) => p.type === "fund");
  const messageTime = displayTime(row.publishedAt, row.date);
  const summaryTime = displayTime(row.createdAt, row.date) ?? "";
  const timeLabel = messageTime
    ? `消息 ${messageTime} / 汇总 ${summaryTime}`
    : `消息时间未知 / 汇总 ${summaryTime}`;
  return (
    <Link
      href={`/hotspots#hotspot-${row.id}`}
      className="ui-card group block p-4 transition hover:-translate-y-0.5 hover:border-brand/40 hover:shadow-md sm:p-5"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap gap-1.5">
          {(row.boardTags.length ? row.boardTags.slice(0, 2) : ["市场热点"]).map((tag) => (
            <span key={tag} className="ui-chip-brand">{tag}</span>
          ))}
        </div>
        <time dateTime={messageTime && row.publishedAt ? row.publishedAt : row.createdAt} className="shrink-0 text-xs text-muted/80">{timeLabel}</time>
      </div>
      <h3 className="mt-3 line-clamp-2 text-base font-semibold leading-6 text-ink transition-colors group-hover:text-brand">
        {row.title}
      </h3>
      {row.summary && (
        <p className="mt-1.5 line-clamp-2 text-sm leading-6 text-muted">{row.summary}</p>
      )}
      <div className="mt-3.5 flex items-center justify-between gap-2 text-xs">
        <span className="text-muted">{funds.length > 0 ? `关联 ${funds.length} 只基金` : "暂未匹配到相关基金"}</span>
        <span className="font-medium text-brand">查看完整解读 →</span>
      </div>
    </Link>
  );
}

export default async function Home() {
  let rows: DigestRow[] = [];
  let error: string | null = null;
  const today = beijingToday();
  try {
    const digest = await listDigests({ date: today, limit: HOME_LIMIT, order: "message" });
    if (!digest || !Array.isArray(digest.rows)) throw new Error("热点加载失败");
    rows = digest.rows
      .filter((row) => row.date === today)
      .sort(compareHotspotMessageTime);
  } catch (e) {
    error = e instanceof Error ? e.message : "热点加载失败";
  }
  const visible = rows.slice(0, HOME_LIMIT);

  return (
    <main className="ui-page">
      <section className="relative overflow-hidden rounded-3xl border border-line bg-gradient-to-r from-brand-soft via-white to-rose-soft p-5 sm:p-8">
        <div className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-brand/10 blur-2xl" />
        <div className="relative flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="text-xs font-semibold tracking-widest text-brand">市场线索 · 基金研究</p>
            <h1 className="mt-2 text-2xl font-bold tracking-tight text-ink sm:text-[32px] sm:leading-tight">
              今天市场在关心什么？
            </h1>
            <p className="ui-subtitle max-w-2xl">
              首页只展示今天的热点摘要；点击卡片可查看完整解读与关联基金。热点仅作研究线索，不代表成分、持仓或推荐。
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Link href="/search" className="ui-btn-primary">搜索基金</Link>
            <Link href="/hotspots" className="ui-btn-secondary">完整热点页</Link>
          </div>
        </div>
      </section>

      <section className="mt-7" aria-labelledby="home-hotspots-title">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 id="home-hotspots-title" className="ui-section-title">今日热点</h2>
            <p className="mt-1 text-xs text-muted">
              只展示北京时间今天的最新 6 条热点，按消息时间排序；点击卡片查看完整解读与关联基金。
            </p>
          </div>
          <Link href="/hotspots" className="ui-link text-sm">查看全部热点 →</Link>
        </div>
        {error ? (
          <div role="alert" className="ui-alert-warn mt-4">今日热点读取失败：{error}</div>
        ) : visible.length === 0 ? (
          <div className="ui-card mt-4 p-10 text-center">
            <p className="font-medium text-ink">今日暂时没有热点数据</p>
            <p className="mt-1.5 text-sm text-muted">可前往完整热点页刷新或手动抓取。</p>
            <Link href="/hotspots" className="ui-btn-primary mt-4">前往热点页</Link>
          </div>
        ) : (
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            {visible.map((row) => <DigestCard key={row.id} row={row} />)}
          </div>
        )}
      </section>
    </main>
  );
}
