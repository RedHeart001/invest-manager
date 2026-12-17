// R23 / B4：资讯落库与有界事件投影。
//
// data-service 只负责“截断前的有界投影 + 回调”；Web 是唯一业务库写方：
// - 规范 URL、内容哈希、同批／跨批去重；
// - 来源观察保留审计，同一 URL 跨日只留一份 NewsItem；
// - 五领域分类与每领域 ≤20、单批 ≤60 的边界在这里执行；
// - 不在这里调用 LLM；共享摘要由 news-brief.ts 统一生成。

import { createHash } from "node:crypto";

import { classifyNews, isControlledTag, type TagCategory } from "./news-tags";
import {
  collectionTaskKey,
  floorHalfHour,
  normalizeSourceFailures,
  type CollectionCounts,
  type SourceFailureView,
} from "./news-collection";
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

/** 单条来源失败：`source` 是来源名，`reason` 是 DS 侧原始异常文本（已截断）。 */
export type SourceFailure = { source: string; reason: string };

export type NewsIngestPayload = {
  items?: RawNewsItem[];
  trigger?: string;
  windowEnd?: string;
  /** 批2／C3：分来源失败，由 DS 在同一个回调里送出；缺省＝空。 */
  sourceFailures?: SourceFailure[];
  /** 批2：本轮采集起点（ISO）。缺省时账本记 `startedAtSource: "unknown"`，不编造。 */
  startedAt?: string;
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
  /** 批2：本轮采集账的写入结果。账本失败**不**让 ingest 失败，所以结果单独报。 */
  collectionRun: { ok: boolean; taskKey: string; reason?: string };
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
type ObservationRow = {
  newsItemId: string;
  source: string;
  observationKey: string;
  originalUrl: string | null;
  originalTitle: string;
  originalSummary: string;
  publishedAt: Date | null;
};
type TagLinkRow = {
  newsItemId: string;
  tagId: string;
  confidence: number;
  method: string;
  note: string;
};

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
async function observeRow(row: ObservationRow): Promise<boolean> {
  try {
    await prisma.newsObservation.create({ data: row });
    return true;
  } catch (err) {
    if (isUniqueError(err)) return false;
    throw err;
  }
}

export function isUniqueError(err: unknown): boolean {
  return Boolean(err && typeof err === "object" && (err as { code?: string }).code === "P2002");
}

async function tagLinkRow(row: TagLinkRow): Promise<void> {
  try {
    await prisma.newsItemTag.create({ data: row });
  } catch (err) {
    if (!isUniqueError(err)) throw err;
  }
}

const BATCH_WRITE_CHUNK = 100;

function chunkRows<T>(rows: T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += BATCH_WRITE_CHUNK) {
    out.push(rows.slice(i, i + BATCH_WRITE_CHUNK));
  }
  return out;
}

/**
 * P1-2（2026-12-17）：批量写 observation。
 * Prisma SQLite 的 createMany 不支持 skipDuplicates，所以先按 observationKey 去重并预查已存在键，
 * 只批量插入缺失行；若并发写入仍撞 P2002，则退回逐条 create（P2002 跳过）以保持原计数语义。
 */
async function createObservations(rows: ObservationRow[]): Promise<number> {
  if (rows.length === 0) return 0;
  const seen = new Set<string>();
  const unique = rows.filter((r) => {
    if (seen.has(r.observationKey)) return false;
    seen.add(r.observationKey);
    return true;
  });
  const existing = await prisma.newsObservation.findMany({
    where: { observationKey: { in: unique.map((r) => r.observationKey) } },
    select: { observationKey: true },
  });
  const existingKeys = new Set(existing.map((r) => r.observationKey));
  const missing = unique.filter((r) => !existingKeys.has(r.observationKey));
  let inserted = 0;
  for (const part of chunkRows(missing)) {
    try {
      const res = await prisma.newsObservation.createMany({ data: part });
      inserted += res.count;
    } catch (err) {
      if (!isUniqueError(err)) throw err;
      for (const row of part) {
        if (await observeRow(row)) inserted += 1;
      }
    }
  }
  return inserted;
}

