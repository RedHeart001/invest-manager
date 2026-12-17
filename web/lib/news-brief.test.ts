import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => {
  const runs = new Map<string, any>();
  const subs: any[] = [];
  const events: any[] = [];
  const digests = new Map<string, any>();
  const links = new Set<string>();
  const calls = { evidenceLinkCreateMany: 0, evidenceLinkCreate: 0, newsItemFindMany: 0 };
  let seq = 0;
  const id = (p: string) => `${p}-${++seq}`;
  return {
    runs,
    subs,
    events,
    digests,
    links,
    calls,
    reset() {
      runs.clear();
      subs.length = 0;
      events.length = 0;
      digests.clear();
      links.clear();
      calls.evidenceLinkCreateMany = 0;
      calls.evidenceLinkCreate = 0;
      calls.newsItemFindMany = 0;
      seq = 0;
    },
    prisma: {
      newsBriefRun: {
        findUnique: async ({ where }: any) => runs.get(where.taskKey) ?? null,
        upsert: async ({ where, create, update }: any) => {
          const existing = runs.get(where.taskKey);
          if (existing) {
            Object.assign(existing, update, { updatedAt: new Date() });
            return existing;
          }
          const row = { id: id("run"), createdAt: new Date(), updatedAt: new Date(), ...create };
          runs.set(where.taskKey, row);
          return row;
        },
        update: async ({ where, data }: any) => {
          const row = runs.get(where.taskKey);
          if (!row) throw new Error("run not found");
          Object.assign(row, data, { updatedAt: new Date() });
          return row;
        },
        aggregate: async ({ where }: any) => {
          let sum = 0;
          for (const row of runs.values()) {
            if (!where?.windowEnd?.gte || row.windowEnd >= where.windowEnd.gte) sum += row.llmCalls ?? 0;
          }
          return { _sum: { llmCalls: sum } };
        },
      },
      subscription: {
        findMany: async ({ where }: any) => subs.filter((s) => where?.enabled === undefined || s.enabled === where.enabled),
      },
      newsItem: {
        findMany: async ({ where }: any) => {
          calls.newsItemFindMany += 1;
          return events.filter((e) => {
            const gte = where?.lastSeenAt?.gte;
            const lte = where?.lastSeenAt?.lte;
            return (!gte || e.lastSeenAt >= gte) && (!lte || e.lastSeenAt <= lte);
          });
        },
      },
      digest: {
        create: async ({ data }: any) => {
          const key = `${data.subscriptionId}:${data.windowEnd.toISOString()}`;
          if (digests.has(key)) throw { code: "P2002" };
          const row = { id: id("digest"), ...data };
          digests.set(key, row);
          return { id: row.id };
        },
      },
      evidenceLink: {
        createMany: async ({ data }: any) => {
          calls.evidenceLinkCreateMany += 1;
          const rows = Array.isArray(data) ? data : [data];
          const keys = rows.map((r: any) => `${r.ownerType}:${r.ownerId}:${r.newsItemId}`);
          if (keys.some((k: string) => links.has(k))) throw { code: "P2002" };
          for (const k of keys) links.add(k);
          return { count: keys.length };
        },
        create: async ({ data }: any) => {
          calls.evidenceLinkCreate += 1;
          const key = `${data.ownerType}:${data.ownerId}:${data.newsItemId}`;
          if (links.has(key)) throw { code: "P2002" };
          links.add(key);
          return {};
        },
      },
    },
  };
});

vi.mock("./prisma", () => ({ prisma: state.prisma }));
vi.mock("./sse", () => ({ broadcast: vi.fn() }));
// 批4：默认 `chat` 走 `chatJsonWithUsage`。离线不触真实 LLM，把它换成受控替身，
// 这样「默认路径（真 LLM）如何记账」才可测；注入 `opts.chat` 的既有用例不受影响
// （它们显式传 chat，根本走不到这个替身）。
const llm = vi.hoisted(() => ({ impl: null as null | ((s: string, u: string) => Promise<unknown>) }));
vi.mock("./llm", () => ({
  chatJsonWithUsage: async (system: string, user: string, _timeoutMs?: number) => {
    if (!llm.impl) throw new Error("llm.usage 未设置");
    return llm.impl(system, user);
  },
}));

