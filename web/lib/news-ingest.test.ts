import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => {
  const items = new Map<string, { id: string; urlHash: string; lastSeenAt: Date; title: string }>();
  const observations = new Set<string>();
  const links = new Set<string>();
  // R23 批2：采集账（`CollectionRun`）。stub 与 schema 同形：taskKey 唯一、countsJson 是 TEXT。
  const runs = new Map<
    string,
    { taskKey: string; startedAt: Date; finishedAt: Date | null; status: string; countsJson: string | null }
  >();
  let seq = 0;
  const nextId = (p: string) => `${p}-${++seq}`;
  return {
    items,
    observations,
    links,
    runs,
    reset() {
      items.clear();
      observations.clear();
      links.clear();
      runs.clear();
      seq = 0;
    },
    prisma: {
      tag: {
        findMany: async () =>
          [
            "semiconductor",
            "foundry",
            "gold",
            "ai",
            "compute",
            "rare_metals",
            "rare_earth",
            "dividend",
            "supply_demand",
          ].map((slug) => ({
            id: `tag-${slug}`,
            slug,
            category: slug === "supply_demand" ? "event" : "domain",
          })),
      },
      newsSource: { upsert: async () => ({}) },
      newsItem: {
        findUnique: async ({ where }: { where: { urlHash: string } }) => items.get(where.urlHash) ?? null,
        create: async ({ data }: { data: Record<string, unknown> }) => {
          const hash = String(data.urlHash);
          if (items.has(hash)) throw { code: "P2002" };
          const row = {
            id: nextId("news"),
            urlHash: hash,
            lastSeenAt: data.lastSeenAt as Date,
            title: String(data.title),
          };
          items.set(hash, row);
          return { id: row.id };
        },
        update: async ({ where, data }: { where: { id: string }; data: { lastSeenAt: Date } }) => {
          for (const row of items.values()) {
            if (row.id === where.id) row.lastSeenAt = data.lastSeenAt;
          }
          return {};
        },
      },
      newsObservation: {
        create: async ({ data }: { data: { observationKey: string } }) => {
          if (observations.has(data.observationKey)) throw { code: "P2002" };
          observations.add(data.observationKey);
          return {};
        },
      },
      newsItemTag: {
        create: async ({ data }: { data: { newsItemId: string; tagId: string } }) => {
          const key = `${data.newsItemId}:${data.tagId}`;
          if (links.has(key)) throw { code: "P2002" };
          links.add(key);
          return {};
        },
      },
      collectionRun: {
        findUnique: async ({ where }: { where: { taskKey: string } }) => runs.get(where.taskKey) ?? null,
        create: async ({ data }: { data: Record<string, unknown> }) => {
          const key = String(data.taskKey);
          if (runs.has(key)) throw { code: "P2002" };
          const row = {
            taskKey: key,
            startedAt: data.startedAt as Date,
            finishedAt: (data.finishedAt as Date) ?? null,
            status: String(data.status ?? "done"),
            countsJson: (data.countsJson as string) ?? null,
          };
          runs.set(key, row);
          return row;
        },
        update: async ({ where, data }: { where: { taskKey: string }; data: Record<string, unknown> }) => {
          const row = runs.get(where.taskKey);
          if (row) {
            row.finishedAt = (data.finishedAt as Date) ?? row.finishedAt;
            row.status = String(data.status ?? row.status);
            row.countsJson = (data.countsJson as string) ?? row.countsJson;
          }
          return row ?? {};
        },
      },
    },
  };
});

vi.mock("./prisma", () => ({ prisma: db.prisma }));
vi.mock("./sse", () => ({ broadcast: vi.fn() }));

import {
  canonicalizeUrl,
  hashNews,
  ingestNewsItems,
  normalizeEvent,
  selectBoundedEvents,
} from "./news-ingest";

beforeEach(() => db.reset());

const raw = (over: Record<string, unknown> = {}) => ({
  title: "晶圆代工涨价",
  summary: "半导体设备订单回暖",
  url: "https://example.com/a?utm_source=x#top",
  time: "2026-12-11T08:00:00+08:00",
  via: ["cls"],
  ...over,
});

describe("R23 / B4 URL 规范化与哈希", () => {
  it("去追踪参数、fragment、尾斜杠并排序参数", () => {
    expect(canonicalizeUrl("https://Example.com:443/a/?b=2&utm_x=1&a=1#h")).toBe(
      "https://example.com/a?a=1&b=2",
    );
    expect(canonicalizeUrl("ftp://example.com/a")).toBeNull();
    expect(canonicalizeUrl("not-a-url")).toBeNull();
  });

  it("同一规范 URL 无论来源都得到同一 urlHash；内容哈希只看标题摘要", () => {
    const a = hashNews({ canonicalUrl: "https://example.com/a", source: "cls", title: "t", summary: "s", publishedRaw: "" });
    const b = hashNews({ canonicalUrl: "https://example.com/a", source: "tavily", title: "t2", summary: "s2", publishedRaw: "" });
    expect(a.urlHash).toBe(b.urlHash);
    expect(a.contentHash).not.toBe(b.contentHash);
  });
});