/** P1-2（2026-12-17）：按 (newsItemId, tagId) 去重并预查已有链接后批量写入，冲突回退逐条 create。 */
async function createTagLinks(rows: TagLinkRow[]): Promise<void> {
  if (rows.length === 0) return;
  const seen = new Set<string>();
  const unique = rows.filter((r) => {
    const key = `${r.newsItemId}:${r.tagId}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const itemIds = [...new Set(unique.map((r) => r.newsItemId))];
  const existing = await prisma.newsItemTag.findMany({
    where: { newsItemId: { in: itemIds } },
    select: { newsItemId: true, tagId: true },
  });
  const existingKeys = new Set(existing.map((r) => `${r.newsItemId}:${r.tagId}`));
  const missing = unique.filter((r) => !existingKeys.has(`${r.newsItemId}:${r.tagId}`));
  for (const part of chunkRows(missing)) {
    try {
      await prisma.newsItemTag.createMany({ data: part });
    } catch (err) {
      if (!isUniqueError(err)) throw err;
      for (const row of part) await tagLinkRow(row);
    }
  }
}

/**
 * R23 批2：把本轮采集写进 `CollectionRun`（采集运行账本）。
 *
 * 为什么写在这里：ingest 回调本身就是采集落地点——`inserted`／`skipped`／`byDomain`
 * 正好是账本要的全部字段，另立一个「采集回调」只是把同一份数据再传一遍。
 *
 * 三条硬约束：
 * ① **失败只降级**：记账失败不能让整批 ingest 500。那会把「记账失败」升级成
 *    「采集失败」，DS 侧看到 5xx 会认为是自己的问题。
 * ② **同窗口累加**：`taskKey` 在 schema 上是 @unique，同窗口多轮要合并成一行 ⇒ 先读再写
 *    （`upsert` 的 update 读不到旧值，累加只能靠先读）。DS 侧单飞保证不并发，不加锁。
 * ③ **`startedAt` 不编造**：DS 没送就退化为 `finishedAt` 并在 countsJson 标
 *    `startedAtSource: "unknown"`。拿「Web 处理回调的时刻」冒充采集起点是同一个数、
 *    另一个含义 —— 读这两列的人会以为一整轮采集只花了 40ms。
 */
async function writeCollectionRun(
  payload: NewsIngestPayload,
  result: Omit<NewsIngestResult, "collectionRun">,
  finishedAt: Date,
): Promise<{ ok: boolean; taskKey: string; reason?: string }> {
  const rawWindow = String(payload?.windowEnd ?? "").trim();
  let windowEnd: Date | null = rawWindow ? new Date(rawWindow) : null;
  let windowEndSource: "payload" | "derived" = "payload";
  if (!windowEnd || Number.isNaN(windowEnd.getTime())) {
    // 缺／非法 windowEnd：按 30 分钟向下取整兜底，并明写这是推导值。
    windowEnd = floorHalfHour(finishedAt);
    windowEndSource = "derived";
  }
  const taskKey = collectionTaskKey(windowEnd);

  const rawStarted = String(payload?.startedAt ?? "").trim();
  const startedAt = rawStarted ? new Date(rawStarted) : null;
  const hasStarted = Boolean(startedAt && !Number.isNaN(startedAt.getTime()));
  const startedAtSource: "payload" | "unknown" = hasStarted ? "payload" : "unknown";

  const failures: SourceFailureView[] = normalizeSourceFailures(payload?.sourceFailures);

  try {
    const prior = await prisma.collectionRun.findUnique({ where: { taskKey } });
    let prev: Partial<CollectionCounts> = {};
    if (prior?.countsJson) {
      try {
        const parsed = JSON.parse(prior.countsJson) as unknown;
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          prev = parsed as Partial<CollectionCounts>;
        }
      } catch {
        // 旧账坏了不阻塞新账：这一轮从空白重新累加。
      }
    }
    const rounds = Number(prev.rounds ?? 0) + 1;
    const counts: CollectionCounts = {
      windowEnd: windowEnd.toISOString(),
      windowEndSource,
      rounds,
      lastInserted: result.inserted,
      totalInserted: Number(prev.totalInserted ?? 0) + result.inserted,
      received: result.received,
      skipped: result.skipped,
      invalid: result.invalid,
      truncated: result.truncated,
      observations: result.observations,
      byDomain: result.byDomain,
      // 累加的账里保留**本轮**的失败：来源失败是「最近一轮还挂着谁」，
      // 不是历史累计（历史上挂过的源可能早已恢复，攒着会变成永久警报）。
      sourceFailures: failures,
      startedAtSource,
    };
    const data = {
      finishedAt,
      status: "done",
      countsJson: JSON.stringify(counts),
    };
    if (prior) {
      await prisma.collectionRun.update({ where: { taskKey }, data });
    } else {
      await prisma.collectionRun.create({
        data: {
          taskKey,
          // 起点：有 DS 送来就用它（真实采集区间），否则退到 finishedAt 并要求读侧别看耗时。
          startedAt: hasStarted ? (startedAt as Date) : finishedAt,
          ...data,
        },
      });
    }
    return { ok: true, taskKey };
  } catch (err) {
    return {
      ok: false,
      taskKey,
      reason: err instanceof Error ? err.message : "collection run write failed",
    };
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
  // `collectionRun` 在最后写：写账本要用到本轮的全部计数，此处先不占位。
  const result: Omit<NewsIngestResult, "collectionRun"> = {
    received: rawItems.length,
    inserted: 0,
    skipped: 0,
    observations: 0,
    invalid: invalid + blank + Math.max(0, rawItems.length - MAX_RECEIVED_ITEMS),
    truncated,
    byDomain,
    itemIds: [],
  };

  if (selected.length > 0) {
    // P1-2（2026-12-17）：来源台账先查已存在来源名，只对缺失来源写入；失败仍逐条捕获，不阻塞落库。
    const sourceBaseUrls = new Map<string, string | null>();
    for (const e of selected) {
      const origin = e.canonicalUrl ? new URL(e.canonicalUrl).origin : null;
      for (const source of e.sources) {
        if (!sourceBaseUrls.has(source)) sourceBaseUrls.set(source, origin);
      }
    }
    let existingSourceNames: Set<string> | null = null;
    try {
      const rows = await prisma.newsSource.findMany({
        where: { name: { in: [...sourceBaseUrls.keys()] } },
        select: { name: true },
      });
      existingSourceNames = new Set(rows.map((r) => r.name));
    } catch {
      // 预查失败时退化为逐来源 upsert（仍逐条捕获），来源台账问题不阻塞资讯落库。
    }
    for (const [source, baseUrl] of sourceBaseUrls) {
      if (existingSourceNames?.has(source)) continue;
      try {
        await prisma.newsSource.upsert({
          where: { name: source },
          create: { name: source, type: "news", baseUrl },
          update: {},
        });
      } catch {
        // 来源台账失败不阻塞资讯落库；降级由运行账本记录。
      }
    }

    // P1-2：一次性预取已存在事件，替代逐条 findUnique。
    const existingByHash = new Map<string, { id: string }>();
    const prefetched = await prisma.newsItem.findMany({
      where: { urlHash: { in: selected.map((e) => e.urlHash) } },
      select: { id: true, urlHash: true },
    });
    for (const row of prefetched) existingByHash.set(row.urlHash, { id: row.id });

    const pendingObservations: ObservationRow[] = [];
    const pendingTagLinks: TagLinkRow[] = [];
    const skippedItemIds = new Set<string>();

    for (const e of selected) {
      let existing: ExistingItem = existingByHash.get(e.urlHash) ?? null;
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
        skippedItemIds.add(existing.id);
      }

      for (const source of e.sources) {
        pendingObservations.push({
          newsItemId: existing.id,
          source,
          observationKey: observationKeyHash({ source, urlHash: e.urlHash, publishedRaw: e.publishedRaw }),
          originalUrl: e.canonicalUrl,
          originalTitle: e.title,
          originalSummary: e.summary,
          publishedAt: e.publishedAt,
        });
      }

      for (const slug of e.tagSlugs) {
        const row = tagBySlug.get(slug);
        if (!row) continue;
        const category = row.category as TagCategory;
        const confidence = category === "domain" ? 0.78 : 0.7;
        pendingTagLinks.push({
          newsItemId: existing.id,
          tagId: row.id,
          confidence,
          method: "rule",
          note: category === "domain" ? "按受控关键词命中" : "按主题事件关键词命中",
        });
      }
      result.itemIds.push(existing.id);
    }

    if (skippedItemIds.size > 0) {
      await prisma.newsItem.updateMany({
        where: { id: { in: [...skippedItemIds] } },
        data: { lastSeenAt: new Date() },
      });
    }
    result.observations += await createObservations(pendingObservations);
    await createTagLinks(pendingTagLinks);
  }

  const finishedAt = new Date();
  // 账本在 broadcast 之前写：SSE 只作提示、数据库是事实源，客户端收到事件来重拉时
  // 账本已经能读到本轮这一份（否则会先看到上一轮的采集数）。
  const collectionRun = await writeCollectionRun(payload, result, finishedAt);

  if (result.inserted > 0) {
    broadcast("news-event", {
      inserted: result.inserted,
      skipped: result.skipped,
      byDomain: result.byDomain,
      windowEnd: payload.windowEnd ?? null,
      itemIds: result.itemIds.slice(0, 20),
    });
  }
  return { ...result, collectionRun };
}