import { briefTaskKey, objectiveSummary, runNewsBriefs, validateGeneratedBrief } from "./news-brief";

const now = new Date("2026-12-11T09:00:00+08:00");
const windowEnd = new Date("2026-12-11T08:30:00+08:00");

function sub(id: string, name: string, slugs: string[]): any {
  return {
    id,
    name,
    frequency: "daily",
    enabled: true,
    createdAt: new Date("2026-12-01T00:00:00+08:00"),
    updatedAt: new Date(),
    tags: slugs.map((slug) => ({
      tag: { slug, name: slug, category: slug === "semiconductor" || slug === "gold" ? "domain" : "domain" },
    })),
  };
}

function event(id: string, title: string, slugs: string[], day = "2026-12-11T07:30:00+08:00"): any {
  return {
    id,
    title,
    summary: title,
    source: "cls",
    publishedAt: new Date(day),
    lastSeenAt: new Date(day),
    tags: slugs.map((slug) => ({ tag: { slug, name: slug } })),
  };
}

function valid(id: string, eventIds: string[]) {
  return {
    subscriptions: [
      {
        id,
        summary: "本期出现一条值得跟踪的变化",
        points: [{ text: "晶圆代工涨价", evidenceIds: eventIds }],
        gaps: ["缺少价格数据"],
      },
    ],
  };
}

beforeEach(() => {
  state.reset();
  llm.impl = null;
});

describe("R23 / B5 证据校验与降级", () => {
  it("合法证据通过；未知证据 ID 整条拒绝", () => {
    const allowed = new Set(["e1", "e2"]);
    expect(validateGeneratedBrief(valid("s1", ["e1"]).subscriptions[0], allowed).ok).toBe(true);
    const bad = validateGeneratedBrief(valid("s1", ["e1", "ghost"]).subscriptions[0], allowed);
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.reason).toContain("未知证据 ID");
  });

  it("缺少证据 ID 也拒绝，不能洗掉引用后照常发布", () => {
    const v = validateGeneratedBrief(
      { id: "s1", summary: "结论", points: [{ text: "无证据" }] },
      new Set(["e1"]),
    );
    expect(v.ok).toBe(false);
  });

  it("无新增事件不调用 LLM，只记录 no-new-events", async () => {
    state.subs.push(sub("s1", "半导体资讯", ["semiconductor"]));
    const chat = vi.fn();
    const r = await runNewsBriefs({ now, windowEnd, chat });
    expect(chat).not.toHaveBeenCalled();
    expect(r.status).toBe("done");
    expect(r.llmCalls).toBe(0);
    expect(r.budgetReason).toBe("no-new-events");
    expect(state.digests.size).toBe(0);
  });

  it("无订阅不调用 LLM", async () => {
    const chat = vi.fn();
    const r = await runNewsBriefs({ now, windowEnd, chat });
    expect(chat).not.toHaveBeenCalled();
    expect(r.budgetReason).toBe("no-subscription");
    expect(r.generatedCount).toBe(0);
  });
});

