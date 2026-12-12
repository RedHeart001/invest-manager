import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => {
  const digests: any[] = [];
  const runs: any[] = [];

  function inWindow(at: Date, where: any): boolean {
    const w = where?.windowEnd;
    if (!w) return true;
    if (w instanceof Date) return at.getTime() === w.getTime();
    if (w.gte || w.lt) {
      return (!w.gte || at.getTime() >= new Date(w.gte).getTime()) &&
        (!w.lt || at.getTime() < new Date(w.lt).getTime());
    }
    return true;
  }

  function latest(rows: any[], where: any): any | null {
    return (
      rows
        .filter((r) => inWindow(new Date(r.windowEnd), where))
        .sort((a, b) => new Date(b.windowEnd).getTime() - new Date(a.windowEnd).getTime())[0] ?? null
    );
  }

  return {
    digests,
    runs,
    reset() {
      digests.length = 0;
      runs.length = 0;
    },
    prisma: {
      digest: {
        findFirst: async (args: any) => latest(digests, args?.where),
        findMany: async (args: any) => digests.filter((d) => inWindow(new Date(d.windowEnd), args?.where)),
      },
      newsBriefRun: {
        findFirst: async (args: any) => latest(runs, args?.where),
      },
      evidenceLink: { findMany: async () => [] },
      newsItem: { findMany: async () => [] },
    },
  };
});

vi.mock("./prisma", () => ({ prisma: state.prisma }));
vi.mock("./news-subscriptions", () => ({ listSubscriptions: async () => [] }));

import { getNewsFeed } from "./news-feed";

function digestAt(iso: string, id: string) {
  return {
    id,
    subscriptionId: "s1",
    subscription: { name: "半导体资讯" },
    windowStart: new Date(new Date(iso).getTime() - 8 * 3600_000),
    windowEnd: new Date(iso),
    summary: id,
    degraded: false,
    note: null,
    createdAt: new Date(iso),
  };
}

function runAt(iso: string, taskKey: string, status = "done") {
  return {
    taskKey,
    status,
    windowStart: new Date(new Date(iso).getTime() - 8 * 3600_000),
    windowEnd: new Date(iso),
    eventCount: 1,
    subscriptionCount: 1,
    generatedCount: 1,
    skippedCount: 0,
    llmCalls: 1,
    budgetReason: null,
    error: status === "failed" ? "boom" : null,
  };
}

beforeEach(() => {
  state.reset();
});

describe("资讯窗口读取", () => {
  it("指定 windowEnd 时返回同窗口的 run，而不是全局最新 run", async () => {
    state.digests.push(
      digestAt("2026-12-11T00:30:00.000Z", "d-0830"),
      digestAt("2026-12-11T08:30:00.000Z", "d-1630"),
    );
    state.runs.push(
      runAt("2026-12-11T00:30:00.000Z", "r-0830"),
      runAt("2026-12-11T08:30:00.000Z", "r-1630", "failed"),
    );

    const feed = await getNewsFeed({ windowEnd: "2026-12-11T00:30:00.000Z" });

    expect(feed.windowEnd).toBe("2026-12-11T00:30:00.000Z");
    expect(feed.digests.map((d) => d.id)).toEqual(["d-0830"]);
    expect(feed.run?.taskKey).toBe("r-0830");
  });

  it("date 取当天最新窗口，16:30 不存在时回退 08:30", async () => {
    state.digests.push(digestAt("2026-12-11T00:30:00.000Z", "morning"));
    state.runs.push(runAt("2026-12-11T00:30:00.000Z", "r-morning"));

    let feed = await getNewsFeed({ date: "2026-12-11" });
    expect(feed.windowEnd).toBe("2026-12-11T00:30:00.000Z");
    expect(feed.run?.taskKey).toBe("r-morning");

    state.digests.push(digestAt("2026-12-11T08:30:00.000Z", "evening"));
    state.runs.push(runAt("2026-12-11T08:30:00.000Z", "r-evening"));

    feed = await getNewsFeed({ date: "2026-12-11" });
    expect(feed.windowEnd).toBe("2026-12-11T08:30:00.000Z");
    expect(feed.digests.map((d) => d.id)).toEqual(["evening"]);
    expect(feed.run?.taskKey).toBe("r-evening");
  });

  it("默认窗口跟随最新 run，不跟随更旧的 digest", async () => {
    state.digests.push(digestAt("2026-12-11T00:30:00.000Z", "morning"));
    state.runs.push(
      runAt("2026-12-11T00:30:00.000Z", "r-morning"),
      runAt("2026-12-11T08:30:00.000Z", "r-evening", "failed"),
    );

    const feed = await getNewsFeed();

    expect(feed.windowEnd).toBe("2026-12-11T08:30:00.000Z");
    expect(feed.digests).toEqual([]);
    expect(feed.run?.taskKey).toBe("r-evening");
    expect(feed.run?.status).toBe("failed");
  });

  it("默认窗口在 run 与 digest 中取较新的一个", async () => {
    state.digests.push(digestAt("2026-12-11T08:30:00.000Z", "newer-digest"));
    state.runs.push(runAt("2026-12-11T00:30:00.000Z", "older-run"));

    const feed = await getNewsFeed();

    expect(feed.windowEnd).toBe("2026-12-11T08:30:00.000Z");
    expect(feed.digests.map((d) => d.id)).toEqual(["newer-digest"]);
    expect(feed.run).toBeNull();
  });

  it("当天无数据返回 windowEnd: null，不伪造 16:30", async () => {
    state.digests.push(digestAt("2026-12-11T00:30:00.000Z", "other-day"));

    const feed = await getNewsFeed({ date: "2026-12-10" });

    expect(feed.windowEnd).toBeNull();
    expect(feed.run).toBeNull();
    expect(feed.digests).toEqual([]);
  });
});
