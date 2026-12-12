// R23 / B6：资讯简报读取层（供 /api/news/feed 与 /news 页面）。
// SSE 只作提示，数据库是事实源；断线后客户端按 windowEnd 重新拉取。

import { prisma } from "./prisma";
import { listSubscriptions, type SubscriptionView } from "./news-subscriptions";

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

export type FeedEvidence = FeedEvent;

export type FeedDigest = {
  id: string;
  subscriptionId: string;
  subscriptionName: string;
  windowStart: string;
  windowEnd: string;
  summary: string;
  degraded: boolean;
  note: string | null;
  evidence: FeedEvidence[];
};

export type FeedRun = {
  taskKey: string;
  status: string;
  windowEnd: string;
  eventCount: number;
  generatedCount: number;
  skippedCount: number;
  llmCalls: number;
  budgetReason: string | null;
  error: string | null;
};

export type NewsFeed = {
  subscriptions: SubscriptionView[];
  windowEnd: string | null;
  digests: FeedDigest[];
  events: FeedEvent[];
  run: FeedRun | null;
  coverage: {
    products: string[];
    domains: string[];
    note: string;
  };
};

type AnyRow = Record<string, any>;

function eventView(row: AnyRow): FeedEvent {
  return {
    id: row.id,
    title: row.title,
    summary: row.summary,
    source: row.source,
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

function newerWindow(a: Date | null, b: Date | null): Date | null {
  if (!a) return b;
  if (!b) return a;
  return a.getTime() >= b.getTime() ? a : b;
}

function beijingDayRange(date: string): { gte: Date; lt: Date } {
  const gte = new Date(`${date}T00:00:00+08:00`);
  return { gte, lt: new Date(gte.getTime() + 86_400_000) };
}

// 默认窗口取“最新 run 与最新 digest 中较新的一个”：16:30 run 失败／无新增时
// digest 可能还停在 08:30，只跟 digest 会把失败窗口藏掉；只跟 run 又会丢旧数据。
async function latestWindow(where?: { gte: Date; lt: Date }): Promise<Date | null> {
  const [digest, run] = await Promise.all([
    prisma.digest.findFirst({
      where: where ? { windowEnd: where } : undefined,
      orderBy: { windowEnd: "desc" },
      select: { windowEnd: true },
    }),
    prisma.newsBriefRun.findFirst({
      where: where ? { windowEnd: where } : undefined,
      orderBy: { windowEnd: "desc" },
      select: { windowEnd: true },
    }),
  ]);
  return newerWindow(digest?.windowEnd ?? null, run?.windowEnd ?? null);
}

export async function getNewsFeed(
  opts: { limit?: number; windowEnd?: string; date?: string; cursor?: string } = {},
): Promise<NewsFeed> {
  const limit = Math.min(50, Math.max(1, Number(opts.limit ?? 20) || 20));
  const subscriptions = await listSubscriptions();

  const windowEnd = opts.windowEnd
    ? new Date(opts.windowEnd)
    : await latestWindow(opts.date ? beijingDayRange(opts.date) : undefined);
  const digests = windowEnd
    ? ((await prisma.digest.findMany({
        where: { windowEnd },
        include: { subscription: true },
        orderBy: { createdAt: "asc" },
      })) as unknown as AnyRow[])
    : [];
  const digestIds = digests.map((d) => d.id);
  const links = digestIds.length
    ? ((await prisma.evidenceLink.findMany({
        where: { ownerType: "digest", ownerId: { in: digestIds } },
        include: {
          newsItem: { include: { observations: true, tags: { include: { tag: true } } } },
        },
      })) as unknown as AnyRow[])
    : [];
  const byDigest = new Map<string, FeedEvent[]>();
  for (const link of links) {
    const list = byDigest.get(link.ownerId) ?? [];
    list.push(eventView(link.newsItem));
    byDigest.set(link.ownerId, list);
  }

  const eventRows = (await prisma.newsItem.findMany({
    orderBy: { lastSeenAt: "desc" },
    take: limit,
    ...(opts.cursor ? { cursor: { id: opts.cursor }, skip: 1 } : {}),
    include: { observations: true, tags: { include: { tag: true } } },
  })) as unknown as AnyRow[];

  // run 必须与屏上窗口同源：指定窗口／日期时只取该窗口的 run，不再取全局最新。
  const runRow = windowEnd
    ? ((await prisma.newsBriefRun.findFirst({
        where: { windowEnd },
        orderBy: { windowEnd: "desc" },
      })) as unknown as AnyRow | null)
    : null;
  const productTypes = [...new Set(subscriptions.flatMap((s) => s.tags.filter((t) => t.category === "product_type").map((t) => t.name)))];
  const domains = [...new Set(subscriptions.flatMap((s) => s.tags.filter((t) => t.category === "domain" && ["semiconductor", "gold", "ai", "rare_metals", "dividend"].includes(t.slug)).map((t) => t.name)))];
  const note = "首期只承诺 A 股证券与已入库的股票型／混合型／指数基金（含场内 ETF）。债券、加密、港股、美股不承诺完整覆盖。";

  return {
    subscriptions,
    windowEnd: windowEnd ? new Date(windowEnd).toISOString() : null,
    digests: digests.map((d) => ({
      id: d.id,
      subscriptionId: d.subscriptionId,
      subscriptionName: d.subscription?.name ?? "订阅",
      windowStart: new Date(d.windowStart).toISOString(),
      windowEnd: new Date(d.windowEnd).toISOString(),
      summary: d.summary,
      degraded: Boolean(d.degraded),
      note: d.note ?? null,
      evidence: byDigest.get(d.id) ?? [],
    })),
    events: eventRows.map(eventView),
    run: runRow
      ? {
          taskKey: runRow.taskKey,
          status: runRow.status,
          windowEnd: new Date(runRow.windowEnd).toISOString(),
          eventCount: runRow.eventCount,
          generatedCount: runRow.generatedCount,
          skippedCount: runRow.skippedCount,
          llmCalls: runRow.llmCalls,
          budgetReason: runRow.budgetReason ?? null,
          error: runRow.error ?? null,
        }
      : null,
    coverage: {
      products: productTypes.length ? productTypes : ["A股股票", "场内ETF", "股票型基金", "混合型基金"],
      domains,
      note,
    },
  };
}