describe("R23 / B5 共享简报与幂等", () => {
  it("五个订阅共享一次调用，证据回链真实事件", async () => {
    for (let i = 1; i <= 5; i += 1) {
      state.subs.push(sub(`s${i}`, `订阅${i}`, ["semiconductor"]));
      state.events.push(event(`e${i}`, `半导体新闻${i}`, ["foundry"]));
    }
    const chat = vi.fn(async () => ({
      subscriptions: Array.from({ length: 5 }, (_, i) => ({
        id: `s${i + 1}`,
        summary: "本期变化",
        points: [{ text: "晶圆代工涨价", evidenceIds: [`e${i + 1}`] }],
      })),
    }));
    const r = await runNewsBriefs({ now, windowEnd, chat });
    expect(chat).toHaveBeenCalledTimes(1);
    expect(r.generatedCount).toBe(5);
    expect(r.llmCalls).toBe(1);
    expect(state.digests.size).toBe(5);
    expect(state.links.size).toBe(5);
    for (const d of state.digests.values()) {
      expect(JSON.parse(d.evidenceIdsJson).length).toBeGreaterThan(0);
      expect(d.degraded).toBe(false);
    }
  });

  it("同一窗口重复回调不重复生成、不重复调用 LLM", async () => {
    state.subs.push(sub("s1", "半导体资讯", ["semiconductor"]));
    state.events.push(event("e1", "晶圆代工涨价", ["foundry"]));
    const chat = vi.fn(async () => valid("s1", ["e1"]));
    const first = await runNewsBriefs({ now, windowEnd, chat });
    expect(first.generatedCount).toBe(1);
    const second = await runNewsBriefs({ now, windowEnd, chat });
    expect(second.status).toBe("skipped");
    expect(second.budgetReason).toBe("same-window-already-claimed");
    expect(chat).toHaveBeenCalledTimes(1);
    expect(state.digests.size).toBe(1);
  });

  it("模型返回未知证据 → 降级为客观摘录，仍只引用真实事件", async () => {
    state.subs.push(sub("s1", "半导体资讯", ["semiconductor"]));
    state.events.push(event("e1", "晶圆代工涨价", ["foundry"]), event("e2", "设备订单回暖", ["equipment_materials"]));
    const chat = vi.fn(async () => valid("s1", ["e1", "ghost"]));
    const r = await runNewsBriefs({ now, windowEnd, chat });
    expect(r.generatedCount).toBe(1);
    const d = [...state.digests.values()][0];
    expect(d.degraded).toBe(true);
    const ids = JSON.parse(d.evidenceIdsJson) as string[];
    expect(ids).toContain("e1");
    expect(ids).not.toContain("ghost");
    expect(d.note).toContain("未知证据 ID");
    expect(d.summary).toContain("客观摘录");
  });

  it("同类别 OR：父级订阅能命中子级标签", async () => {
    state.subs.push(sub("s1", "稀有金属", ["rare_metals"]));
    state.events.push(event("e1", "稀土出口管制", ["rare_earth"]));
    const chat = vi.fn(async () => valid("s1", ["e1"]));
    const r = await runNewsBriefs({ now, windowEnd, chat });
    expect(r.generatedCount).toBe(1);
  });

  it("跨类别 AND：只命中领域、缺主题事件时不生成", async () => {
    state.subs.push(sub("s1", "AI供需", ["ai", "supply_demand"]));
    state.events.push(event("e1", "大模型发布", ["llm"]));
    const chat = vi.fn();
    const r = await runNewsBriefs({ now, windowEnd, chat });
    expect(chat).not.toHaveBeenCalled();
    expect(r.generatedCount).toBe(0);
    expect(r.budgetReason).toBe("no-new-events");
  });

  // 2026-12-11 装载后真实链路一轮复现：16:47 手动触发，DS 给出的 windowEnd 被
  // 向下取整到 16:30，而同一批事件由本轮 ingest 以 16:47 落库 ⇒ 旧实现在
  // `lte: windowEnd` 上把它们全排除，`eventCount=0` 且被记成“本窗口没有新增”。
  // 这条用真实先后关系锁住“本轮刚落库的事件必须进入本期简报”。
  it("窗口结束后才落库的本轮事件必须计入（windowEnd 早于 now）", async () => {
    const lateNow = new Date("2026-12-11T16:47:00+08:00");
    const truncatedEnd = new Date("2026-12-11T16:30:00+08:00");
    state.subs.push(sub("s1", "半导体资讯", ["semiconductor"]));
    state.events.push(event("e1", "晶圆代工涨价", ["foundry"], "2026-12-11T16:47:00+08:00"));
    const chat = vi.fn(async () => valid("s1", ["e1"]));
    const r = await runNewsBriefs({ now: lateNow, windowEnd: truncatedEnd, chat });
    expect(r.eventCount).toBe(1);
    expect(r.generatedCount).toBe(1);
    expect(r.budgetReason).toBeNull();
    expect(chat).toHaveBeenCalledTimes(1);
    // 幂等键仍按 windowEnd（不能因为放宽查询上界而让重放键漂移）。
    expect(r.taskKey).toBe(briefTaskKey(truncatedEnd));
  });

  it("窗口起点之前的事件仍不计入（放宽上界不得连带放宽下界）", async () => {
    const lateNow = new Date("2026-12-11T16:47:00+08:00");
    const truncatedEnd = new Date("2026-12-11T16:30:00+08:00");
    state.subs.push(sub("s1", "半导体资讯", ["semiconductor"]));
    state.events.push(event("old", "昨天的旧闻", ["foundry"], "2026-12-10T16:00:00+08:00"));
    const chat = vi.fn();
    const r = await runNewsBriefs({ now: lateNow, windowEnd: truncatedEnd, chat });
    expect(r.eventCount).toBe(0);
    expect(r.budgetReason).toBe("no-new-events");
    expect(chat).not.toHaveBeenCalled();
  });
});

