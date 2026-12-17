// 日 K 增量缓存（PLAN M3/KlineDaily）：BFF 维护，历史日 K 不变只拉增量
// - 首次请求：整段回源 data-service 并落库
// - 后续请求：命中区间读库，仅增量区间（缓存末日 → 请求末日）回源；
//   尾部复查含缓存末日，允许同日限定更新（CR10-27：盘中缓存的未完结 bar 有修正路径）
// - 分钟级数据（interval=1m）：实时数据不落库，直连透传（R: PLAN 约定）
// - 回源失败时已有缓存照常返回（R10 优雅降级，note 标注）

import { prisma } from "@/lib/prisma";
import { isFlatOhlcSeries } from "@/lib/kline-shape";
import { Lru } from "./lru";
import { beijingToday } from "./time";
import { dsGet } from "@/lib/data-service";
import { detectPhases } from "@/lib/phases";

export type Candle = {
  date: string; // YYYY-MM-DD（分钟级为 YYYY-MM-DD HH:MM）
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number | null;
};

export type KlineResult = {
  type: string;
  code: string;
  interval: string;
  valueOnly: boolean;
  // CR9-42：本响应里的 OHLC 是否"每根四值全相等"（净值型品种必然如此；降级到
  // 只给分钟收盘价的源也如此）。为 true 时前端画收盘价折线而非 K 线——否则每根
  // 实体高度为 0，分钟图会渲染成一堆"看起来像没数据"的散点。
  flatOhlc: boolean;
  source: string;
  candles: Candle[];
  phases: ReturnType<typeof detectPhases>;
  cachedDays: number;
  fetchedDays: number;
  note: string | null;
};

type DsKline = {
  type: string;
  code: string;
  interval: string;
  valueOnly?: boolean;
  source: string;
  // CR9-13：ds 的降级说明（如"主源不可用，已降级至 tencent"）必须能透到 web 侧，
  // 否则 1m 路径只能硬写 note: null——用户看到的是正常数据，实际是降级产物（违 R16）。
  note?: string | null;
  candles: { date: string; open: number; high: number; low: number; close: number; volume: number | null }[];
};

const MAX_RANGE_DAYS = 366 * 5; // 防御上限：5 年

// 增量复查窗口（R15：避免非交易日/频繁访问导致的无效回源）
const RECHECK_MS = 30 * 60 * 1000;
// M3/O2：缓存加容量上限（防长期运行内存无界增长）
// CR4（C17 漏网）：跨请求共享缓存必须挂 globalThis——dev HMR 重建模块作用域
// 会重置模块级变量，lastFailed 的失败窗口（R15 限流保护）随之失效。
type LruRef = { current: Lru<string, number> };
const LAST_CHECKED_KEY = Symbol.for("invest-manager.kline.lastChecked");
// CR-05（本轮 code review）：头部缺口补全与尾部增量此前共用 `lastChecked`，
// 头补成功会立即压制同请求的尾部增量（同一 30 分钟窗口）→ 本次拿不到最新一日。
// 拆出独立的尾部复查键，两者互不影响。
const LAST_CHECKED_TAIL_KEY = Symbol.for("invest-manager.kline.lastCheckedTail");
const LAST_FAILED_KEY = Symbol.for("invest-manager.kline.lastFailed");
const lastCheckedBox: LruRef = ((globalThis as unknown as Record<symbol, LruRef | undefined>)[
  LAST_CHECKED_KEY
] ??= { current: new Lru<string, number>(500) });
const lastCheckedTailBox: LruRef = ((globalThis as unknown as Record<symbol, LruRef | undefined>)[
  LAST_CHECKED_TAIL_KEY
] ??= { current: new Lru<string, number>(500) });
const lastFailedBox: LruRef = ((globalThis as unknown as Record<symbol, LruRef | undefined>)[
  LAST_FAILED_KEY
] ??= { current: new Lru<string, number>(500) });
const lastChecked = lastCheckedBox.current; // 头部缺口补全的复查窗口
const lastCheckedTail = lastCheckedTailBox.current; // 尾部增量的复查窗口（CR-05 拆分）
const lastFailed = lastFailedBox.current; // 失败负缓存（整段回源失败的窗口抑制）

