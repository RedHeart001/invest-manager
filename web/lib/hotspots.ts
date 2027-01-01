// 热点 digest 数据层（P3 / M1）：
// - 落库（ingest 回调）：去重（date+title）→ 按受控主题规则匹配基金（名称关键词，仅作研究线索）
// - 查询：默认取最近有数据的日期；按日期取当日卡片流
// - 存量回填：只补齐缺失基金关联的最近行，只写 relatedCodes，幂等

import { prisma } from "./prisma";
import {
  cleanHotspotRelated,
  relatedFundsFor,
  type FundCandidate,
} from "./hotspot-funds";
import { compareHotspotMessageTime, shiftIsoDate } from "./hotspot-window";
import { beijingToday } from "./time";

export type RelatedProduct = {
  type: string;
  code: string;
  name: string;
  board?: string;
};

/** CR8-3：来源链接从"裸 URL"升级为 `{url,title}`——标题在 ds 打分环节本就存在
 *  （`pipeline.py:_topic_urls`），旧契约在返回时丢掉，前端无从渲染。 */
export type SourceRef = { url: string; title: string; publishedAt?: string | null };

/**
 * 归一化新闻源（OPT-2 刀 1：`newsSource` 单值 → `newsSources` 数组）。三种形态都要认：
 *  1. ds 直接 POST 来的**真数组**（新契约）；
 *  2. 库里新行的 **JSON 数组文本**（这一列仍是 `String?`，不动 schema、无 migration）；
 *  3. **存量裸字符串行**（`"cls"`／`"none"`）——CR8-8 那条教训：只改写侧会留存量缺口，
 *     历史批次的来源在页面上就瞎了。
 * 顺带把空串／空数组归一成 `[]`，渲染层再决定"没有来源"说什么字。
 */
export function toSourceList(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return [...new Set(raw.map((x) => String(x).trim()).filter(Boolean))];
  }
  const s = String(raw ?? "").trim();
  if (!s) return [];
  const flat = (list: unknown[]) => [...new Set(list.map((x) => String(x).trim()).filter(Boolean))];
  if (s.startsWith("[")) {
    // 数组形态解不出来＝半截或被手改坏 ⇒ 当"没有来源"，不许把 `"[oops"` 当成一家源的名字
    const parsed = safeJson<unknown>(s, null);
    return Array.isArray(parsed) ? flat(parsed) : [];
  }
  if (s.startsWith('"')) {
    // 被 JSON 引号包住的单个源名（`"cls"`）：解出来用，别把引号当来源名的一部分
    const parsed = safeJson<unknown>(s, null);
    if (typeof parsed === "string" && parsed.trim()) return [parsed.trim()];
  }
  return [s];
}

/** 归一化来源引用。**读侧必须兼容存量纯字符串行**：历史批次的 `sourceUrls` 里
 *  只有 URL，不重写库就永远拿不到标题 ⇒ 老行回退 `title: ""`（前端显示「原文」）。
 *  与 CR8-8 同一条教训：只改写侧会留下存量缺口。 */
export function toSourceRefs(raw: unknown): SourceRef[] {
  if (!Array.isArray(raw)) return [];
  const out: SourceRef[] = [];
  for (const it of raw) {
    if (typeof it === "string") {
      if (it) out.push({ url: it, title: "" });
    } else if (it && typeof it === "object") {
      const o = it as { url?: unknown; title?: unknown; publishedAt?: unknown };
      if (typeof o.url === "string" && o.url) {
        const ref: SourceRef = { url: o.url, title: typeof o.title === "string" ? o.title : "" };
        const publishedAt = normalizePublishedAtIso(o.publishedAt);
        if (publishedAt) ref.publishedAt = publishedAt;
        out.push(ref);
      }
    }
  }
  return out;
}

export type DigestRow = {
  id: string;
  date: string;
  title: string;
  summary: string;
  boardTags: string[];
  sourceUrls: SourceRef[];
  related: RelatedProduct[];
  /** OPT-2：这批热点来自哪几家新闻源（读侧已把存量裸字符串/JSON 文本归一成数组） */
  newsSources: string[];
  engine: string | null;
  degraded: boolean;
  note: string | null;
  /** 匹配新闻的最新有效消息时间（ISO）；无有效消息时间/旧行未回填时为 null。 */
  publishedAt: string | null;
  createdAt: string;
};

function safeJson<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function dayStart(iso: string): Date {
  return new Date(`${iso}T00:00:00.000Z`);
}