describe("R23 / B5 预算", () => {
  it("每日 4 次用尽后不再调用，仍产出客观摘录并标注预算跳过", async () => {
    for (let i = 0; i < 4; i += 1) {
      state.runs.set(`old-${i}`, {
        taskKey: `old-${i}`,
        windowEnd: new Date(`2026-12-11T0${i}:00:00+08:00`),
        llmCalls: 1,
        status: "done",
        updatedAt: new Date(),
      });
    }
    state.subs.push(sub("s1", "半导体资讯", ["semiconductor"]));
    state.events.push(event("e1", "晶圆代工涨价", ["foundry"]));
    const chat = vi.fn();
    const r = await runNewsBriefs({ now, windowEnd, chat });
    expect(chat).not.toHaveBeenCalled();
    expect(r.llmCalls).toBe(0);
    expect(r.generatedCount).toBe(1);
    const d = [...state.digests.values()][0];
    expect(d.degraded).toBe(true);
    expect(d.note).toContain("预算跳过");
    expect(r.budgetReason).toBe("daily-budget-exhausted");
  });

  it("未配置 LLM 时不计费，也不消耗当日预算", async () => {
    state.subs.push(sub("s1", "半导体资讯", ["semiconductor"]));
    state.events.push(event("e1", "晶圆代工涨价", ["foundry"]));
    const chat = vi.fn(async () => null);
    const r = await runNewsBriefs({ now, windowEnd, chat });
    expect(chat).toHaveBeenCalledTimes(1);
    expect(r.llmCalls).toBe(0);
    const d = [...state.digests.values()][0];
    expect(d.degraded).toBe(true);
    expect(d.note).toContain("LLM 未配置");
  });

  it("每窗口最多 2 次调用，失败重试不突破上限", async () => {
    for (let i = 1; i <= 6; i += 1) {
      state.subs.push(sub(`s${i}`, `订阅${i}`, ["semiconductor"]));
      state.events.push(event(`e${i}`, `半导体新闻${i}`, ["foundry"]));
    }
    const chat = vi.fn(async () => {
      throw new Error("LLM down");
    });
    const r = await runNewsBriefs({ now, windowEnd, chat });
    expect(r.llmCalls).toBe(2);
    expect(chat).toHaveBeenCalledTimes(2);
    expect(r.generatedCount).toBe(6);
    expect([...state.digests.values()].every((d) => d.degraded)).toBe(true);
  });
});

