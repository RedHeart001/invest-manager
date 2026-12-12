// R24 / 批1：`NewsItem` 的共用视图映射（简报证据链与最新资讯区块**必须同源**）。
//
// 为什么单独一个文件：两个消费点——`news-feed.ts` 的简报证据抽屉与
// `news-latest.ts` 的最新资讯流——需要完全相同的形状。`sources` 的 url 回退链
// （`originalUrl → canonicalUrl → null`）与 tags 映射只允许有一份，否则两处会分叉。
//
// 本文件是从 `news-feed.ts:7-18,58-77` **原样搬移**，行为零变化。

export type FeedEvent = {
  id: string;
  title: string;
  summary: string;
  source: string;
  publishedAt: string | null;
  lastSeenAt: string;
  sources: { source: string; url: string | null }[];
  tags: { slug: string; name: string; category: string }[];
};

export type AnyRow = Record<string, any>;

export function eventView(row: AnyRow): FeedEvent {
  return {
    id: row.id,
    title: row.title,
    summary: row.summary,
    source: row.source,
    // 原样透出 null：前端标「发布时间未知」，不拿 fetchedAt 冒充发布时间。
    publishedAt: row.publishedAt ? new Date(row.publishedAt).toISOString() : null,
    lastSeenAt: new Date(row.lastSeenAt).toISOString(),
    sources: (row.observations ?? []).map((o: AnyRow) => ({
      source: o.source,
      url: o.originalUrl ?? row.canonicalUrl ?? null,
    })),
    tags: (row.tags ?? []).map((t: AnyRow) => ({
      slug: t.tag.slug,
      name: t.tag.name,
      category: t.tag.category,
    })),
  };
}