/** 合法非空时间字符串 → 规范化 ISO；其余返回 null（旧行不推断）。 */
function normalizePublishedAtIso(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const t = Date.parse(raw);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

function normalizePublishedAt(raw: unknown): Date | null {
  const iso = normalizePublishedAtIso(raw);
  return iso ? new Date(iso) : null;
}

/** Prisma 唯一约束冲突（P2002）判定 */
function isUniqueViolation(e: unknown): boolean {
  return typeof e === "object" && e !== null && (e as { code?: string }).code === "P2002";
}

type DigestDbRow = {
  id: string;
  date: Date;
  title: string;
  summary: string;
  boardTags: string | null;
  sourceUrls: string | null;
  relatedCodes: string | null;
  newsSource: string | null;
  engine: string | null;
  degraded: boolean | null;
  note: string | null;
  publishedAt?: Date | null;
  createdAt: Date;
};

export function toDigestRow(r: DigestDbRow): DigestRow {
  return {
    id: r.id,
    date: r.date.toISOString().slice(0, 10),
    title: r.title,
    summary: r.summary,
    boardTags: safeJson<string[]>(r.boardTags, []),
    sourceUrls: toSourceRefs(safeJson<unknown[]>(r.sourceUrls, [])),
    // 读侧只保留结构完整的基金关联：历史行里可能仍存着股票（已不写入，但未迁移存量），
    // 不能因为只改写入侧就让老数据继续穿透到界面。
    related: cleanHotspotRelated(safeJson<unknown>(r.relatedCodes, [])),
    newsSources: toSourceList(r.newsSource),
    engine: r.engine,
    degraded: Boolean(r.degraded),
    note: r.note,
    publishedAt: r.publishedAt ? r.publishedAt.toISOString() : null,
    createdAt: r.createdAt.toISOString(),
  };
}

/** 严格校验 YYYY-MM-DD 是否为真实存在的日历日期（拒绝 2026-02-31 这类会被 Date 静默进位的值）。 */
function isValidCalendarDateIso(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** 查询：默认取全库最近 N 条（按 createdAt 倒序，跨日）；
 *  显式传 date=YYYY-MM-DD 时仍按当日过滤（历史查询兼容）。
 *  `date` 返回值为最新一行的日期（无数据 null），供 SSE 跨日判断与接口兼容。 */
export async function listDigests(opts: {
  date?: string | null;
  days?: number;
  limit?: number;
  /** created：按入库时间倒序（默认，兼容旧调用）；message：按消息时间倒序后截取。 */
  order?: "created" | "message";
}): Promise<{ date: string | null; rows: DigestRow[] }> {
  // 热点页一次读取滚动 7 天窗口；上限放宽到 200 以免窗口内较早日期被静默截断，其他调用默认仍为 30。
  const limit = Number.isFinite(opts.limit)
    ? Math.min(Math.max(Math.trunc(opts.limit as number), 1), 200)
    : 30;
  const dateIso = opts.date && isValidCalendarDateIso(opts.date) ? opts.date : null;
  const days =
    opts.days !== undefined && Number.isFinite(opts.days)
      ? Math.min(Math.max(Math.trunc(opts.days), 1), 30)
      : null;
  const where = dateIso
    ? { date: dayStart(dateIso) }
    : days !== null
      ? (() => {
          const today = beijingToday();
          return {
            date: {
              gte: dayStart(shiftIsoDate(today, -(days - 1))),
              lte: dayStart(today),
            },
          };
        })()
      : undefined;
  const byMessage = opts.order === "message";
  const rows = await prisma.hotspotDigest.findMany({
    where,
    ...(byMessage ? {} : { orderBy: [{ createdAt: "desc" as const }, { id: "desc" as const }], take: limit }),
  });
  const mapped = rows.map(toDigestRow);
  if (byMessage) mapped.sort(compareHotspotMessageTime);
  const visible = byMessage ? mapped.slice(0, limit) : mapped;
  const latestDate =
    dateIso ??
    (mapped.length > 0
      ? mapped.reduce((max, r) => (r.date > max ? r.date : max), mapped[0].date)
      : null);
  return { date: latestDate, rows: visible };
}

export async function countDigests(dateIso: string): Promise<number> {
  return prisma.hotspotDigest.count({ where: { date: dayStart(dateIso) } });
}

export type IngestItem = {
  title: string;
  summary?: string;
  boardTags?: string[];
  sourceUrls?: unknown;
  publishedAt?: unknown;
  /** DS 旧契约仍会携带；落库一律忽略，只按受控主题规则重算基金。 */
  relatedCodes?: RelatedProduct[];
};

export type IngestPayload = {
  date: string;
  trigger?: string;
  engine?: string;
  newsSources?: string[];
  degraded?: boolean;
  note?: string | null;
  items: IngestItem[];
};

/** 同一批摄入/回填共用一份按关键词索引的查询缓存，避免逐卡重复查询（N+1）。 */
function createFundLoader(): (keyword: string) => Promise<FundCandidate[]> {
  const cache = new Map<string, Promise<FundCandidate[]>>();
  return (keyword: string) => {
    const key = keyword.trim();
    let pending = cache.get(key);
    if (!pending) {
      pending = prisma.product.findMany({
        where: { type: "fund", name: { contains: key } },
        select: { code: true, name: true, tags: true },
        orderBy: { code: "asc" },
      });
      cache.set(key, pending);
    }
    return pending;
  };
}

/** 落库：按 (date, title) 去重，返回新插入的行（供 SSE 广播） */
export async function ingestDigests(
  payload: IngestPayload,
): Promise<{ inserted: number; skipped: number; rows: DigestRow[] }> {
  const dateIso = payload.date;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) {
    throw new Error("invalid date (expect YYYY-MM-DD)");
  }
  const items = Array.isArray(payload.items) ? payload.items : [];

  const existing = await prisma.hotspotDigest.findMany({
    where: { date: dayStart(dateIso) },
    select: { title: true },
  });
  // 去重口径与落库一致：库内标题已截断到 200 字（代码审查修复，此前前 200 字
  // 相同但更长的标题被判为不同 → 重复行）
  const existTitles = new Set(existing.map((e) => e.title.slice(0, 200)));
  const loadCandidates = createFundLoader();

  let inserted = 0;
  let skipped = 0;
  const createdRows: DigestRow[] = [];
  // 整批共用同一份来源清单（ds 的 payload 是批次级的，逐行重复存会放大 5 倍）
  const newsSourcesJson = (() => {
    const l = toSourceList(payload.newsSources);
    return l.length ? JSON.stringify(l) : null;
  })();

  for (const item of items) {
    const title = String(item.title ?? "").trim().slice(0, 200);
    if (!title || existTitles.has(title)) {
      skipped += 1;
      continue;
    }
    const boardTags = (item.boardTags ?? []).map((t) => String(t).trim()).filter(Boolean);
    // 忽略 payload.relatedCodes：关联基金只由受控主题规则按基金名称关键词生成。
    const related = await relatedFundsFor({ boardTags, title }, loadCandidates);
    let row;
    try {
      row = await prisma.hotspotDigest.create({
        data: {
          date: dayStart(dateIso),
          title: title.slice(0, 200),
          summary: String(item.summary ?? "").slice(0, 500),
          boardTags: JSON.stringify(boardTags),
          sourceUrls: JSON.stringify(toSourceRefs(item.sourceUrls ?? []).slice(0, 5)),
          relatedCodes: JSON.stringify(related),
          publishedAt: normalizePublishedAt(item.publishedAt),
          // OPT-2：一个数组落到那一列的 JSON 文本里（`String?` 不改 ⇒ 无 migration）；
          // 空清单落 null，而不是 "[]"——否则读侧要再分一次"没有源"与"源列表为空"。
          newsSource: newsSourcesJson,
          engine: payload.engine ?? null,
          degraded: Boolean(payload.degraded),
          note: payload.note ? String(payload.note).slice(0, 500) : null,
        },
      });
    } catch (e) {
      // CR-11（本轮 code review）：唯一约束 (date,title) 兜住并发 ingest 的
      // "先读后写"竞态——两个实例同时通过 existTitles 检查时，后写者在此被
      // 数据库拒绝（P2002），按"已存在"处理（跳过），不再产生重复卡片。
      if (isUniqueViolation(e)) {
        skipped += 1;
        existTitles.add(title);
        continue;
      }
      throw e;
    }
    existTitles.add(title);
    inserted += 1;
    createdRows.push(toDigestRow(row));
  }

  return { inserted, skipped, rows: createdRows };
}

export type BackfillHotspotFundsResult = { scanned: number; updated: number };

const BACKFILL_LIMIT = 200;
const RELATED_HAS_FUND = '"type":"fund"';

/**
 * 存量回填：只扫描最近缺少基金关联的 digest 行（relatedCodes 为空或不含 fund），
 * 按当前规则重算基金并只更新 relatedCodes；不清空/不改其它字段，值未变不写库（幂等）。
 * 页面读取保持纯读；由 ingest 落库后与 run 抓取前调用。
 */
export async function backfillHotspotFundRelations(): Promise<BackfillHotspotFundsResult> {
  const rows = await prisma.hotspotDigest.findMany({
    where: {
      OR: [
        { relatedCodes: null },
        { NOT: { relatedCodes: { contains: RELATED_HAS_FUND } } },
      ],
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: BACKFILL_LIMIT,
    select: { id: true, title: true, boardTags: true, relatedCodes: true },
  });
  if (rows.length === 0) return { scanned: 0, updated: 0 };

  const loadCandidates = createFundLoader();
  let updated = 0;
  for (const row of rows) {
    const rawTags = safeJson<unknown>(row.boardTags, []);
    const boardTags = Array.isArray(rawTags)
      ? rawTags.map((t) => String(t).trim()).filter(Boolean)
      : [];
    const related = await relatedFundsFor({ boardTags, title: row.title }, loadCandidates);
    const next = JSON.stringify(related);
    if (next === row.relatedCodes) continue;
    await prisma.hotspotDigest.update({
      where: { id: row.id },
      data: { relatedCodes: next },
    });
    updated += 1;
  }
  return { scanned: rows.length, updated };
}