describe("批4：LLM 用量账本（token 落库）", () => {
  /** 设默认路径的 LLM 替身：返回一组按调用次序消费的结果。 */
  function defaultChat(results: Array<{ data: unknown; usage: { inputTokens: number | null; outputTokens: number | null }; model?: string | null }>) {
    let i = 0;
    llm.impl = async () => results[Math.min(i++, results.length - 1)];
  }

  it("⑦ 一轮真实 usage ⇒ 两列写累加和", async () => {
    state.subs.push(sub("s1", "半导体资讯", ["semiconductor"]));
    state.events.push(event("e1", "晶圆代工涨价", ["foundry"]));
    defaultChat([{ data: valid("s1", ["e1"]), usage: { inputTokens: 1200, outputTokens: 340 } }]);

    const r = await runNewsBriefs({ now, windowEnd });
    expect(r.llmCalls).toBe(1);
    const row = state.runs.get(briefTaskKey(windowEnd))!;
    expect(row.inputTokens).toBe(1200);
    expect(row.outputTokens).toBe(340);
  });

  it("⑦b 两批各一次调用 ⇒ token 累加（不是取最后一次）", async () => {
    // 6 个订阅、每批最多 5 个 ⇒ 两批。
    for (let i = 1; i <= 6; i += 1) {
      state.subs.push(sub(`s${i}`, `订阅${i}`, ["semiconductor"]));
      state.events.push(event(`e${i}`, `半导体新闻${i}`, ["foundry"]));
      state.events[state.events.length - 1].tags = [{ tag: { slug: "foundry", name: "foundry" } }];
    }
    llm.impl = async () => ({
      data: {
        subscriptions: Array.from({ length: 6 }, (_, i) => ({
          id: `s${i + 1}`,
          summary: "本期变化",
          points: [{ text: "晶圆代工涨价", evidenceIds: [`e${i + 1}`] }],
        })),
      },
      usage: { inputTokens: 100, outputTokens: 10 },
      model: "test-model",
    });

    const r = await runNewsBriefs({ now, windowEnd });
    expect(r.llmCalls).toBe(2);
    const row = state.runs.get(briefTaskKey(windowEnd))!;
    expect(row.inputTokens).toBe(200);
    expect(row.outputTokens).toBe(20);
  });

  it("⑧ 第二批缺 usage ⇒ 整列 null，不写「部分和」", async () => {
    for (let i = 1; i <= 6; i += 1) {
      state.subs.push(sub(`s${i}`, `订阅${i}`, ["semiconductor"]));
      state.events.push(event(`e${i}`, `半导体新闻${i}`, ["foundry"]));
    }
    const reply = {
      subscriptions: Array.from({ length: 6 }, (_, i) => ({
        id: `s${i + 1}`,
        summary: "本期变化",
        points: [{ text: "晶圆代工涨价", evidenceIds: [`e${i + 1}`] }],
      })),
    };
    defaultChat([
      { data: reply, usage: { inputTokens: 100, outputTokens: 10 }, model: "test-model" },
      { data: reply, usage: { inputTokens: null, outputTokens: null }, model: "test-model" },
    ]);

    await runNewsBriefs({ now, windowEnd });
    const row = state.runs.get(briefTaskKey(windowEnd))!;
    // 100 是「第一批的真值」但只是半个真相 ⇒ 必须整列写 null。
    expect(row.inputTokens).toBeNull();
    expect(row.outputTokens).toBeNull();
  });

  it("⑨ 注入 opts.chat 替身 ⇒ token 列 null（替身没有 usage，不编）", async () => {
    state.subs.push(sub("s1", "半导体资讯", ["semiconductor"]));
    state.events.push(event("e1", "晶圆代工涨价", ["foundry"]));
    const chat = vi.fn(async () => valid("s1", ["e1"]));

    await runNewsBriefs({ now, windowEnd, chat });
    const row = state.runs.get(briefTaskKey(windowEnd))!;
    expect(row.inputTokens).toBeNull();
    expect(row.outputTokens).toBeNull();
  });

  it("⑩ no-new-events 早退 ⇒ token 列未写入（库中即 NULL），且 LLM 从未被调用", async () => {
    state.subs.push(sub("s1", "半导体资讯", ["semiconductor"]));
    let called = 0;
    llm.impl = async () => {
      called += 1;
      return { data: null, usage: { inputTokens: null, outputTokens: null }, model: "test-model" };
    };

    const r = await runNewsBriefs({ now, windowEnd });
    expect(r.budgetReason).toBe("no-new-events");
    expect(called).toBe(0);
    // 早退分支不写这两列：真实库里就是 NULL（Prisma 未传字段 ⇒ 建行时的默认 NULL）。
    // 替身行里表现为 undefined，故断言「不是数字」而不是「严格 === null」。
    const row = state.runs.get(briefTaskKey(windowEnd))!;
    expect(typeof row.inputTokens).not.toBe("number");
    expect(typeof row.outputTokens).not.toBe("number");
  });

  it("⑪ 未配置 LLM（model 为 null）⇒ 不算一次真实调用，token 列 null", async () => {
    state.subs.push(sub("s1", "半导体资讯", ["semiconductor"]));
    state.events.push(event("e1", "晶圆代工涨价", ["foundry"]));
    llm.impl = async () => ({ data: null, usage: { inputTokens: null, outputTokens: null }, model: null });

    const r = await runNewsBriefs({ now, windowEnd });
    // 未配置不扣预算（既有口径不变）
    expect(r.llmCalls).toBe(0);
    const row = state.runs.get(briefTaskKey(windowEnd))!;
    expect(row.inputTokens).toBeNull();
    expect(row.outputTokens).toBeNull();
  });
});

