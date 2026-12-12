// R23 / B2：受控标签字典与规则分类。
//
// 设计边界（docs/AI-ENHANCEMENTS.md §5.1）：
// - 首版只认这里登记的 slug；供应商原始标签只能作别名输入，不开放自由创建；
// - 明确规则优先，模糊语义只进 `candidates`，不直接落库；
// - 同类别 OR、跨类别 AND；子标签命中可汇总到父级，但父级命中不得冒充子级；
// - 五个领域一次性接入：半导体、黄金、AI、稀有金属、红利。

import seed from "./news-tags.seed.json";

export type TagCategory = "domain" | "product_type" | "event";

export type ControlledTag = {
  slug: string;
  category: TagCategory;
  name: string;
  parent?: string;
  aliases: string[];
  keywords: string[];
};

export type AmbiguousCandidate = { slug: string; keyword: string; reason: string };

export type TagMatch = {
  slug: string;
  category: TagCategory;
  name: string;
  confidence: number;
  method: "rule";
  matched: string[];
};

export type NewsClassification = {
  tags: TagMatch[];
  candidates: { slug: string; keyword: string; reason: string; confidence: number; method: "rule-candidate" }[];
};

const TAGS: ControlledTag[] = seed.tags.map((t) => ({
  slug: t.slug,
  category: t.category as TagCategory,
  name: t.name,
  parent: "parent" in t ? (t.parent as string) : undefined,
  aliases: Array.isArray(t.aliases) ? [...t.aliases] : [],
  keywords: Array.isArray(t.keywords) ? [...t.keywords] : [],
}));
const BY_SLUG = new Map(TAGS.map((t) => [t.slug, t]));
const AMBIGUOUS: AmbiguousCandidate[] = seed.candidates;

export const DOMAIN_SLUGS = [
  "semiconductor",
  "gold",
  "ai",
  "rare_metals",
  "dividend",
] as const;

export const PRODUCT_TYPE_SLUGS = ["a_stock", "etf", "equity_fund", "mixed_fund"] as const;

export const EVENT_SLUGS = [
  "monetary_policy",
  "interest_rate",
  "regulation",
  "supply_demand",
  "earnings",
  "geopolitics",
] as const;

export const TAG_CATEGORIES: readonly TagCategory[] = ["domain", "product_type", "event"];

export function controlledTags(): ControlledTag[] {
  return TAGS.map((t) => ({ ...t, aliases: [...t.aliases], keywords: [...t.keywords] }));
}

export function tagBySlug(slug: string): ControlledTag | undefined {
  return BY_SLUG.get(slug);
}

export function isControlledTag(slug: string): boolean {
  return BY_SLUG.has(slug);
}

export function tagsOfCategory(category: TagCategory): ControlledTag[] {
  return TAGS.filter((t) => t.category === category);
}

/** 父级在前、子级在后；未知父级直接忽略关系（种子错误由测试锁住）。 */
export function domainTagTree(): {
  slug: string;
  name: string;
  children: { slug: string; name: string; aliases: string[] }[];
}[] {
  return DOMAIN_SLUGS.map((slug) => {
    const t = BY_SLUG.get(slug)!;
    return {
      slug,
      name: t.name,
      children: TAGS.filter((x) => x.parent === slug).map((x) => ({
        slug: x.slug,
        name: x.name,
        aliases: [...x.aliases],
      })),
    };
  });
}

export function childrenOf(slug: string): string[] {
  return TAGS.filter((t) => t.parent === slug).map((t) => t.slug);
}

export function descendantSlugs(slug: string): string[] {
  const out: string[] = [];
  const walk = (s: string) => {
    for (const t of TAGS) {
      if (t.parent === s && !out.includes(t.slug)) {
        out.push(t.slug);
        walk(t.slug);
      }
    }
  };
  walk(slug);
  return out;
}

export function ancestorSlugs(slug: string): string[] {
  const out: string[] = [];
  let cur = BY_SLUG.get(slug);
  const seen = new Set<string>();
  while (cur?.parent && !seen.has(cur.parent)) {
    out.push(cur.parent);
    seen.add(cur.parent);
    cur = BY_SLUG.get(cur.parent);
  }
  return out;
}

/**
 * 选中的标签能否匹配条目标签：
 * - 相同：是；
 * - 条目是选中标签的后代：是（父级统计可汇总子级）；
 * - 条目是选中标签的祖先：否（不得用父级冒充子级）。
 */