// P1-1（2026-12-17）：详情页 fresh 取数层。默认 getKlineRange 的 30 分钟复查/失败窗口
// 保持不变；fresh 只在 end >= today 时强制尾刷新，失败/超时写独立的短退避表，
// 不污染 lastFailed，也不复用默认的失败窗口。
export const FRESH_WAIT_MS = 5_000;
export const FRESH_BACKOFF_MS = 10_000;

type FreshBackoffEntry = { at: number; reason: string };
type FreshState = {
  backoff: Lru<string, FreshBackoffEntry>;
  inflight: Map<string, Promise<unknown>>;
};
type FreshStateRef = { current: FreshState };
const FRESH_STATE_KEY = Symbol.for("invest-manager.kline.freshState");
const freshStateBox: FreshStateRef = ((globalThis as unknown as Record<symbol, FreshStateRef | undefined>)[
  FRESH_STATE_KEY
] ??= {
  current: {
    backoff: new Lru<string, FreshBackoffEntry>(500),
    inflight: new Map<string, Promise<unknown>>(),
  },
});
const freshBackoff = freshStateBox.current.backoff;
const freshInflight = freshStateBox.current.inflight;

function dayStart(iso: string): Date {
  return new Date(`${iso}T00:00:00.000Z`);
}

export function isoAddDays(iso: string, days: number): string {
  const d = dayStart(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function todayIso(): string {
  // 东财交易日历以北京时间为准（B4：统一走公共 util）
  return beijingToday();
}

export function normalizeRange(
  start?: string | null,
  end?: string | null,
): { start: string; end: string } | { error: string } {
  // CR7-2/A2-②（2026-09-24 拍板）：区分「缺参」（回落默认）与「格式非法」（报错）。
  // 此前非法格式（如紧凑 8 位 20260101）被静默当 null 回落 90 天——正是 CR7-2
  // 的缺陷模式（调用方以为传了窗口，实际拿到的是默认值）。缺参回落保留：
  // 现有调用方（ProductCharts / page.tsx / research adapter）全部显式传参或全缺，
  // 行为不变；只有"传了但格式错"才 400。
  const iso = (s: string | null | undefined) =>
    s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
  // 空串视同缺参（URLSearchParams 的 `?start=` 返回 ""，语义同"没传"）
  if (start && iso(start) === null) {
    return { error: `invalid start format (expect YYYY-MM-DD): ${start}` };
  }
  if (end && iso(end) === null) {
    return { error: `invalid end format (expect YYYY-MM-DD): ${end}` };
  }
  // CR9-12：只校验形态会放过 2026-02-31 这种"不存在的那天"——dayStart() 得 Invalid Date，
  // 下面两个比较都是 NaN 比较（恒 false），于是窗口被上游静默改写（实测请求 02-31 返回从
  // 03-03 起，调用方以为自己要的是 2 月底）。历法非法同样按 A2-② 的契约返回 400。
  const calendarInvalid = (s: string) => {
    const d = dayStart(s);
    return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s;
  };
  if (start && calendarInvalid(start)) {
    return { error: `invalid start date (no such calendar day): ${start}` };
  }
  if (end && calendarInvalid(end)) {
    return { error: `invalid end date (no such calendar day): ${end}` };
  }
  const s = iso(start) ?? isoAddDays(todayIso(), -90);
  const e = iso(end) ?? todayIso();
  if (dayStart(s) > dayStart(e)) return { error: "start must be <= end" };
  if ((dayStart(e).getTime() - dayStart(s).getTime()) / 86_400_000 > MAX_RANGE_DAYS) {
    return { error: `range too large (max ${MAX_RANGE_DAYS} days)` };
  }
  return { start: s, end: e };
}

async function fetchDs(
  type: string,
  code: string,
  startIso: string,
  endIso: string,
  interval: string,
  timeoutMs = 45_000,
): Promise<DsKline> {
  const ymd = (iso: string) => iso.replaceAll("-", "");
  return dsGet<DsKline>(
    "/kline",
    {
      type,
      code,
      start: interval === "1d" ? ymd(startIso) : undefined,
      end: interval === "1d" ? ymd(endIso) : undefined,
      interval,
    },
    timeoutMs,
  );
}

/** CR6-P1-3 护栏：日期合法且 OHLC 均为有限数值，才允许写入 KlineDaily（列为 NOT NULL）。 */
export function isUsableCandle(c: {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
}): boolean {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(c.date) &&
    [c.open, c.high, c.low, c.close].every(Number.isFinite)
  );
}

async function upsertCandles(
  type: string,
  code: string,
  candles: { date: string; open: number; high: number; low: number; close: number; volume: number | null }[],
  source: string,
  refreshExisting = false,
): Promise<number> {
  // CR6-P1-3：护栏——provider 侧已剔除 null OHLC，这里再兜一层，防未来
  // 新 provider 漏过滤时单行脏数据让整批 upsert 中断。
  const valid = candles.filter(isUsableCandle);
  if (valid.length === 0) return 0;
  // 只写入新日期（已存在的日期跳过，避免重复 UPDATE 与虚增 fetchedDays）
  const dates = valid.map((c) => dayStart(c.date).toISOString());
  const existing = await prisma.klineDaily.findMany({
    where: { type, code, date: { in: dates.map((d) => new Date(d)) } },
    select: { date: true },
  });
  const have = new Set(existing.map((r) => r.date.toISOString().slice(0, 10)));
  // CR10-27：尾部复查（refreshExisting）允许更新回源区间内的已有行——区间由
  // 取数窗口（缓存末日 → 请求末日）限定，区间外的历史行不会被改写；
  // 头补/整段回源仍只写新日期，不无差别重写历史。
  const rows = refreshExisting ? valid : valid.filter((c) => !have.has(c.date));
  if (rows.length === 0) return 0;

  // CR-15（本轮 code review）：首段回源（5 年 ≈ 1200 行）此前逐行 await create，
  // 1200 次往返；改为分块多行 INSERT OR IGNORE——一次往返写多行，
  // 且 OR IGNORE 天然吸收并发请求对同一 (type,code,date) 的重复写入（无需 catch P2002）。
  // 分块 50：50 行 × 10 列 = 500 个绑定参数，低于 SQLite 默认 999 上限。
  //
  // 回归修复（本轮集成验收发现）：Prisma 对 SQLite 的 DateTime 存的是 **Unix 毫秒整数**，
  // 而 `$executeRawUnsafe` 传 ISO 字符串会存成 **text** → 与 Prisma 生成的
  // `date >= ? / <= ?`（数字比较）不匹配，导致这些行在带日期范围的查询里**被漏掉**
  // （实测：KlineDaily 中 text 行查不出，R13 交叉验证因此失败）。
  // 故原生 INSERT 的日期参数必须与 Prisma 同为毫秒数字（`dayStart().getTime()`）。
  const CHUNK = 50;
  let n = 0;
  for (let i = 0; i < rows.length; i += CHUNK) {
    const batch = rows.slice(i, i + CHUNK);
    const rowPlaceholder = "(?,?,?,?,?,?,?,?,?,?)";
    const params = batch.flatMap((c) => [
      randomId(), // 走原生 INSERT，id 需显式生成（Prisma 默认 cuid 不参与）
      type,
      code,
      dayStart(c.date).getTime(), // 毫秒整数：与 Prisma DateTime 存储一致
      c.open,
      c.high,
      c.low,
      c.close,
      c.volume,
      source,
    ]);
    // CR10-27：尾部复查用 ON CONFLICT DO UPDATE 修正同日 OHLC（唯一键不变、
    // 冲突行保留原 id）；其余路径维持 INSERT OR IGNORE 吸收并发重复（C11）。
    await prisma.$executeRawUnsafe(
      refreshExisting
        ? `INSERT INTO "KlineDaily"
             ("id","type","code","date","open","high","low","close","volume","source")
           VALUES ${batch.map(() => rowPlaceholder).join(",")}
           ON CONFLICT("type","code","date") DO UPDATE SET
             "open"=excluded."open","high"=excluded."high","low"=excluded."low",
             "close"=excluded."close","volume"=excluded."volume","source"=excluded."source"`
        : `INSERT OR IGNORE INTO "KlineDaily"
             ("id","type","code","date","open","high","low","close","volume","source")
           VALUES ${batch.map(() => rowPlaceholder).join(",")}`,
      ...params,
    );
    n += batch.length;
  }
  return n;
}

/** 原生 INSERT 需要显式主键（Prisma 的 cuid 默认值不参与 $executeRaw） */
function randomId(): string {
  return crypto.randomUUID();
}

export async function getKlineRange(
  type: string,
  code: string,
  start: string,
  end: string,
  interval = "1d",
): Promise<KlineResult> {
  // 分钟级：不落库，直连透传
  if (interval !== "1d") {
    const ds = await fetchDs(type, code, start, end, interval);
    return {
      type,
      code,
      interval,
      valueOnly: Boolean(ds.valueOnly),
      // CR9-42：分钟透传路径此前只看 ds 的 valueOnly，降级源（如腾讯分钟线只给
      // 该分钟最后一笔价）的四值相等形态被漏掉 → 前端画成散点。
      flatOhlc: isFlatOhlcSeries(ds.candles ?? []),
      source: ds.source,
      candles: ds.candles,
      phases: [],
      cachedDays: 0,
      fetchedDays: ds.candles.length,
      // CR9-13：原为硬编码 `note: null`，把 ds 的降级说明整条丢掉
      note: ds.note ?? null,
    };
  }

  const cached = await prisma.klineDaily.findMany({
    where: {
      type,
      code,
      date: { gte: dayStart(start), lte: dayStart(end) },
    },
    orderBy: { date: "asc" },
  });

  let fetched = 0;
  let fetchedSource = "";
  let headFetchAttempted = false;
  let mayHaveWritten = false;
  const notes: string[] = [];
  const cacheKey = `${type}:${code}`;

  if (cached.length === 0) {
    // 失败负缓存（R15：限流/故障期间，窗口内不再整段回源，避免每页加载重复砸站）
    if (Date.now() - (lastFailed.get(cacheKey) ?? 0) < RECHECK_MS) {
      return {
        type,
        code,
        interval: "1d",
        valueOnly: false,
        flatOhlc: false,
        source: "--",
        candles: [],
        phases: [],
        cachedDays: 0,
        fetchedDays: 0,
        note: "近期回源失败（限流/故障），窗口期内暂不再尝试",
      };
    }
    // 整段回源
    try {
      const ds = await fetchDs(type, code, start, end, interval);
      if ((ds.candles?.length ?? 0) === 0) {
        // 2026-09-13 code review：上游"成功但空响应"也必须进失败窗口，
        // 否则每次请求都整段回源（限流期被持续捶打）；并给出明确降级说明。
        lastFailed.set(cacheKey, Date.now());
        notes.push(`上游返回空数据${ds.source ? `（源：${ds.source}）` : ""}，窗口期内暂不重试`);
      } else {
        mayHaveWritten = true;
        fetched = await upsertCandles(type, code, ds.candles, ds.source);
        fetchedSource = ds.source;
        // 整段回源已覆盖到 end，本身也是一次尾部复查。若只记头部窗口，紧接的
        // 第二次请求会再拉缓存末日，并因 refreshExisting 把同一行计成 fetched=1。
        const checkedAt = Date.now();
        lastChecked.set(cacheKey, checkedAt);
        lastCheckedTail.set(cacheKey, checkedAt);
      }
    } catch (e) {
      notes.push(`回源失败：${e instanceof Error ? e.message : "unknown"}`);
      lastFailed.set(cacheKey, Date.now());
    }
  } else {
    // 失败负缓存同样适用于缺口回源分支（代码审查修复）：否则头部缺口每次
    // 页面加载都会重试，抵消 R15 的限流保护。
    const withinFailWindow = Date.now() - (lastFailed.get(cacheKey) ?? 0) < RECHECK_MS;
    const minCached = cached[0].date.toISOString().slice(0, 10);
    const maxCached = cached[cached.length - 1].date.toISOString().slice(0, 10);
    // 头部缺口（首次只缓存过 3M，后来请求 1Y）
    if (minCached > start) {
      // CR4（2026-09-15 review）：头部分支此前只查 lastFailed、不读 lastChecked，
      // 且"成功但空响应"既不写 lastChecked 也不写 lastFailed → 上市不足 1 年的
      // 标的选 1Y 区间时 minCached（上市日）恒 > start，每次页面加载都整段回源
      // 头部缺口，反复捶打东财（R15/C11 防线漏洞）。与尾部增量对称处理。
      const recentlyChecked =
        Date.now() - (lastChecked.get(cacheKey) ?? 0) < RECHECK_MS;
      if (withinFailWindow || recentlyChecked) {
        notes.push("历史区间回源近期失败/已复查（限流/故障），窗口期内跳过补齐");
      } else {
        headFetchAttempted = true;
        try {
          const ds = await fetchDs(type, code, start, isoAddDays(minCached, -1), interval);
          if ((ds.candles?.length ?? 0) === 0) {
            // 与整段回源分支同口径：空响应进失败窗口（C11）
            lastFailed.set(cacheKey, Date.now());
            notes.push("历史区间上游返回空数据，窗口期内暂不重试");
          } else {
            mayHaveWritten = true;
            fetched += await upsertCandles(type, code, ds.candles, ds.source);
            fetchedSource = ds.source;
            lastChecked.set(cacheKey, Date.now());
          }
        } catch (e) {
          notes.push(`历史区间回源失败：${e instanceof Error ? e.message : "unknown"}`);
          lastFailed.set(cacheKey, Date.now());
        }
      }
    }
    // 尾部复查（CR10-27：含缓存末日，允许同日限定更新）：30 分钟内已复查过则跳过（R15：避免非交易日空转）
    // CR-05：读/写独立的 `lastCheckedTail`，不再被头部缺口补全压制。
    if (maxCached <= end) {
      const recentlyChecked =
        Date.now() - (lastCheckedTail.get(cacheKey) ?? 0) < RECHECK_MS;
      // 同日复查（尾部无新日）且本请求已为头部回源：顺延一个窗口（R15 取数预算）；
      // 尾部有新日时不受影响——头不压制尾（CR-05）。
      const deferredByHead = maxCached === end && headFetchAttempted;
      if (recentlyChecked) {
        notes.push("增量复查窗口内（30 分钟），本次使用缓存");
      } else if (deferredByHead) {
        lastCheckedTail.set(cacheKey, Date.now());
        notes.push("本次已回源头部缺口，尾部同日复查顺延一个窗口");
      } else {
        try {
          const ds = await fetchDs(type, code, maxCached, end, interval);
          mayHaveWritten = true;
          fetched += await upsertCandles(type, code, ds.candles, ds.source, true);
          fetchedSource = fetchedSource || ds.source;
          lastCheckedTail.set(cacheKey, Date.now());
        } catch (e) {
          notes.push(`增量回源失败：${e instanceof Error ? e.message : "unknown"}`);
          lastCheckedTail.set(cacheKey, Date.now()); // 失败也进入窗口，避免连续重试
        }
      }
    }
  }

  // P1-3（2026-12-17）：只有调用过 upsertCandles 才可能改写缓存；暖缓存无写入时
  // 直接复用开头的 cached，省掉同条件 findMany（upsert 抛错也保守重查）。
  const rows = mayHaveWritten
    ? await prisma.klineDaily.findMany({
        where: {
          type,
          code,
          date: { gte: dayStart(start), lte: dayStart(end) },
        },
        orderBy: { date: "asc" },
      })
    : cached;

  const candleList = rows.map((r) => ({
    date: r.date.toISOString().slice(0, 10),
    open: r.open,
    high: r.high,
    low: r.low,
    close: r.close,
    volume: r.volume,
  }));

  // CR9-42：判据提为 isFlatOhlcSeries，语义与原来的 `length>0 && every(四值相等)`
  // 逐字等价（日线路径行为不变），只是让分钟路径共用同一条规则。
  const flat = isFlatOhlcSeries(candleList);

  return {
    type,
    code,
    interval: "1d",
    valueOnly: flat,
    flatOhlc: flat,
    source: rows.length > 0 ? (fetchedSource || rows[rows.length - 1].source) : "cache",
    candles: candleList,
    // P5：阶段划分随响应返回（vendor_adapter 研报与详情页归因同源）
    phases:
      interval === "1d" && candleList.length >= 2
        ? detectPhases(
            candleList.map((c) => ({ ...c, volume: c.volume ?? 0 })),
          )
        : [],
    cachedDays: Math.max(0, rows.length - fetched),
    fetchedDays: fetched,
    note: notes.length > 0 ? notes.join("；") : null,
  };
}

// ---------------------------------------------------------------------------
// P1-1 详情页 fresh 取数层（2026-12-17 拍板，见 docs/OPTIMIZATION-PLAN.md §3.1）
// - 只给详情页与内部 `/api/kline?fresh=1`；默认 getKlineRange 语义不动。
// - end >= today 时每次强制从缓存末日（含同日）回源到 end，超时上限 FRESH_WAIT_MS。
// - 失败/超时写独立短退避（FRESH_BACKOFF_MS），不写 lastFailed。
// - 同范围并发请求用 globalThis 上的单飞表合并，settle 即删。
// ---------------------------------------------------------------------------

type CachedKlineRow = {
  date: Date;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number | null;
  source: string;
};

type FreshWindow = {
  rows: CachedKlineRow[];
  fetched: number;
  fetchedSource: string;
  notes: string[];
  wrote: boolean;
  refreshOk: boolean;
};

export type FreshKlineSnapshot = {
  kline: KlineResult;
  peCandles: Candle[];
};

async function queryCachedRows(
  type: string,
  code: string,
  start: string,
  end: string,
): Promise<CachedKlineRow[]> {
  return prisma.klineDaily.findMany({
    where: {
      type,
      code,
      date: { gte: dayStart(start), lte: dayStart(end) },
    },
    orderBy: { date: "asc" },
  });
}

function rowsToCandles(rows: CachedKlineRow[]): Candle[] {
  return rows.map((r) => ({
    date: r.date.toISOString().slice(0, 10),
    open: r.open,
    high: r.high,
    low: r.low,
    close: r.close,
    volume: r.volume,
  }));
}

function buildFreshResult(
  type: string,
  code: string,
  rows: CachedKlineRow[],
  fetched: number,
  fetchedSource: string,
  notes: string[],
  counts?: { cachedDays: number; fetchedDays: number },
): KlineResult {
  const candleList = rowsToCandles(rows);
  const flat = isFlatOhlcSeries(candleList);
  return {
    type,
    code,
    interval: "1d",
    valueOnly: flat,
    flatOhlc: flat,
    source: rows.length > 0 ? (fetchedSource || rows[rows.length - 1].source) : "cache",
    candles: candleList,
    phases:
      candleList.length >= 2
        ? detectPhases(candleList.map((c) => ({ ...c, volume: c.volume ?? 0 })))
        : [],
    cachedDays: counts ? counts.cachedDays : Math.max(0, rows.length - fetched),
    fetchedDays: counts ? counts.fetchedDays : fetched,
    note: notes.length > 0 ? notes.join("；") : null,
  };
}

function sliceCachedRows(
  rows: CachedKlineRow[],
  start: string,
  end: string,
): CachedKlineRow[] {
  return rows.filter((r) => {
    const d = r.date.toISOString().slice(0, 10);
    return d >= start && d <= end;
  });
}

function freshFailReason(e: unknown): "超时" | "失败" {
  const msg = e instanceof Error ? `${e.name} ${e.message}` : String(e);
  return /timeout|超时|AbortError/i.test(msg) ? "超时" : "失败";
}

function freshBackoffHit(key: string): FreshBackoffEntry | null {
  const entry = freshBackoff.get(key);
  if (!entry) return null;
  return Date.now() - entry.at < FRESH_BACKOFF_MS ? entry : null;
}

function freshSingleFlight<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const existing = freshInflight.get(key);
  if (existing) return existing as Promise<T>;
  const p = fn().finally(() => {
    freshInflight.delete(key);
  });
  freshInflight.set(key, p);
  return p;
}

