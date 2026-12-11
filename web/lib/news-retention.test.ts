import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: string[] = [];
const counts: Record<string, number> = {};

vi.mock("./prisma", () => ({
  prisma: {
    evidenceLink: {
      deleteMany: async () => {
        calls.push("evidenceLink");
        return { count: counts.evidenceLink ?? 0 };
      },
    },
    digest: {
      deleteMany: async () => {
        calls.push("digest");
        return { count: counts.digest ?? 0 };
      },
    },
    newsItem: {
      deleteMany: async () => {
        calls.push("newsItem");
        return { count: counts.newsItem ?? 0 };
      },
    },
    newsObservation: {
      deleteMany: async () => {
        calls.push("newsObservation");
        return { count: counts.newsObservation ?? 0 };
      },
    },
  },
}));

import { cleanupNewsRetention, retentionCutoff } from "./news-retention";

beforeEach(() => {
  calls.length = 0;
  for (const k of Object.keys(counts)) delete counts[k];
});

describe("R23 / B7 90 天清理", () => {
  it("按证据关系 → 简报 → 资讯 → 来源观察的顺序删除", async () => {
    counts.evidenceLink = 3;
    counts.digest = 2;
    counts.newsItem = 5;
    counts.newsObservation = 7;
    const r = await cleanupNewsRetention(new Date("2026-12-11T00:00:00Z"));
    expect(calls).toEqual(["evidenceLink", "digest", "newsItem", "newsObservation"]);
    expect(r).toMatchObject({ evidenceLinks: 3, digests: 2, newsItems: 5, observations: 7 });
    expect(r.cutoff).toBe(retentionCutoff(new Date("2026-12-11T00:00:00Z")).toISOString());
  });

  it("先删证据关系再删资讯，杜绝悬空 EvidenceLink", async () => {
    await cleanupNewsRetention(new Date("2026-12-11T00:00:00Z"));
    expect(calls.indexOf("evidenceLink")).toBeLessThan(calls.indexOf("newsItem"));
    expect(calls.indexOf("digest")).toBeLessThan(calls.indexOf("newsItem"));
  });

  it("保留期可覆盖；默认 90 天", () => {
    const now = new Date("2026-12-11T00:00:00Z");
    expect(retentionCutoff(now).toISOString()).toBe("2026-09-12T00:00:00.000Z");
    expect(retentionCutoff(now, 7).toISOString()).toBe("2026-12-04T00:00:00.000Z");
  });
});