export function tagMatches(selectedSlug: string, itemSlug: string): boolean {
  if (selectedSlug === itemSlug) return true;
  return ancestorSlugs(itemSlug).includes(selectedSlug);
}

export function normalizeNewsText(raw: string): string {
  return String(raw ?? "")
    .replace(/[\u200b-\u200d\ufeff]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/**
 * 规则分类：只把明确命中的标签放进 `tags`；模糊词只进 `candidates`。
 * 产品类型标签不带关键词，永远不会从标题里被“猜”出来。
 */
export function classifyNews(input: { title: string; summary?: string }): NewsClassification {
  const text = normalizeNewsText(`${input.title ?? ""} ${input.summary ?? ""}`);
  const tags: TagMatch[] = [];
  for (const tag of TAGS) {
    if (tag.category === "product_type" || tag.keywords.length === 0) continue;
    const matched = [...new Set(tag.keywords.filter((k) => text.includes(normalizeNewsText(k))))];
    if (matched.length === 0) continue;
    tags.push({
      slug: tag.slug,
      category: tag.category,
      name: tag.name,
      // 命中词越多越可靠；上限 0.95，避免规则被当成确定事实。
      confidence: Math.min(0.95, 0.62 + 0.08 * matched.length),
      method: "rule",
      matched,
    });
  }
  tags.sort((a, b) => b.matched.length - a.matched.length || a.slug.localeCompare(b.slug));

  const stable = new Set(tags.map((t) => t.slug));
  const candidates = AMBIGUOUS.filter(
    (c) => text.includes(normalizeNewsText(c.keyword)) && !stable.has(c.slug),
  ).map((c) => ({ ...c, confidence: 0.4, method: "rule-candidate" as const }));

  return { tags: tags.slice(0, 10), candidates: candidates.slice(0, 5) };
}

/**
 * 订阅匹配（B4/B5）：
 * - 同一类别 OR：选中的任一标签命中即可；
 * - 跨类别 AND：领域与主题事件都选中时，两类都必须命中；
 * - `product_type` 是覆盖范围声明，不参与资讯标题匹配。
 */
export function matchesSubscription(selectedSlugs: string[], itemTagSlugs: string[]): boolean {
  const selected = [...new Set(selectedSlugs)].filter(isControlledTag);
  const item = [...new Set(itemTagSlugs)].filter(isControlledTag);
  if (selected.length === 0 || item.length === 0) return false;
  const groups = new Map<TagCategory, string[]>();
  for (const slug of selected) {
    const cat = BY_SLUG.get(slug)!.category;
    if (cat === "product_type") continue;
    const list = groups.get(cat) ?? [];
    list.push(slug);
    groups.set(cat, list);
  }
  if (groups.size === 0) {
    // 只选了产品类型的订阅不按标题猜领域，交给产品关联；这里不冒充命中。
    return false;
  }
  for (const [cat, slugs] of groups) {
    const hit = item.some((itemSlug) => {
      const itemCat = BY_SLUG.get(itemSlug)?.category;
      if (itemCat !== cat) return false;
      return slugs.some((s) => tagMatches(s, itemSlug));
    });
    if (!hit) return false;
  }
  return true;
}

export type SubscriptionTagValidation = {
  ok: boolean;
  error?: string;
  tags?: { slug: string; category: TagCategory; name: string }[];
};

/**
 * 订阅标签白名单校验。未知 slug（含用户自由创建）一律拒绝；
 * 只承诺首期四类产品，债券／加密／港股／美股明确拒绝；
 * 必须至少含一个非 `product_type` 标签——产品类型只是覆盖声明，单靠它永不命中。
 */
export function validateSubscriptionTags(raw: unknown): SubscriptionTagValidation {
  if (!Array.isArray(raw)) return { ok: false, error: "tags must be an array" };
  if (raw.length === 0) return { ok: false, error: "至少选择一个领域标签" };
  if (raw.length > 20) return { ok: false, error: "标签过多" };
  const slugs = [...new Set(raw.map((x) => String(x ?? "").trim()).filter(Boolean))];
  if (slugs.length === 0) return { ok: false, error: "至少选择一个领域标签" };
  const unsupported = seed.unsupported as Record<string, string>;
  for (const slug of slugs) {
    if (unsupported[slug]) return { ok: false, error: unsupported[slug] };
    if (!BY_SLUG.has(slug)) return { ok: false, error: `不允许的标签：${slug.slice(0, 40)}` };
  }
  if (!slugs.some((slug) => BY_SLUG.get(slug)!.category !== "product_type")) {
    return { ok: false, error: "产品类型只是覆盖声明，请至少再选一个领域或主题事件" };
  }
  const tags = slugs.map((slug) => {
    const t = BY_SLUG.get(slug)!;
    return { slug, category: t.category, name: t.name };
  });
  return { ok: true, tags };
}

/** 覆盖范围声明：只承诺首期支持的产品类型；未选则默认 A 股 + 已入库基金。 */
export function coverageText(slugs: string[]): string {
  const names = slugs
    .map((s) => BY_SLUG.get(s))
    .filter((t): t is ControlledTag => Boolean(t) && t!.category === "product_type")
    .map((t) => t.name);
  const products = names.length ? names.join("、") : "A股股票、场内ETF、股票型/混合型基金";
  return `覆盖：${products}；领域资讯覆盖半导体、黄金、AI、稀有金属、红利。债券、加密、港股、美股暂不承诺完整覆盖。`;
}

/** 预算与频率展示（首期固定工作日 08:30／16:30，共用现有热点调度窗口）。 */
export type NewsBudget = {
  activeSubscriptionsMax: number;
  eventsPerDomain: number;
  eventsPerBatch: number;
  subscriptionsPerBatch: number;
  llmCallsPerWindow: number;
  llmCallsPerDay: number;
  retentionDays: number;
  windows: readonly string[];
};

export const NEWS_BUDGET: NewsBudget = {
  activeSubscriptionsMax: 10,
  eventsPerDomain: 20,
  eventsPerBatch: 60,
  subscriptionsPerBatch: 5,
  llmCallsPerWindow: 2,
  llmCallsPerDay: 4,
  retentionDays: 90,
  windows: ["08:30", "16:30"],
};

type SeedDb = {
  tag: {
    upsert: (args: unknown) => Promise<{ id: string; slug: string }>;
    update: (args: unknown) => Promise<unknown>;
  };
  tagAlias: { upsert: (args: unknown) => Promise<unknown> };
};

/**
 * 幂等种子：标签、父子关系、别名。只在显式调用或首次读取标签字典时执行。
 * 别名的唯一键是 `(tagId, alias)`；父级在第二轮按 slug 回填，避免依赖插入顺序。
 */
export async function seedNewsTags(db?: SeedDb): Promise<{ tags: number; aliases: number }> {
  const client = db ?? ((await import("./prisma")).prisma as unknown as SeedDb);
  const idBySlug = new Map<string, string>();
  for (const tag of TAGS) {
    const row = await client.tag.upsert({
      where: { slug: tag.slug },
      create: {
        slug: tag.slug,
        category: tag.category,
        name: tag.name,
        status: "active",
      },
      update: { category: tag.category, name: tag.name, status: "active" },
      select: { id: true, slug: true },
    });
    idBySlug.set(tag.slug, row.id);
  }
  for (const tag of TAGS) {
    const parentId = tag.parent ? idBySlug.get(tag.parent) : null;
    await client.tag.update({
      where: { slug: tag.slug },
      data: { parentId: parentId ?? null },
    });
  }
  let aliases = 0;
  for (const tag of TAGS) {
    const tagId = idBySlug.get(tag.slug)!;
    for (const alias of tag.aliases) {
      await client.tagAlias.upsert({
        where: { tagId_alias: { tagId, alias } },
        create: { tagId, alias, source: "seed" },
        update: { status: "active" },
      });
      aliases += 1;
    }
  }
  return { tags: TAGS.length, aliases };
}

/** 测试用：确认种子里的父子关系没有断链，五个领域都在。 */
export function seedIntegrity(): { ok: boolean; problem?: string } {
  for (const tag of TAGS) {
    if (tag.parent && !BY_SLUG.has(tag.parent)) return { ok: false, problem: `${tag.slug} -> ${tag.parent}` };
  }
  for (const slug of DOMAIN_SLUGS) {
    if (BY_SLUG.get(slug)?.category !== "domain") return { ok: false, problem: `missing domain ${slug}` };
  }
  return { ok: true };
}
