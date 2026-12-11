// R23 / B3：订阅配置的数据层。
// 首期固定五个领域各一个订阅；活跃订阅 ≤10；频率只支持 daily（复用 08:30／16:30 窗口）。

import { prisma } from "./prisma";
import {
  NEWS_BUDGET,
  coverageText,
  seedNewsTags,
  validateSubscriptionTags,
  type TagCategory,
} from "./news-tags";

export type SubscriptionView = {
  id: string;
  name: string;
  frequency: string;
  enabled: boolean;
  tags: { slug: string; name: string; category: TagCategory }[];
  coverage: string;
  budget: typeof NEWS_BUDGET;
  createdAt: string;
  updatedAt: string;
};

type SubRow = {
  id: string;
  name: string;
  frequency: string;
  enabled: boolean;
  createdAt: Date;
  updatedAt: Date;
  tags: { tag: { slug: string; name: string; category: string } }[];
};

function view(row: SubRow): SubscriptionView {
  const tags = row.tags.map((t) => ({
    slug: t.tag.slug,
    name: t.tag.name,
    category: t.tag.category as TagCategory,
  }));
  return {
    id: row.id,
    name: row.name,
    frequency: row.frequency,
    enabled: row.enabled,
    tags,
    coverage: coverageText(tags.map((t) => t.slug)),
    budget: NEWS_BUDGET,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function tagIdsFor(slugs: string[]): Promise<{ id: string; category: string }[]> {
  let rows = await prisma.tag.findMany({
    where: { slug: { in: slugs }, status: "active" },
    select: { id: true, slug: true, category: true },
  });
  if (rows.length < slugs.length) {
    await seedNewsTags().catch(() => undefined);
    rows = await prisma.tag.findMany({
      where: { slug: { in: slugs }, status: "active" },
      select: { id: true, slug: true, category: true },
    });
  }
  return rows.map((r) => ({ id: r.id, category: r.category }));
}

export async function listSubscriptions(): Promise<SubscriptionView[]> {
  const rows = (await prisma.subscription.findMany({
    include: { tags: { include: { tag: true } } },
    orderBy: { createdAt: "asc" },
  })) as unknown as SubRow[];
  return rows.map(view);
}

export type SubscriptionInput = {
  name?: unknown;
  tags?: unknown;
  enabled?: unknown;
  frequency?: unknown;
};

export type MutationResult =
  | { ok: true; subscription: SubscriptionView }
  | { ok: false; error: string; status: number };

export async function createSubscription(input: SubscriptionInput): Promise<MutationResult> {
  const name = String(input.name ?? "").trim().slice(0, 60);
  if (!name) return { ok: false, error: "订阅名称不能为空", status: 400 };
  const v = validateSubscriptionTags(input.tags);
  if (!v.ok || !v.tags) return { ok: false, error: v.error ?? "标签非法", status: 400 };
  const frequency = String(input.frequency ?? "daily");
  if (frequency !== "daily") return { ok: false, error: "首期只支持每日频率", status: 400 };

  const active = await prisma.subscription.count({ where: { enabled: true } });
  if (active >= NEWS_BUDGET.activeSubscriptionsMax) {
    return { ok: false, error: `活跃订阅最多 ${NEWS_BUDGET.activeSubscriptionsMax} 个`, status: 400 };
  }
  const ids = await tagIdsFor(v.tags.map((t) => t.slug));
  if (ids.length !== v.tags.length) {
    return { ok: false, error: "标签字典未就绪，请稍后重试", status: 503 };
  }
  const bySlug = new Map((await prisma.tag.findMany({
    where: { slug: { in: v.tags.map((t) => t.slug) }, status: "active" },
    select: { id: true, slug: true, category: true },
  })).map((r) => [r.slug, r]));
  const row = (await prisma.subscription.create({
    data: {
      name,
      frequency,
      enabled: input.enabled === undefined ? true : Boolean(input.enabled),
      tags: {
        create: v.tags.map((t) => ({
          tagId: bySlug.get(t.slug)!.id,
          category: bySlug.get(t.slug)!.category,
        })),
      },
    },
    include: { tags: { include: { tag: true } } },
  })) as unknown as SubRow;
  return { ok: true, subscription: view(row) };
}

export async function updateSubscription(
  id: string,
  input: SubscriptionInput,
): Promise<MutationResult> {
  const existing = (await prisma.subscription.findUnique({
    where: { id },
    include: { tags: { include: { tag: true } } },
  })) as unknown as SubRow | null;
  if (!existing) return { ok: false, error: "订阅不存在", status: 404 };

  const data: Record<string, unknown> = {};
  if (input.name !== undefined) {
    const name = String(input.name).trim().slice(0, 60);
    if (!name) return { ok: false, error: "订阅名称不能为空", status: 400 };
    data.name = name;
  }
  if (input.frequency !== undefined && String(input.frequency) !== "daily") {
    return { ok: false, error: "首期只支持每日频率", status: 400 };
  }
  if (input.enabled !== undefined) {
    const enabled = Boolean(input.enabled);
    if (enabled && !existing.enabled) {
      const active = await prisma.subscription.count({ where: { enabled: true } });
      if (active >= NEWS_BUDGET.activeSubscriptionsMax) {
        return { ok: false, error: `活跃订阅最多 ${NEWS_BUDGET.activeSubscriptionsMax} 个`, status: 400 };
      }
    }
    data.enabled = enabled;
  }
  if (input.tags !== undefined) {
    const v = validateSubscriptionTags(input.tags);
    if (!v.ok || !v.tags) return { ok: false, error: v.error ?? "标签非法", status: 400 };
    const rows = await prisma.tag.findMany({
      where: { slug: { in: v.tags.map((t) => t.slug) }, status: "active" },
      select: { id: true, slug: true, category: true },
    });
    if (rows.length !== v.tags.length) {
      return { ok: false, error: "标签字典未就绪，请稍后重试", status: 503 };
    }
    const bySlug = new Map(rows.map((r) => [r.slug, r]));
    data.tags = {
      deleteMany: {},
      create: v.tags.map((t) => ({
        tagId: bySlug.get(t.slug)!.id,
        category: bySlug.get(t.slug)!.category,
      })),
    };
  }
  const row = (await prisma.subscription.update({
    where: { id },
    data,
    include: { tags: { include: { tag: true } } },
  })) as unknown as SubRow;
  return { ok: true, subscription: view(row) };
}

export async function deleteSubscription(id: string): Promise<{ ok: boolean; error?: string; status?: number }> {
  const existing = await prisma.subscription.findUnique({ where: { id }, select: { id: true } });
  if (!existing) return { ok: false, error: "订阅不存在", status: 404 };
  await prisma.subscription.delete({ where: { id } });
  return { ok: true };
}

/** 首期五个领域各一个订阅；已存在同标签订阅时跳过，避免重复点种子产生双份。 */
export async function seedFiveDomainSubscriptions(): Promise<{ created: number; existing: number }> {
  const domains = [
    ["半导体", ["semiconductor"]],
    ["黄金", ["gold"]],
    ["AI", ["ai"]],
    ["稀有金属", ["rare_metals"]],
    ["红利", ["dividend"]],
  ] as const;
  await seedNewsTags().catch(() => undefined);
  let created = 0;
  let existing = 0;
  for (const [name, slugs] of domains) {
    const rows = await prisma.tag.findMany({
      where: { slug: { in: [...slugs] }, status: "active" },
      select: { id: true, slug: true },
    });
    const tag = rows[0];
    if (!tag) continue;
    const found = await prisma.subscription.findFirst({
      where: { tags: { some: { tagId: tag.id } } },
      select: { id: true },
    });
    if (found) {
      existing += 1;
      continue;
    }
    await prisma.subscription.create({
      data: {
        name: `${name}资讯`,
        frequency: "daily",
        enabled: true,
        tags: { create: [{ tagId: tag.id, category: "domain" }] },
      },
    });
    created += 1;
  }
  return { created, existing };
}
