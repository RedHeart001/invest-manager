// R24 / 批1：最新资讯区块读取层（`/news` 页的原始资讯流）。
//
// 与简报的区别：简报按 `windowEnd` 归属某个窗口；`NewsItem` **没有任何窗口归属**，
// 是一条连续流，所以它自带标题、自带日期语义、自带刷新（见方案 §2）。
//
// 排序键必须是 `COALESCE(publishedAt, fetchedAt)`：`publishedAt` 可空，
// SQLite 的 `DESC` 把 `NULL` 排到末尾，单按它排会让「无发布时间的新条目」
// 永久排在所有有条目之后、翻页再多也看不到。

import { prisma } from "./prisma";
import { eventView, type AnyRow, type FeedEvent } from "./news-items";
import { RETENTION_DAYS } from "./news-retention";

export type NewsLatestItem = FeedEvent;

export type NewsLatest = {
  items: NewsLatestItem[];
  page: number;
  limit: number;
  total: number;
  hasMore: boolean;
  retentionDays: number;
};

export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 50;

export type LatestQueryOpts = {
  page?: number;
  limit?: number;
  /** 注入用（测试与上层复用）：默认走 Prisma。 */
  deps?: {
    rawIds: (limit: number, offset: number) => Promise<string[]>;
    count: () => Promise<number>;
    hydrate: (ids: string[]) => Promise<AnyRow[]>;
  };
};

async function rawIds(limit: number, offset: number): Promise<string[]> {
  // Prisma 的 `orderBy` 表达不了 `COALESCE`，只能用生 SQL 取有序 id；
  // 其余字段交给 `findMany` 补水，避免把整行手写映射成第二份视图。
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "NewsItem"
    ORDER BY COALESCE("publishedAt", "fetchedAt") DESC, "id" DESC
    LIMIT ${limit} OFFSET ${offset}
  `;
  return rows.map((r) => r.id);
}

export async function getNewsLatest(opts: LatestQueryOpts = {}): Promise<NewsLatest> {
  const page = opts.page ?? 1;
  const limit = opts.limit ?? DEFAULT_LIMIT;
  const deps = opts.deps ?? {
    rawIds,
    count: () => prisma.newsItem.count(),
    hydrate: (ids: string[]) =>
      prisma.newsItem.findMany({
        where: { id: { in: ids } },
        include: { observations: true, tags: { include: { tag: true } } },
      }) as unknown as Promise<AnyRow[]>,
  };

  const offset = (page - 1) * limit;
  const ids = await deps.rawIds(limit, offset);
  const total = await deps.count();

  // 页码越界：返回空列表 + 正确 total，**不回落第 1 页**——
  // 把用户点的页码悄悄改掉比空页更糟。前端据 total 显示「没有更多」。
  if (ids.length === 0) {
    return {
      items: [],
      page,
      limit,
      total,
      hasMore: false,
      retentionDays: RETENTION_DAYS,
    };
  }

  const rows = await deps.hydrate(ids);
  // `in` 查询不保证返回顺序：必须按第 1 步的 id 顺序重排，否则整页错序
  // （这是本方案最容易踩的坑，测试单独钉一条）。
  const byId = new Map(rows.map((r) => [r.id as string, r]));
  const items = ids.map((id) => byId.get(id)).filter(Boolean).map((r) => eventView(r as AnyRow));

  return {
    items,
    page,
    limit,
    total,
    hasMore: page * limit < total,
    retentionDays: RETENTION_DAYS,
  };
}
