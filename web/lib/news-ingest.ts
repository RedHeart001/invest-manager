// R23 / B4：资讯落库与有界事件投影。
//
// data-service 只负责“截断前的有界投影 + 回调”；Web 是唯一业务库写方：
// - 规范 URL、内容哈希、同批／跨批去重；
// - 来源观察保留审计，同一 URL 跨日只留一份 NewsItem；
// - 五领域分类与每领域 ≤20、单批 ≤60 的边界在这里执行；
// - 不在这里调用 LLM；共享摘要由 news-brief.ts 统一生成。

import { createHash } from "node:crypto";

import { classifyNews, isControlledTag, type TagCategory } from "./news-tags";
import { prisma } from "./prisma";
import { broadcast } from "./sse";

export const MAX_RECEIVED_ITEMS = 500;
export const MAX_EVENTS_PER_INGEST = 60;
export const MAX_EVENTS_PER_DOMAIN = 20;
export const MAX_TITLE = 200;
export const MAX_SUMMARY = 500;

export type RawNewsItem = {
  title?: string;
  summary?: string;
  url?: string;
  time?: string;
  publishedAt?: string;
  source?: string;
  via?: string[];
  tags?: string[];
};

export type NewsIngestPayload = {
  items?: RawNewsItem[];
  trigger?: string;
  windowEnd?: string;
};

export type NormalizedEvent = {
  title: string;
  summary: string;
  source: string;
  sources: string[];
  canonicalUrl: string | null;
  urlHash: string;
  contentHash: string;
  publishedAt: Date | null;
  publishedRaw: string;
  primaryDomain: string;
  tagSlugs: string[];
  candidates: { slug: string; keyword: string; reason: string }[];
};

export type NewsIngestResult = {
  received: number;
  inserted: number;
  skipped: number;
  observations: number;
  invalid: number;
  truncated: number;
  byDomain: Record<string, number>;
  itemIds: string[];
};

const TRACKING_PARAMS = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "utm_id",
  "fbclid",
  "gclid",
  "yclid",
  "mc_cid",
  "mc_eid",
  "spm",
  "scene",
  "share_token",
  "ref",
  "ref_src",
]);

/** URL 规范化：只认 http/https；去掉追踪参数与 fragment，参数排序保证同文同哈希。 */
export function canonicalizeUrl(raw: string | undefined | null): string | null {
  const s = String(raw ?? "").trim();
  if (!s) return null;
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  u.hash = "";
  for (const key of [...u.searchParams.keys()]) {
    if (TRACKING_PARAMS.has(key.toLowerCase()) || key.toLowerCase().startsWith("utm_")) {
      u.searchParams.delete(key);
    }
  }
  u.searchParams.sort();
  u.hostname = u.hostname.toLowerCase();
  if ((u.protocol === "http:" && u.port === "80") || (u.protocol === "https:" && u.port === "443")) {
    u.port = "";
  }
  if (u.pathname.length > 1 && u.pathname.endsWith("/")) u.pathname = u.pathname.slice(0, -1);
  return u.toString();
}

export function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

export function hashNews(input: {
  canonicalUrl: string | null;
  source: string;
  title: string;
  summary: string;
  publishedRaw: string;
}): { urlHash: string; contentHash: string } {
  const contentHash = sha256(`${input.title}\n${input.summary}`);
  const urlHash = input.canonicalUrl
    ? sha256(`url\n${input.canonicalUrl}`)
    : sha256(
        `title\n${input.source}\n${input.title}\n${input.publishedRaw}\n${input.summary}`,
      );
  return { urlHash, contentHash };
}

export function observationKeyHash(input: {
  source: string;
  urlHash: string;
  publishedRaw: string;
}): string {
  return sha256(`obs\n${input.source}\n${input.urlHash}\n${input.publishedRaw}`);
}

export function parsePublishedAt(raw: string | undefined): Date | null {
  const s = String(raw ?? "").trim();
  if (!s) return null;
  // data-service 的 time 有 ISO、也有 "2026-12-11 14:30"；只接受可解析的绝对时间。
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(s) ? s.replace(" ", "T") + "+08:00" : s;
  const d = new Date(normalized);
  return Number.isNaN(d.getTime()) ? null : d;
}

