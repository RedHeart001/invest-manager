import { getNewsFeed } from "@/lib/news-feed";
import { getNewsLatest, type NewsLatest } from "@/lib/news-latest";

import LatestNews from "./LatestNews";
import NewsFeed from "./NewsFeed";

// R23 / B6：五领域资讯页。复用同一 BFF 与 SSE，不新建第二套采集入口。
// R24 / 批1：新增「最新资讯」区块（原始资讯流）。
export const dynamic = "force-dynamic";

export default async function NewsPage() {
  // P3-2（2026-12-17）：两块数据并行启动、各自处理成败；任一失败不得让对方消失（方案 §7.5）。
  const [feedRes, latestRes] = await Promise.allSettled([
    getNewsFeed(),
    getNewsLatest({ page: 1 }),
  ]);

  let initialFeed = null;
  let initialError: string | null = null;
  if (feedRes.status === "fulfilled") {
    initialFeed = feedRes.value;
  } else {
    initialError = feedRes.reason instanceof Error ? feedRes.reason.message : "资讯加载失败";
  }

  let initialLatest: NewsLatest | null = null;
  let latestError: string | null = null;
  if (latestRes.status === "fulfilled") {
    initialLatest = latestRes.value;
  } else {
    latestError =
      latestRes.reason instanceof Error ? latestRes.reason.message : "最新资讯加载失败";
  }

  return (
    <main className="ui-page">
      <p className="text-xs font-semibold tracking-[0.16em] text-brand">市场信息</p>
      <h1 className="ui-title mt-1">资讯订阅</h1>
      <p className="ui-subtitle">
        五领域资讯自动收集与总结。结论只引用本期真实输入；没有足够历史时不编造趋势，也不输出确定性买卖指令。
      </p>
      {/* 顺序：我的领域 → 本期简报 → 最新资讯 → 覆盖与来源。
          「最新资讯」由 `latestSlot` 让位渲染，与本组件的 state 完全隔离。 */}
      <div className="mt-6">
        <NewsFeed
          initialFeed={initialFeed}
          initialError={initialError}
          latestSlot={<LatestNews initialLatest={initialLatest} initialError={latestError} />}
        />
      </div>
    </main>
  );
}
