import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => {
  const digests: any[] = [];
  const runs: any[] = [];
  // R23 批2：采集账（`CollectionRun`），按 taskKey 精确取（与生产读法一致：同窗口同源）。
  const collections: any[] = [];
  const calls = {
    digestFindFirst: 0,
    digestFindMany: 0,
    runFindFirst: 0,
    collectionFindUnique: 0,
    evidenceLinkFindMany: 0,
  };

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
    collections,
    calls,
    reset() {
      digests.length = 0;
      runs.length = 0;
      collections.length = 0;
      calls.digestFindFirst = 0;
      calls.digestFindMany = 0;
      calls.runFindFirst = 0;
      calls.collectionFindUnique = 0;
      calls.evidenceLinkFindMany = 0;
    },
    prisma: {
      digest: {
        findFirst: async (args: any) => {
          calls.digestFindFirst += 1;
          return latest(digests, args?.where);
        },
        findMany: async (args: any) => {
          calls.digestFindMany += 1;
          return digests.filter((d) => inWindow(new Date(d.windowEnd), args?.where));
        },
      },
      newsBriefRun: {
        findFirst: async (args: any) => {
          calls.runFindFirst += 1;
          return latest(runs, args?.where);
        },
      },
      collectionRun: {
        findUnique: async ({ where }: { where: { taskKey: string } }) => {
          calls.collectionFindUnique += 1;
          return collections.find((c) => c.taskKey === where.taskKey) ?? null;
        },
      },
      evidenceLink: {
        findMany: async () => {
          calls.evidenceLinkFindMany += 1;
          return [];
        },
      },
    },
  };
});

vi.mock("./prisma", () => ({ prisma: state.prisma }));
vi.mock("./news-subscriptions", () => ({ listSubscriptions: vi.fn(async () => []) }));

import { getNewsFeed } from "./news-feed";
import { listSubscriptions } from "./news-subscriptions";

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
  vi.mocked(listSubscriptions).mockReset();
  vi.mocked(listSubscriptions).mockResolvedValue([]);
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function collectionAt(iso: string, over: Record<string, unknown> = {}) {
  return {
    taskKey: `news-collect:${iso}`,
    startedAt: new Date(iso),
    finishedAt: new Date(new Date(iso).getTime() + 128_000),
    status: "done",
    countsJson: JSON.stringify({
      windowEnd: iso,
      windowEndSource: "payload",
      rounds: 2,
      lastInserted: 3,
      totalInserted: 7,
      received: 9,
      skipped: 5,
      invalid: 1,
      truncated: 0,
      observations: 6,
      byDomain: { semiconductor: 4, gold: 3 },
      sourceFailures: [],
      startedAtSource: "payload",
      ...over,
    }),
  };
}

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

describe("R23 批2：采集账与屏上窗口同源", () => {
  it("collection 取屏上窗口那一份，不做「全局最新」回落", async () => {
    state.digests.push(digestAt("2026-12-11T00:30:00.000Z", "d-0830"));
    state.collections.push(
      collectionAt("2026-12-11T00:30:00.000Z", { totalInserted: 2 }),
      collectionAt("2026-12-11T08:30:00.000Z", { totalInserted: 7 }),
    );

    const feed = await getNewsFeed({ windowEnd: "2026-12-11T00:30:00.000Z" });

    expect(feed.collection?.taskKey).toBe("news-collect:2026-12-11T00:30:00.000Z");
    expect(feed.collection?.totalInserted).toBe(2);
  });

  it("无对应窗口账本 ⇒ collection: null（不冒充「无异常」）", async () => {
    state.digests.push(digestAt("2026-12-11T00:30:00.000Z", "d-0830"));
    state.collections.push(collectionAt("2026-12-11T08:30:00.000Z"));

    const feed = await getNewsFeed({ windowEnd: "2026-12-11T00:30:00.000Z" });
    expect(feed.collection).toBeNull();
  });

  it("countsJson 非法 JSON ⇒ collection: null，不抛", async () => {
    state.digests.push(digestAt("2026-12-11T00:30:00.000Z", "d-0830"));
    state.collections.push({
      ...collectionAt("2026-12-11T00:30:00.000Z"),
      countsJson: "{ 坏了",
    });

    const feed = await getNewsFeed({ windowEnd: "2026-12-11T00:30:00.000Z" });
    expect(feed.collection).toBeNull();
    expect(feed.digests.map((d) => d.id)).toEqual(["d-0830"]);
  });

  it("startedAtUnknown 与 sourceFailures 透出", async () => {
    state.digests.push(digestAt("2026-12-11T00:30:00.000Z", "d-0830"));
    state.collections.push(
      collectionAt("2026-12-11T00:30:00.000Z", {
        startedAtSource: "unknown",
        sourceFailures: [{ source: "tavily", reason: "未配置 SEARCH_API_KEY" }],
      }),
    );

    const feed = await getNewsFeed({ windowEnd: "2026-12-11T00:30:00.000Z" });
    expect(feed.collection?.startedAtUnknown).toBe(true);
    expect(feed.collection?.sourceFailures).toEqual([
      { source: "tavily", reason: "未配置 SEARCH_API_KEY" },
    ]);
  });

  it("账本读失败只让 collection 变 null，feed 照常返回", async () => {
    state.digests.push(digestAt("2026-12-11T00:30:00.000Z", "d-0830"));
    const original = state.prisma.collectionRun.findUnique;
    state.prisma.collectionRun.findUnique = async () => {
      throw new Error("db down");
    };
    try {
      const feed = await getNewsFeed({ windowEnd: "2026-12-11T00:30:00.000Z" });
      expect(feed.collection).toBeNull();
      expect(feed.digests.map((d) => d.id)).toEqual(["d-0830"]);
    } finally {
      state.prisma.collectionRun.findUnique = original;
    }
  });
});

