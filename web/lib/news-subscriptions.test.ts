import { beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => {
  const subs: any[] = [];
  const tags = [
    { id: "t-sem", slug: "semiconductor", category: "domain" },
    { id: "t-gold", slug: "gold", category: "domain" },
    { id: "t-ai", slug: "ai", category: "domain" },
    { id: "t-rare", slug: "rare_metals", category: "domain" },
    { id: "t-div", slug: "dividend", category: "domain" },
    { id: "t-etf", slug: "etf", category: "product_type" },
  ];
  let seq = 0;
  return {
    subs,
    tags,
    reset() {
      subs.length = 0;
      seq = 0;
    },
    prisma: {
      tag: {
        count: async () => tags.length,
        findMany: async ({ where }: any) =>
          tags.filter((t) => !where?.slug?.in || where.slug.in.includes(t.slug)),
      },
      subscription: {
        count: async ({ where }: any) => subs.filter((s) => where?.enabled === undefined || s.enabled === where.enabled).length,
        findMany: async () => subs,
        findFirst: async ({ where }: any) =>
          subs.find((s) => !where?.tags?.some || s.tags.some((t: any) => t.tagId === where.tags.some.tagId || t.tag?.id === where.tags.some.tagId)) ?? null,
        findUnique: async ({ where }: any) => subs.find((s) => s.id === where.id) ?? null,
        create: async ({ data }: any) => {
          const row = {
            id: `s${++seq}`,
            name: data.name,
            frequency: data.frequency,
            enabled: data.enabled ?? true,
            createdAt: new Date(),
            updatedAt: new Date(),
            tags: (data.tags?.create ?? []).map((t: any) => ({
              tag: tags.find((x) => x.id === t.tagId),
            })),
          };
          subs.push(row);
          return row;
        },
        update: async ({ where, data }: any) => {
          const row = subs.find((s) => s.id === where.id);
          if (!row) throw new Error("missing");
          if (data.name !== undefined) row.name = data.name;
          if (data.enabled !== undefined) row.enabled = data.enabled;
          if (data.tags) {
            row.tags = data.tags.create.map((t: any) => ({ tag: tags.find((x) => x.id === t.tagId) }));
          }
          return row;
        },
        delete: async ({ where }: any) => {
          const i = subs.findIndex((s) => s.id === where.id);
          if (i >= 0) subs.splice(i, 1);
          return {};
        },
      },
      tagAlias: { upsert: async () => ({}) },
    },
  };
});

vi.mock("./prisma", () => ({ prisma: store.prisma }));

import {
  createSubscription,
  deleteSubscription,
  listSubscriptions,
  seedFiveDomainSubscriptions,
  updateSubscription,
} from "./news-subscriptions";

beforeEach(() => store.reset());

describe("R23 / B3 订阅配置", () => {
  it("拒绝自由标签、不承诺资产与空名称", async () => {
    expect((await createSubscription({ name: "x", tags: ["my-tag"] })).ok).toBe(false);
    expect((await createSubscription({ name: "x", tags: ["bond_fund"] })).ok).toBe(false);
    expect((await createSubscription({ name: "", tags: ["semiconductor"] })).ok).toBe(false);
    expect(store.subs).toHaveLength(0);
  });

  it("活跃订阅最多 10 个", async () => {
    for (let i = 0; i < 10; i += 1) {
      store.subs.push({ id: `s${i}`, name: `s${i}`, frequency: "daily", enabled: true, tags: [], createdAt: new Date(), updatedAt: new Date() });
    }
    const r = await createSubscription({ name: "第十一个", tags: ["semiconductor"] });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("最多 10");
    expect(store.subs).toHaveLength(10);
  });

  it("创建后返回覆盖范围与预算，标签按受控 ID 关联", async () => {
    const r = await createSubscription({ name: "半导体资讯", tags: ["semiconductor", "etf"] });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.subscription.tags.map((t) => t.slug)).toEqual(["semiconductor", "etf"]);
      expect(r.subscription.coverage).toContain("场内ETF");
      expect(r.subscription.budget.llmCallsPerDay).toBe(4);
    }
    expect(store.subs[0].tags.map((t: any) => t.tag.slug)).toEqual(["semiconductor", "etf"]);
  });

  it("编辑标签与停用；重新启用受 10 个上限约束", async () => {
    await createSubscription({ name: "半导体资讯", tags: ["semiconductor"] });
    const id = store.subs[0].id;
    const off = await updateSubscription(id, { enabled: false });
    expect(off.ok).toBe(true);
    if (off.ok) expect(off.subscription.enabled).toBe(false);

    const edited = await updateSubscription(id, { name: "黄金资讯", tags: ["gold"] });
    expect(edited.ok).toBe(true);
    if (edited.ok) expect(edited.subscription.name).toBe("黄金资讯");

    for (let i = 0; i < 10; i += 1) {
      store.subs.push({ id: `x${i}`, name: `x${i}`, frequency: "daily", enabled: true, tags: [], createdAt: new Date(), updatedAt: new Date() });
    }
    const on = await updateSubscription(id, { enabled: true });
    expect(on.ok).toBe(false);
  });

  it("删除不存在的订阅返回 404", async () => {
    expect(await deleteSubscription("nope")).toMatchObject({ ok: false, status: 404 });
  });

  it("首期种子创建五个领域，重复执行只跳过不重复", async () => {
    const first = await seedFiveDomainSubscriptions();
    expect(first).toMatchObject({ created: 5, existing: 0 });
    const second = await seedFiveDomainSubscriptions();
    expect(second).toMatchObject({ created: 0, existing: 5 });
    expect(store.subs).toHaveLength(5);
  });

  it("列表返回结构化视图", async () => {
    await createSubscription({ name: "AI资讯", tags: ["ai"] });
    const list = await listSubscriptions();
    expect(list).toHaveLength(1);
    expect(list[0].tags[0].category).toBe("domain");
  });
});
