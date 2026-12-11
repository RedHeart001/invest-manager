// R23 / B7：90 天留存清理。
//
// 顺序固定：证据关系 → 简报 → 资讯 → 来源观察。
// 先删证据关系是为了任何时刻都不出现“结论点开是 404”的悬空引用；
// 资讯删除后 NewsObservation 由外键级联兜底，最后的 observation 清理只处理历史残留。

import { prisma } from "./prisma";

export const RETENTION_DAYS = 90;

export type RetentionResult = {
  cutoff: string;
  evidenceLinks: number;
  digests: number;
  newsItems: number;
  observations: number;
};

export function retentionCutoff(now: Date, days = RETENTION_DAYS): Date {
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
}

export async function cleanupNewsRetention(
  now: Date = new Date(),
  days = RETENTION_DAYS,
): Promise<RetentionResult> {
  const cutoff = retentionCutoff(now, days);
  const result: RetentionResult = {
    cutoff: cutoff.toISOString(),
    evidenceLinks: 0,
    digests: 0,
    newsItems: 0,
    observations: 0,
  };

  // 1. 证据关系：既清过期关系，也清“资讯已过期”的关系（避免悬空引用）。
  const links = await prisma.evidenceLink.deleteMany({
    where: {
      OR: [
        { createdAt: { lt: cutoff } },
        { newsItem: { lastSeenAt: { lt: cutoff } } },
      ],
    },
  });
  result.evidenceLinks = links.count;

  // 2. 简报（证据已先删，不会留下打不开的引用）。
  const digests = await prisma.digest.deleteMany({ where: { windowEnd: { lt: cutoff } } });
  result.digests = digests.count;

  // 3. 原始资讯（Observation 随外键级联删除）。
  const items = await prisma.newsItem.deleteMany({
    where: { lastSeenAt: { lt: cutoff }, evidence: { none: {} } },
  });
  result.newsItems = items.count;

  // 4. 来源观察：最后清理历史残留；仍被保留资讯引用的观察不动。
  const observations = await prisma.newsObservation.deleteMany({
    where: {
      seenAt: { lt: cutoff },
      newsItem: { lastSeenAt: { gte: cutoff } },
    },
  });
  result.observations = observations.count;

  return result;
}