async function loadFreshWindow(
  type: string,
  code: string,
  start: string,
  end: string,
  leg: string,
  initialCached?: CachedKlineRow[],
): Promise<FreshWindow> {
  const forceTail = end >= todayIso();
  const cached = initialCached ?? (await queryCachedRows(type, code, start, end));
  const cacheKey = `${type}:${code}`;
  const tailKey = `${type}:${code}:${leg}`;
  const headKey = `${type}:${code}:${leg}:head`;
  const notes: string[] = [];
  let fetched = 0;
  let fetchedSource = "";
  let wrote = false;
  let refreshOk = false;

  if (cached.length === 0) {
    const backoff = freshBackoffHit(tailKey);
    if (backoff) {
      notes.push(`刷新${backoff.reason}（无缓存，短暂退避中）`);
      return { rows: [], fetched: 0, fetchedSource: "", notes, wrote: false, refreshOk: false };
    }
    try {
      const ds = await fetchDs(type, code, start, end, "1d", FRESH_WAIT_MS);
      const candles = ds.candles ?? [];
      if (candles.length === 0) {
        freshBackoff.set(tailKey, { at: Date.now(), reason: "空数据" });
        notes.push(`上游返回空数据${ds.source ? `（源：${ds.source}）` : ""}`);
        return { rows: [], fetched: 0, fetchedSource: "", notes, wrote: false, refreshOk: false };
      }
      wrote = true;
      fetched = await upsertCandles(type, code, candles, ds.source);
      fetchedSource = ds.source;
      const now = Date.now();
      lastChecked.set(cacheKey, now);
      lastCheckedTail.set(cacheKey, now);
      freshBackoff.delete(tailKey);
      refreshOk = true;
    } catch (e) {
      const reason = freshFailReason(e);
      freshBackoff.set(tailKey, { at: Date.now(), reason });
      notes.push(`刷新${reason}：${e instanceof Error ? e.message : "unknown"}`);
      if (!wrote) {
        return { rows: [], fetched: 0, fetchedSource: "", notes, wrote: false, refreshOk: false };
      }
    }
    const rows = wrote ? await queryCachedRows(type, code, start, end) : [];
    return { rows, fetched, fetchedSource, notes, wrote, refreshOk };
  }

  // 头部缺口：仍走原 30 分钟头补窗口，不强制每次刷新；空响应按「没有更早交易日」处理，不写失败。
  const minCached = cached[0].date.toISOString().slice(0, 10);
  const maxCached = cached[cached.length - 1].date.toISOString().slice(0, 10);
  if (minCached > start) {
    const recentlyChecked = Date.now() - (lastChecked.get(cacheKey) ?? 0) < RECHECK_MS;
    if (recentlyChecked) {
      notes.push("历史区间回源近期已复查（限流/故障），窗口期内跳过补齐");
    } else {
      const headBackoff = freshBackoffHit(headKey);
      if (headBackoff) {
        notes.push(`历史区间刷新${headBackoff.reason}（短暂退避中）`);
      } else {
        try {
          const ds = await fetchDs(type, code, start, isoAddDays(minCached, -1), "1d", FRESH_WAIT_MS);
          const candles = ds.candles ?? [];
          if (candles.length === 0) {
            lastChecked.set(cacheKey, Date.now());
            notes.push("历史区间上游无更早交易日");
          } else {
            wrote = true;
            fetched += await upsertCandles(type, code, candles, ds.source);
            fetchedSource = ds.source;
            lastChecked.set(cacheKey, Date.now());
            freshBackoff.delete(headKey);
          }
        } catch (e) {
          const reason = freshFailReason(e);
          freshBackoff.set(headKey, { at: Date.now(), reason });
          notes.push(`历史区间刷新${reason}：${e instanceof Error ? e.message : "unknown"}`);
        }
      }
    }
  }

  // 尾部：end >= today 时每次强制刷新（含同日），历史自定义终点不强制。
  if (forceTail) {
    const backoff = freshBackoffHit(tailKey);
    if (backoff) {
      notes.push(`刷新${backoff.reason}（数据截至 ${maxCached}，短暂退避中）`);
    } else {
      try {
        const ds = await fetchDs(type, code, maxCached, end, "1d", FRESH_WAIT_MS);
        const candles = ds.candles ?? [];
        if (candles.length === 0) {
          lastCheckedTail.set(cacheKey, Date.now());
          freshBackoff.delete(tailKey);
          refreshOk = true;
          notes.push(`上游无新增数据（数据截至 ${maxCached}）`);
        } else {
          const maxFetched = candles.reduce(
            (m, c) => (c.date > m ? c.date : m),
            "",
          );
          if (maxFetched < maxCached) {
            // 陈旧响应不得覆盖更新缓存（例如上游回退到旧快照）。
            freshBackoff.set(tailKey, { at: Date.now(), reason: "陈旧" });
            notes.push(
              `上游返回陈旧数据（截至 ${maxFetched}），已保留缓存（数据截至 ${maxCached}）`,
            );
          } else {
            wrote = true;
            fetched += await upsertCandles(type, code, candles, ds.source, true);
            fetchedSource = fetchedSource || ds.source;
            lastCheckedTail.set(cacheKey, Date.now());
            freshBackoff.delete(tailKey);
            refreshOk = true;
          }
        }
      } catch (e) {
        const reason = freshFailReason(e);
        freshBackoff.set(tailKey, { at: Date.now(), reason });
        notes.push(`刷新${reason}（数据截至 ${maxCached}）`);
      }
    }
  }

  const rows = wrote ? await queryCachedRows(type, code, start, end) : cached;
  return { rows, fetched, fetchedSource, notes, wrote, refreshOk };
}