function cleanText(raw: unknown, max: number): string {
  return String(raw ?? "")
    .replace(/[\u200b-\u200d\ufeff]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

export function normalizeEvent(raw: RawNewsItem, fallbackSource: string): NormalizedEvent | null {
  const title = cleanText(raw.title, MAX_TITLE);
  const summary = cleanText(raw.summary, MAX_SUMMARY);
  if (!title && !summary) return null;
  const canonicalUrl = canonicalizeUrl(raw.url);
  const declared = [...(raw.via ?? []), raw.source ?? ""]
    .map((x) => String(x ?? "").trim())
    .filter(Boolean);
  const sources = [...new Set(declared.length ? declared : [fallbackSource])];
  const source = sources[0] ?? "unknown";
  const publishedRaw = String(raw.publishedAt ?? raw.time ?? "").trim();
  const hashes = hashNews({ canonicalUrl, source, title, summary, publishedRaw });
  const classified = classifyNews({ title, summary });
  const tagSlugs = classified.tags.filter((t) => isControlledTag(t.slug)).map((t) => t.slug);
  const domains = classified.tags
    .filter((t) => t.category === "domain")
    .map((t) => t.slug);
  return {
    title: title || summary,
    summary,
    source,
    sources,
    canonicalUrl,
    ...hashes,
    publishedAt: parsePublishedAt(publishedRaw),
    publishedRaw,
    primaryDomain: domains[0] ?? "other",
    tagSlugs: [...new Set([...tagSlugs, ...(raw.tags ?? []).filter(isControlledTag)])],
    candidates: classified.candidates,
  };
}

/**
 * 有界投影：按主领域各 ≤20、总数 ≤60 截断。纯函数，便于把“为什么被截掉”写进运行账本。
 */
export function selectBoundedEvents(events: NormalizedEvent[]): {
  selected: NormalizedEvent[];
  truncated: number;
  byDomain: Record<string, number>;
} {
  const per = new Map<string, number>();
  const selected: NormalizedEvent[] = [];
  let truncated = 0;
  for (const e of events) {
    const n = per.get(e.primaryDomain) ?? 0;
    if (n >= MAX_EVENTS_PER_DOMAIN || selected.length >= MAX_EVENTS_PER_INGEST) {
      truncated += 1;
      continue;
    }
    per.set(e.primaryDomain, n + 1);
    selected.push(e);
  }
  return { selected, truncated, byDomain: Object.fromEntries(per) };
}

type TagRow = { id: string; slug: string; category: string };
type ExistingItem = { id: string } | null;

async function ensureTagRows(): Promise<TagRow[]> {
  let rows = await prisma.tag.findMany({ where: { status: "active" }, select: { id: true, slug: true, category: true } });
  if (rows.length === 0) {
    const { seedNewsTags } = await import("./news-tags");
    await seedNewsTags().catch(() => undefined);
    rows = await prisma.tag.findMany({ where: { status: "active" }, select: { id: true, slug: true, category: true } });
  }
  return rows;
}

/** 单条 observation 的幂等写入；P2002 表示同一来源观察已存在，只更新 lastSeenAt。 */
async function observe(itemId: string, e: NormalizedEvent, source: string): Promise<boolean> {
  try {
    await prisma.newsObservation.create({
      data: {
        newsItemId: itemId,
        source,
        observationKey: observationKeyHash({ source, urlHash: e.urlHash, publishedRaw: e.publishedRaw }),
        originalUrl: e.canonicalUrl,
        originalTitle: e.title,
        originalSummary: e.summary,
        publishedAt: e.publishedAt,
      },
    });
    return true;
  } catch (err) {
    if (isUniqueError(err)) return false;
    throw err;
  }
}

export function isUniqueError(err: unknown): boolean {
  return Boolean(err && typeof err === "object" && (err as { code?: string }).code === "P2002");
}

async function tagLink(newsItemId: string, tagId: string, category: TagCategory, confidence: number): Promise<void> {
  try {
    await prisma.newsItemTag.create({
      data: {
        newsItemId,
        tagId,
        confidence,
        method: "rule",
        note: category === "domain" ? "按受控关键词命中" : "按主题事件关键词命中",
      },
    });
  } catch (err) {
    if (!isUniqueError(err)) throw err;
  }
}

export async function ingestNewsItems(payload: NewsIngestPayload): Promise<NewsIngestResult> {
  const rawItems = Array.isArray(payload?.items) ? payload.items.slice(0, MAX_RECEIVED_ITEMS) : [];
  const tagRows = await ensureTagRows();
  const tagBySlug = new Map(tagRows.map((t) => [t.slug, t]));
  const normalized: NormalizedEvent[] = [];
  let invalid = 0;
  let blank = 0;
  const byHash = new Map<string, NormalizedEvent>();
  for (const raw of rawItems) {
    const e = normalizeEvent(raw, "data-service");
    if (!e) {
      blank += 1;
      continue;
    }
    const prior = byHash.get(e.urlHash);
    if (prior) {
      // 同批同 URL：只保留一份原文，把跨源观察合并到同一条事件上。
      prior.sources = [...new Set([...prior.sources, ...e.sources])];
      prior.tagSlugs = [...new Set([...prior.tagSlugs, ...e.tagSlugs])];
      continue;
    }
    byHash.set(e.urlHash, e);
    normalized.push(e);
  }
  const { selected, truncated, byDomain } = selectBoundedEvents(normalized);
  const result: NewsIngestResult = {
    received: rawItems.length,
    inserted: 0,
    skipped: 0,
    observations: 0,
    invalid: invalid + blank + Math.max(0, rawItems.length - MAX_RECEIVED_ITEMS),
    truncated,
    byDomain,
    itemIds: [],
  };

  for (const e of selected) {
    for (const source of e.sources) {
      try {
        await prisma.newsSource.upsert({
          where: { name: source },
          create: { name: source, type: "news", baseUrl: e.canonicalUrl ? new URL(e.canonicalUrl).origin : null },
          update: {},
        });
      } catch {
        // 来源台账失败不阻塞资讯落库；降级由运行账本记录。
      }
    }

    let existing: ExistingItem = await prisma.newsItem.findUnique({ where: { urlHash: e.urlHash } });
    let created = false;
    if (!existing) {
      try {
        const row = await prisma.newsItem.create({
          data: {
            canonicalUrl: e.canonicalUrl,
            urlHash: e.urlHash,
            contentHash: e.contentHash,
            title: e.title,
            summary: e.summary,
            source: e.source,
            publishedAt: e.publishedAt,
            lastSeenAt: new Date(),
          },
          select: { id: true },
        });
        existing = row;
        created = true;
      } catch (err) {
        if (!isUniqueError(err)) throw err;
        // 并发 ingest：先读后写竞态，撞唯一键就回读，不产生重复原文。
        existing = await prisma.newsItem.findUnique({ where: { urlHash: e.urlHash } });
      }
    }
    if (!existing) {
      result.invalid += 1;
      continue;
    }
    if (created) result.inserted += 1;
    else {
      result.skipped += 1;
      await prisma.newsItem.update({
        where: { id: existing.id },
        data: { lastSeenAt: new Date() },
      });
    }

    for (const source of e.sources) {
      if (await observe(existing.id, e, source)) result.observations += 1;
    }

    for (const slug of e.tagSlugs) {
      const row = tagBySlug.get(slug);
      if (!row) continue;
      const category = row.category as TagCategory;
      const confidence = category === "domain" ? 0.78 : 0.7;
      await tagLink(existing.id, row.id, category, confidence);
    }
    result.itemIds.push(existing.id);
  }

  if (result.inserted > 0) {
    broadcast("news-event", {
      inserted: result.inserted,
      skipped: result.skipped,
      byDomain: result.byDomain,
      windowEnd: payload.windowEnd ?? null,
      itemIds: result.itemIds.slice(0, 20),
    });
  }
  return result;
}