describe("R23 / B4 有界投影", () => {
  it("每领域 ≤20、单批 ≤60，记录截断数", () => {
    const events = Array.from({ length: 80 }, (_, i) => {
      const domain = ["半导体", "黄金", "AI", "稀土"][i % 4];
      return normalizeEvent(
        { title: `${domain} 新闻 ${i}`, url: `https://example.com/${i}`, via: ["cls"] },
        "data-service",
      )!;
    });
    const r = selectBoundedEvents(events);
    expect(r.selected.length).toBe(60);
    expect(r.truncated).toBe(20);
    for (const n of Object.values(r.byDomain)) expect(n).toBeLessThanOrEqual(20);
  });
});

describe("R23 / B4 落库幂等与去重", () => {
  it("相同 observation 重放 inserted=0，只更新 lastSeenAt，不重复原文", async () => {
    const first = await ingestNewsItems({ items: [raw()] });
    expect(first.inserted).toBe(1);
    expect(first.observations).toBe(1);
    const before = [...db.items.values()][0].lastSeenAt.getTime();

    const second = await ingestNewsItems({ items: [raw()] });
    expect(second.inserted).toBe(0);
    expect(second.skipped).toBe(1);
    expect(second.observations).toBe(0);
    expect(db.items.size).toBe(1);
    expect([...db.items.values()][0].lastSeenAt.getTime()).toBeGreaterThanOrEqual(before);
  });

  it("同 URL 跨源只落一份原文，来源观察分别保留", async () => {
    const r = await ingestNewsItems({
      items: [
        raw({ via: ["cls"] }),
        raw({ via: ["eastmoney-news"], title: "同一篇的不同包装", time: "2026-12-11T08:00:00+08:00" }),
      ],
    });
    expect(r.inserted).toBe(1);
    expect(db.items.size).toBe(1);
    expect(r.observations).toBe(2); // 同一原文，两个来源观察各自保留
  });

  it("同 URL 跨日归并；同领域不同标题不误并", async () => {
    await ingestNewsItems({ items: [raw({ time: "2026-12-11T08:00:00+08:00" })] });
    await ingestNewsItems({ items: [raw({ time: "2026-12-12T08:00:00+08:00" })] });
    expect(db.items.size).toBe(1);

    await ingestNewsItems({
      items: [
        raw({ title: "半导体设备新订单", url: "https://example.com/b", via: ["cls"] }),
        raw({ title: "晶圆代工产能利用率回升", url: "https://example.com/c", via: ["cls"] }),
      ],
    });
    expect(db.items.size).toBe(3);
  });

  it("并发 ingest 撞唯一约束时不产生重复（P2002 → 回读）", async () => {
    const original = db.prisma.newsItem.create;
    let once = true;
    db.prisma.newsItem.create = async (args) => {
      if (once) {
        once = false;
        // 模拟另一路已经写入：先写库，再让本路撞唯一键。
        const hash = String(args.data.urlHash);
        db.items.set(hash, {
          id: "news-race",
          urlHash: hash,
          lastSeenAt: new Date(),
          title: String(args.data.title),
        });
        throw { code: "P2002" };
      }
      return original(args);
    };
    try {
      const r = await ingestNewsItems({ items: [raw()] });
      expect(r.inserted).toBe(0);
      expect(r.skipped).toBe(1);
      expect(db.items.size).toBe(1);
    } finally {
      db.prisma.newsItem.create = original;
    }
  });

  it("空白条目计入 invalid，不落库", async () => {
    const r = await ingestNewsItems({ items: [{ title: "   ", summary: "" }] });
    expect(r.inserted).toBe(0);
    expect(r.invalid).toBe(1);
  });
});