function loadFreshWindowSingleFlight(
  type: string,
  code: string,
  start: string,
  end: string,
  leg: string,
  initialCached?: CachedKlineRow[],
): Promise<FreshWindow> {
  const key = `${type}:${code}:${leg}:${start}:${end}`;
  return freshSingleFlight(key, () =>
    loadFreshWindow(type, code, start, end, leg, initialCached),
  );
}

/** 详情页/内部 fresh 取数：end >= today 时强制尾刷新，超时/失败回退缓存并写短退避。 */
export async function getFreshKlineRange(
  type: string,
  code: string,
  start: string,
  end: string,
  interval = "1d",
): Promise<KlineResult> {
  if (interval !== "1d" || end < todayIso()) {
    // 分钟透传与历史自定义区间保持默认路径（历史终点不强制每次重刷）。
    return getKlineRange(type, code, start, end, interval);
  }
  const win = await loadFreshWindowSingleFlight(type, code, start, end, "narrow");
  return buildFreshResult(type, code, win.rows, win.fetched, win.fetchedSource, win.notes);
}

/**
 * stock 详情页快照：图表窗口 + PE 宽窗口共用一次取数。
 * - 暖缓存（图表窗口有缓存）：只发 1 发宽刷新，图表切片与 PE 共用宽快照。
 * - 冷缓存：宽与窄并行（2 发）；宽成功则图表/PE 都用宽快照，宽失败/超时用窄结果出图、PE 为空。
 * - 两者都失败：显式空态。
 */