describe("P2-3：独立查询并行", () => {
  const ISO = "2026-12-11T00:30:00.000Z";

  it("显式 windowEnd：订阅、digests、run、collection 立即并行，links 等 digests 返回", async () => {
    state.digests.push(digestAt(ISO, "d-0830"));
    state.runs.push(runAt(ISO, "r-0830"));
    state.collections.push(collectionAt(ISO));

    const subsGate = deferred<any[]>();
    vi.mocked(listSubscriptions).mockImplementation(() => subsGate.promise);
    const digestGate = deferred<any[]>();
    const originalDigestFindMany = state.prisma.digest.findMany;
    state.prisma.digest.findMany = async () => {
      state.calls.digestFindMany += 1;
      return digestGate.promise;
    };

    try {
      const feedPromise = getNewsFeed({ windowEnd: ISO });
      expect(listSubscriptions).toHaveBeenCalledTimes(1);
      expect(state.calls.digestFindMany).toBe(1);
      expect(state.calls.runFindFirst).toBe(1);
      expect(state.calls.collectionFindUnique).toBe(1);
      expect(state.calls.digestFindFirst).toBe(0);
      expect(state.calls.evidenceLinkFindMany).toBe(0);

      digestGate.resolve([state.digests[0]]);
      await new Promise((r) => setTimeout(r, 0));
      expect(state.calls.evidenceLinkFindMany).toBe(0); // 订阅未回，feed 尚未推进到 links

      subsGate.resolve([]);
      const feed = await feedPromise;
      expect(feed.windowEnd).toBe(ISO);
      expect(feed.digests.map((d) => d.id)).toEqual(["d-0830"]);
      expect(feed.run?.taskKey).toBe("r-0830");
      expect(feed.collection?.taskKey).toBe(`news-collect:${ISO}`);
      expect(state.calls.evidenceLinkFindMany).toBe(1);
    } finally {
      state.prisma.digest.findMany = originalDigestFindMany;
    }
  });

  it("无显式 windowEnd：订阅与窗口探测并行；digests 未完成前已发起 run 与 collection", async () => {
    state.digests.push(digestAt(ISO, "d-0830"));
    state.runs.push(runAt(ISO, "r-0830"));
    state.collections.push(collectionAt(ISO));

    const subsGate = deferred<any[]>();
    vi.mocked(listSubscriptions).mockImplementation(() => subsGate.promise);
    const digestGate = deferred<any[]>();
    const originalDigestFindMany = state.prisma.digest.findMany;
    state.prisma.digest.findMany = async () => {
      state.calls.digestFindMany += 1;
      return digestGate.promise;
    };

    try {
      const feedPromise = getNewsFeed();
      // 订阅未回前，latestWindow 已并行启动。
      expect(listSubscriptions).toHaveBeenCalledTimes(1);
      expect(state.calls.digestFindFirst).toBe(1);
      expect(state.calls.runFindFirst).toBe(1);
      expect(state.calls.digestFindMany).toBe(0);
      expect(state.calls.collectionFindUnique).toBe(0);

      subsGate.resolve([]);
      await new Promise((r) => setTimeout(r, 0));
      // digests 仍挂起，但同窗口的 run 与 collection 已发起。
      expect(state.calls.digestFindMany).toBe(1);
      expect(state.calls.runFindFirst).toBe(2); // latestWindow + 同窗口 run
      expect(state.calls.collectionFindUnique).toBe(1);
      expect(state.calls.evidenceLinkFindMany).toBe(0);

      digestGate.resolve([state.digests[0]]);
      const feed = await feedPromise;
      expect(feed.windowEnd).toBe(ISO);
      expect(feed.digests.map((d) => d.id)).toEqual(["d-0830"]);
      expect(feed.run?.taskKey).toBe("r-0830");
      expect(feed.collection?.taskKey).toBe(`news-collect:${ISO}`);
      expect(state.calls.evidenceLinkFindMany).toBe(1);
    } finally {
      state.prisma.digest.findMany = originalDigestFindMany;
    }
  });
});