describe("R23 批2：采集账（CollectionRun）", () => {
  const WINDOW = "2026-12-11T08:30:00.000Z";

  function counts(taskKey: string) {
    const row = db.runs.get(`news-collect:${taskKey}`);
    expect(row).toBeTruthy();
    return JSON.parse(row!.countsJson!) as Record<string, unknown>;
  }

  it("正常一轮写入账本，countsJson 字段齐全且 taskKey 由 windowEnd 派生", async () => {
    const r = await ingestNewsItems({ items: [raw()], windowEnd: WINDOW, trigger: "post-market" });
    expect(r.collectionRun).toMatchObject({ ok: true, taskKey: `news-collect:${WINDOW}` });
    expect(db.runs.size).toBe(1);

    const c = counts(WINDOW);
    expect(c.windowEnd).toBe(WINDOW);
    expect(c.windowEndSource).toBe("payload");
    expect(c.rounds).toBe(1);
    expect(c.lastInserted).toBe(1);
    expect(c.totalInserted).toBe(1);
    expect(c.received).toBe(1);
    expect(c.byDomain).toEqual({ semiconductor: 1 });
    expect(c.sourceFailures).toEqual([]);
    // 没送 startedAt ⇒ 不编造：标 unknown，读侧据此不展示耗时。
    expect(c.startedAtSource).toBe("unknown");
    expect(db.runs.get(`news-collect:${WINDOW}`)!.startedAt).toEqual(
      db.runs.get(`news-collect:${WINDOW}`)!.finishedAt,
    );
  });

  it("同窗口第二轮累加：rounds+1、totalInserted 累加、lastInserted 只记本轮", async () => {
    await ingestNewsItems({ items: [raw()], windowEnd: WINDOW });
    await ingestNewsItems({
      items: [raw({ url: "https://example.com/b", title: "另一条" })],
      windowEnd: WINDOW,
    });
    expect(db.runs.size).toBe(1);
    const c = counts(WINDOW);
    expect(c.rounds).toBe(2);
    expect(c.totalInserted).toBe(2);
    expect(c.lastInserted).toBe(1);

    // 第三轮全去重：inserted=0 也必须记一轮（"跑了但没新的"是信息，不是无账）。
    const third = await ingestNewsItems({ items: [raw()], windowEnd: WINDOW });
    expect(third.inserted).toBe(0);
    const c3 = counts(WINDOW);
    expect(c3.rounds).toBe(3);
    expect(c3.totalInserted).toBe(2);
    expect(c3.lastInserted).toBe(0);
    expect(c3.skipped).toBe(1);
  });

  it("缺 windowEnd 时按 30 分钟向下取整兜底，并标明是推导值", async () => {
    const r = await ingestNewsItems({ items: [raw()] });
    const key = r.collectionRun.taskKey;
    expect(key.startsWith("news-collect:")).toBe(true);
    const iso = key.slice("news-collect:".length);
    const at = new Date(iso);
    // 30 分钟边界：分钟只能是 0 或 30；秒／毫秒必须归零。
    // （UTC 与北京时间的 30 分钟边界重合——480 分钟是 30 的整数倍——所以这里用 UTC 判据
    // 与 DS 侧按北京时间取整得到的是同一个瞬间。）
    expect([0, 30]).toContain(at.getUTCMinutes());
    expect(at.getUTCSeconds()).toBe(0);
    expect(at.getUTCMilliseconds()).toBe(0);
    expect(at.getTime()).toBeLessThanOrEqual(Date.now());
    expect(Date.now() - at.getTime()).toBeLessThan(31 * 60 * 1000);

    const c = JSON.parse(db.runs.get(key)!.countsJson!) as Record<string, unknown>;
    expect(c.windowEndSource).toBe("derived");
    expect(c.windowEnd).toBe(iso);
  });

  it("sourceFailures 原样入账，只留两个字符串字段", async () => {
    await ingestNewsItems({
      items: [raw()],
      windowEnd: WINDOW,
      sourceFailures: [{ source: "tavily", reason: "未配置 SEARCH_API_KEY" }],
    });
    expect(counts(WINDOW).sourceFailures).toEqual([
      { source: "tavily", reason: "未配置 SEARCH_API_KEY" },
    ]);

    await ingestNewsItems({
      items: [raw()],
      windowEnd: WINDOW,
      sourceFailures: [{ source: "", reason: "空源被丢" }, { source: "cls", reason: "timeout" }],
    });
    // 失败记的是**最近一轮还挂着谁**，不是历史累计：恢复的源不该攒成永久警报。
    expect(counts(WINDOW).sourceFailures).toEqual([{ source: "cls", reason: "timeout" }]);
  });

  it("送了 startedAt 就用它（采集区间起点，不是 Web 处理回调的时刻）", async () => {
    const startedAt = "2026-12-11T08:30:02.000Z";
    await ingestNewsItems({ items: [raw()], windowEnd: WINDOW, startedAt });
    const row = db.runs.get(`news-collect:${WINDOW}`)!;
    expect(row.startedAt.toISOString()).toBe(startedAt);
    expect(counts(WINDOW).startedAtSource).toBe("payload");
  });

  it("账本写入抛错不让 ingest 失败（失败只降级）", async () => {
    const original = db.prisma.collectionRun.findUnique;
    db.prisma.collectionRun.findUnique = async () => {
      throw new Error("db locked");
    };
    try {
      const r = await ingestNewsItems({ items: [raw()], windowEnd: WINDOW });
      expect(r.inserted).toBe(1);
      expect(r.collectionRun.ok).toBe(false);
      expect(r.collectionRun.reason).toContain("db locked");
    } finally {
      db.prisma.collectionRun.findUnique = original;
    }
  });

  it("旧账 countsJson 坏了不阻塞：本轮从空白重新累加", async () => {
    await ingestNewsItems({ items: [raw()], windowEnd: WINDOW });
    db.runs.get(`news-collect:${WINDOW}`)!.countsJson = "{ 不是 json";
    await ingestNewsItems({ items: [raw({ url: "https://example.com/b", title: "另一条" })], windowEnd: WINDOW });
    const c = counts(WINDOW);
    expect(c.rounds).toBe(1);
    expect(c.totalInserted).toBe(1);
  });
});