export async function getFreshKlineSnapshot(
  type: string,
  code: string,
  start: string,
  end: string,
  peStart: string,
  peEnd: string,
): Promise<FreshKlineSnapshot> {
  const wideCached = await queryCachedRows(type, code, peStart, peEnd);
  const chartHasCache = wideCached.some((r) => {
    const d = r.date.toISOString().slice(0, 10);
    return d >= start && d <= end;
  });

  const wideP = loadFreshWindowSingleFlight(type, code, peStart, peEnd, "wide", wideCached);

  if (chartHasCache) {
    const wide = await wideP;
    const sliced = sliceCachedRows(wide.rows, start, end);
    if (sliced.length > 0) {
      return {
        kline: buildFreshResult(type, code, sliced, 0, wide.fetchedSource, wide.notes, {
          cachedDays: 0,
          fetchedDays: 0,
        }),
        peCandles: rowsToCandles(wide.rows),
      };
    }
    const narrow = await loadFreshWindowSingleFlight(type, code, start, end, "narrow");
    return {
      kline: buildFreshResult(type, code, narrow.rows, narrow.fetched, narrow.fetchedSource, narrow.notes),
      peCandles: [],
    };
  }

  const narrowP = loadFreshWindowSingleFlight(type, code, start, end, "narrow");
  const [wideRes, narrowRes] = await Promise.allSettled([wideP, narrowP]);
  const wide = wideRes.status === "fulfilled" ? wideRes.value : null;
  const narrow = narrowRes.status === "fulfilled" ? narrowRes.value : null;

  if (wide && wide.rows.length > 0) {
    const sliced = sliceCachedRows(wide.rows, start, end);
    if (sliced.length > 0) {
      return {
        kline: buildFreshResult(type, code, sliced, 0, wide.fetchedSource, wide.notes, {
          cachedDays: 0,
          fetchedDays: 0,
        }),
        peCandles: rowsToCandles(wide.rows),
      };
    }
  }
  if (narrow && narrow.rows.length > 0) {
    return {
      kline: buildFreshResult(type, code, narrow.rows, narrow.fetched, narrow.fetchedSource, narrow.notes),
      peCandles: [],
    };
  }
  const notes = [...(narrow?.notes ?? []), ...(wide?.notes ?? [])];
  return {
    kline: buildFreshResult(type, code, [], 0, "", notes),
    peCandles: [],
  };
}