describe("P2-1：订阅查询并发与证据链接批量写入", () => {
  it("活跃订阅事件查询有界并发（≤4），digest 顺序仍按订阅原顺序", async () => {
    const specs: [string, string, string, string][] = [
      ["s1", "半导体资讯", "semiconductor", "foundry"],
      ["s2", "黄金资讯", "gold", "gold_price"],
      ["s3", "AI资讯", "ai", "llm"],
      ["s4", "稀有金属", "rare_metals", "rare_earth"],
      ["s5", "红利资讯", "dividend", "high_dividend"],
    ];
    specs.forEach(([sid, name, subTag, eventTag], idx) => {
      state.subs.push(sub(sid, name, [subTag]));
      state.events.push(event(`e${idx + 1}`, `事件${idx + 1}`, [eventTag]));
    });
    const original = state.prisma.newsItem.findMany;
    let active = 0;
    let maxActive = 0;
    state.prisma.newsItem.findMany = async (args: any) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, 10));
      try {
        return await original(args);
      } finally {
        active -= 1;
      }
    };
    const chat = vi.fn(async () => ({
      subscriptions: specs.map(([sid], idx) => ({
        id: sid,
        summary: "本期变化",
        points: [{ text: "结论", evidenceIds: [`e${idx + 1}`] }],
      })),
    }));
    try {
      const r = await runNewsBriefs({ now, windowEnd, chat });
      expect(maxActive).toBeGreaterThan(1);
      expect(maxActive).toBeLessThanOrEqual(4);
      expect(state.calls.newsItemFindMany).toBe(5);
      expect(r.digests.map((d) => d.subscriptionId)).toEqual(["s1", "s2", "s3", "s4", "s5"]);
      expect(r.generatedCount).toBe(5);
      expect(r.eventCount).toBe(5);
      expect(r.skippedCount).toBe(0);
      expect(chat).toHaveBeenCalledTimes(1);
      expect(r.llmCalls).toBe(1);
      expect(state.calls.evidenceLinkCreateMany).toBe(5);
      expect(state.calls.evidenceLinkCreate).toBe(0);
      expect(state.links.size).toBe(5);
    } finally {
      state.prisma.newsItem.findMany = original;
    }
  });

  it("每日预算耗尽：并发查询后仍不调用 LLM，全部按客观摘录生成且顺序不变", async () => {
    for (let i = 0; i < 4; i += 1) {
      state.runs.set(`old-${i}`, {
        taskKey: `old-${i}`,
        windowEnd: new Date(`2026-12-11T0${i}:00:00+08:00`),
        llmCalls: 1,
        status: "done",
        updatedAt: new Date(),
      });
    }
    for (let i = 1; i <= 6; i += 1) {
      state.subs.push(sub(`s${i}`, `订阅${i}`, ["semiconductor"]));
      state.events.push(event(`e${i}`, `半导体新闻${i}`, ["foundry"]));
    }
    const chat = vi.fn();
    const r = await runNewsBriefs({ now, windowEnd, chat });
    expect(chat).not.toHaveBeenCalled();
    expect(r.llmCalls).toBe(0);
    expect(r.generatedCount).toBe(6);
    expect(r.digests.map((d) => d.subscriptionId)).toEqual([
      "s1",
      "s2",
      "s3",
      "s4",
      "s5",
      "s6",
    ]);
    expect(r.budgetReason).toBe("daily-budget-exhausted");
    expect([...state.digests.values()].every((d) => d.degraded)).toBe(true);
    const row = state.runs.get(briefTaskKey(windowEnd))!;
    expect(row.inputTokens).toBeNull();
    expect(row.outputTokens).toBeNull();
  });

  it("digest 唯一冲突仍跳过该订阅，其余订阅照常生成", async () => {
    state.subs.push(sub("s1", "订阅1", ["semiconductor"]));
    state.subs.push(sub("s2", "订阅2", ["semiconductor"]));
    state.events.push(event("e1", "半导体新闻1", ["foundry"]), event("e2", "半导体新闻2", ["foundry"]));
    state.digests.set(`s1:${windowEnd.toISOString()}`, { id: "existing-digest" });
    const chat = vi.fn(async () => ({
      subscriptions: [
        { id: "s1", summary: "变化1", points: [{ text: "结论1", evidenceIds: ["e1"] }] },
        { id: "s2", summary: "变化2", points: [{ text: "结论2", evidenceIds: ["e2"] }] },
      ],
    }));
    const r = await runNewsBriefs({ now, windowEnd, chat });
    expect(r.generatedCount).toBe(1);
    expect(r.skippedCount).toBe(1);
    expect(r.digests.map((d) => d.subscriptionId)).toEqual(["s2"]);
    expect(state.calls.evidenceLinkCreateMany).toBe(1);
  });

  it("重复/已存在 evidenceLink 不导致 digest 失败：批量撞 P2002 回退逐条跳过", async () => {
    state.subs.push(sub("s1", "订阅1", ["semiconductor"]));
    state.events.push(event("e1", "半导体新闻1", ["foundry"]), event("e2", "半导体新闻2", ["foundry"]));
    const originalCreateMany = state.prisma.evidenceLink.createMany;
    state.prisma.evidenceLink.createMany = async ({ data }: any) => {
      const rows = Array.isArray(data) ? data : [data];
      // 模拟并发/已有链接：第一条在批量写之前已存在
      state.links.add(`${rows[0].ownerType}:${rows[0].ownerId}:${rows[0].newsItemId}`);
      throw { code: "P2002" };
    };
    const chat = vi.fn(async () => ({
      subscriptions: [
        {
          id: "s1",
          summary: "变化",
          points: [{ text: "结论", evidenceIds: ["e1", "e2", "e1"] }],
        },
      ],
    }));
    try {
      const r = await runNewsBriefs({ now, windowEnd, chat });
      expect(r.generatedCount).toBe(1);
      expect(state.links.size).toBe(2); // 预置 e1 + 回退创建 e2；重复 e1 被跳过
      expect(state.calls.evidenceLinkCreate).toBe(2); // 去重后仅两行
    } finally {
      state.prisma.evidenceLink.createMany = originalCreateMany;
    }
  });
});

describe("R23 / B5 客观摘录", () => {
  it("不虚构趋势或买卖指令，只列标题、来源、时间", () => {
    const text = objectiveSummary(
      sub("s1", "黄金资讯", ["gold"]),
      [event("e1", "金价创新高", ["gold_price"])],
    );
    expect(text).toContain("金价创新高");
    expect(text).not.toMatch(/建议(买入|卖出)/);
    expect(text).not.toMatch(/趋势正在增强/);
  });

  it("任务键由窗口结束时间唯一确定", () => {
    expect(briefTaskKey(windowEnd)).toBe("news-brief:2026-12-11T00:30:00.000Z");
  });
});
