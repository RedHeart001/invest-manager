// R23 批2：采集账（`CollectionRun`）的**同构**形状与解析。
//
// 为什么单独一个文件：写入方是 `news-ingest.ts`（服务端，依赖 prisma），读出方是
// `news-feed.ts`（服务端）与 `/news` 的客户端组件（渲染「本期采集」与「本期来源失败」）。
// 把类型和解析放在零依赖文件里，客户端 import 它不会把 Prisma 打进 bundle
// （与批3 的 `chat-summary-view.ts` 同一个理由）。
//
// `countsJson` 是自由列：形状由本文件定义，读侧一律经 `parseCollection` 归一，
// 脏数据返回 `null` 而不是抛 —— 「账本读不出来」不该让整个 `/news` 页崩掉。

export type SourceFailureView = { source: string; reason: string };

/** `CollectionRun.countsJson` 的结构（写入侧建、读出侧解析）。 */
export type CollectionCounts = {
  windowEnd: string | null;
  /** `payload`＝DS 送了 windowEnd；`derived`＝按 30 分钟向下取整兜底。 */
  windowEndSource: "payload" | "derived";
  /** 本窗口累计收到几轮 ingest（重放也计）。 */
  rounds: number;
  lastInserted: number;
  totalInserted: number;
  received: number;
  skipped: number;
  invalid: number;
  truncated: number;
  observations: number;
  byDomain: Record<string, number>;
  sourceFailures: SourceFailureView[];
  /** `payload`＝用 DS 送来的采集起点；`unknown`＝没送，耗时不可算。 */
  startedAtSource: "payload" | "unknown";
};

/** 屏上用的采集账视图。 */
export type FeedCollection = {
  taskKey: string;
  startedAt: string;
  finishedAt: string | null;
  rounds: number;
  totalInserted: number;
  lastInserted: number;
  skipped: number;
  invalid: number;
  truncated: number;
  byDomain: Record<string, number>;
  sourceFailures: SourceFailureView[];
  /** true＝DS 没送 startedAt ⇒ 耗时不可算，前端**不展示**「用时」。 */
  startedAtUnknown: boolean;
};

export const COLLECTION_TASK_PREFIX = "news-collect:";

/** 失败条数上限：现有来源只有 3 家，这个数只为防脏数据把账本撑爆。 */
export const MAX_SOURCE_FAILURES = 20;

/** 账本主键：同一窗口的多轮 ingest 合并成一行（`taskKey` 在 schema 上是 @unique）。 */
export function collectionTaskKey(windowEnd: Date): string {
  return `${COLLECTION_TASK_PREFIX}${windowEnd.toISOString()}`;
}

/** 30 分钟向下取整（与 DS `_brief_window_end` 的手动轮同口径）。 */
export function floorHalfHour(at: Date): Date {
  const d = new Date(at.getTime());
  d.setUTCMinutes(d.getUTCMinutes() < 30 ? 0 : 30, 0, 0);
  return d;
}

/** 失败逐条归一：只留两个字符串字段，丢空 source，封顶条数。 */
export function normalizeSourceFailures(raw: unknown, max = MAX_SOURCE_FAILURES): SourceFailureView[] {
  if (!Array.isArray(raw)) return [];
  const out: SourceFailureView[] = [];
  for (const row of raw) {
    if (!row || typeof row !== "object") continue;
    const source = String((row as { source?: unknown }).source ?? "").trim().slice(0, 80);
    if (!source) continue;
    const reason = String((row as { reason?: unknown }).reason ?? "").trim().slice(0, 200);
    out.push({ source, reason });
    if (out.length >= max) break;
  }
  return out;
}

function num(x: unknown): number {
  const n = Number(x);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
}

function domainMap(x: unknown): Record<string, number> {
  if (!x || typeof x !== "object" || Array.isArray(x)) return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(x as Record<string, unknown>)) {
    if (typeof k !== "string" || !k) continue;
    out[k] = num(v);
  }
  return out;
}

/**
 * 解析 `countsJson`。非法 JSON／形状不符 ⇒ `null`（脏数据不冒充账本）。
 * 缺字段按 0／空数组补，不因为缺一格就丢掉整份账。
 */
export function parseCollection(
  row: { taskKey: string; startedAt: Date; finishedAt: Date | null; countsJson: string | null } | null,
): FeedCollection | null {
  if (!row) return null;
  let raw: unknown = {};
  if (row.countsJson) {
    try {
      raw = JSON.parse(row.countsJson);
    } catch {
      return null;
    }
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const c = raw as Record<string, unknown>;
  const startedUnknown = c.startedAtSource !== "payload";
  return {
    taskKey: row.taskKey,
    startedAt: new Date(row.startedAt).toISOString(),
    finishedAt: row.finishedAt ? new Date(row.finishedAt).toISOString() : null,
    rounds: num(c.rounds),
    totalInserted: num(c.totalInserted),
    lastInserted: num(c.lastInserted),
    skipped: num(c.skipped),
    invalid: num(c.invalid),
    truncated: num(c.truncated),
    byDomain: domainMap(c.byDomain),
    sourceFailures: normalizeSourceFailures(c.sourceFailures),
    startedAtUnknown: startedUnknown,
  };
}
