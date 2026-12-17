// R23 / B6：资讯简报读取层（供 /api/news/feed 与 /news 页面）。
// SSE 只作提示，数据库是事实源；断线后客户端按 windowEnd 重新拉取。

import { prisma } from "./prisma";
import { listSubscriptions, type SubscriptionView } from "./news-subscriptions";
// R24 / 批1：`eventView` 与 `FeedEvent` 已原样搬到 `news-items.ts`
// （最新资讯区块要同一份映射）；此处 re-export 保持既有 import 不变。
import { eventView, type AnyRow, type FeedEvent } from "./news-items";
// R23 批2：采集账（`CollectionRun`）的形状与解析。同构文件，客户端也用。
import { collectionTaskKey, parseCollection, type FeedCollection } from "./news-collection";

export type { FeedEvent };
export type { FeedCollection } from "./news-collection";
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
  run: FeedRun | null;
  /** R23 批2：本期采集账。无账本＝null（老版本回调／本窗口未采集），不冒充「无异常」。 */
  collection: FeedCollection | null;
  coverage: {
    products: string[];
    domains: string[];
    note: string;
  };
};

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

/** P2-3（2026-12-17）：采集账读取失败降级 null；try/catch 封装在任务内部，并行时不产生未处理拒绝。 */
async function loadCollection(windowEnd: Date): Promise<FeedCollection | null> {
  try {
    return parseCollection(
      await prisma.collectionRun.findUnique({ where: { taskKey: collectionTaskKey(windowEnd) } }),
    );
  } catch {
    return null;
  }
}

export async function getNewsFeed(
  opts: { windowEnd?: string; date?: string } = {},
): Promise<NewsFeed> {
  const windowQueries = (windowEnd: Date | null) => {
    const digestsPromise: Promise<AnyRow[]> = windowEnd
      ? (prisma.digest.findMany({
          where: { windowEnd },
          include: { subscription: true },
          orderBy: { createdAt: "asc" },
        }) as unknown as Promise<AnyRow[]>)
      : Promise.resolve([]);
    // run 必须与屏上窗口同源：指定窗口／日期时只取该窗口的 run，不再取全局最新。
    const runPromise: Promise<AnyRow | null> = windowEnd
      ? (prisma.newsBriefRun.findFirst({
          where: { windowEnd },
          orderBy: { windowEnd: "desc" },
        }) as unknown as Promise<AnyRow | null>)
      : Promise.resolve(null);
    // 采集账同样与屏上窗口同源（不做「全局最新」回落——否则切到 12-10 会显示今天的采集数）。
    // 账本读失败不影响 feed：派生信息，缺了只是少一段。
    const collectionPromise: Promise<FeedCollection | null> = windowEnd
      ? loadCollection(windowEnd)
      : Promise.resolve(null);
    return { digestsPromise, runPromise, collectionPromise };
  };

  let subscriptions: SubscriptionView[];
  let windowEnd: Date | null;
  let digests: AnyRow[];
  let runRow: AnyRow | null;
  let collection: FeedCollection | null;

  if (opts.windowEnd) {
    // P2-3（2026-12-17）：显式窗口时订阅、digests、run、collection 立即并行发起。
    windowEnd = new Date(opts.windowEnd);
    const q = windowQueries(windowEnd);
    [subscriptions, digests, runRow, collection] = await Promise.all([
      listSubscriptions(),
      q.digestsPromise,
      q.runPromise,
      q.collectionPromise,
    ]);
  } else {
    // P2-3：无显式窗口时订阅列表与窗口探测互不依赖，并行启动。
    [subscriptions, windowEnd] = await Promise.all([
      listSubscriptions(),
      latestWindow(opts.date ? beijingDayRange(opts.date) : undefined),
    ]);
    const q = windowQueries(windowEnd);
    [digests, runRow, collection] = await Promise.all([
      q.digestsPromise,
      q.runPromise,
      q.collectionPromise,
    ]);
  }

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
    collection,
    coverage: {
      products: productTypes.length ? productTypes : ["A股股票", "场内ETF", "股票型基金", "混合型基金"],
      domains,
      note,
    },
  };
}
