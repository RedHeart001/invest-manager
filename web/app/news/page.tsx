import { getNewsFeed } from "@/lib/news-feed";

import NewsFeed from "./NewsFeed";

// R23 / B6：五领域资讯页。复用同一 BFF 与 SSE，不新建第二套采集入口。
export const dynamic = "force-dynamic";

export default async function NewsPage() {
  let initialFeed = null;
  let initialError: string | null = null;
  try {
    initialFeed = await getNewsFeed({ limit: 20 });
  } catch (e) {
    initialError = e instanceof Error ? e.message : "资讯加载失败";
  }
  return (
    <main className="mx-auto max-w-5xl px-6 py-8">
      <h1 className="text-2xl font-semibold tracking-tight">资讯订阅</h1>
      <p className="mt-1 text-sm text-zinc-500">
        五领域资讯自动收集与总结。结论只引用本期真实输入；没有足够历史时不编造趋势，也不输出确定性买卖指令。
      </p>
      <div className="mt-6">
        <NewsFeed initialFeed={initialFeed} initialError={initialError} />
      </div>
    </main>
  );
}
