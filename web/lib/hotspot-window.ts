// 热点滚动窗口与展示排序（纯函数：客户端/服务端共用，不依赖 Prisma）。
import type { DigestRow } from "./hotspots";
import { beijingToday } from "./time";

export const HOTSPOT_WINDOW_DAYS = 7;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidIsoDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toISOString().slice(0, 10) === value;
}

/** 对 YYYY-MM-DD 做自然日加减（UTC 日历运算，不受宿主时区影响）。 */
export function shiftIsoDate(iso: string, deltaDays: number): string {
  if (!isValidIsoDate(iso)) return iso;
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d) + deltaDays * 86_400_000).toISOString().slice(0, 10);
}

/** 日期是否落在 [today-(days-1), today]（含两端，未来日期排除）。 */
export function isHotspotInWindow(
  date: string,
  today: string = beijingToday(),
  days: number = HOTSPOT_WINDOW_DAYS,
): boolean {
  if (!isValidIsoDate(date) || !isValidIsoDate(today)) return false;
  const span = Math.max(1, Math.trunc(days));
  const start = shiftIsoDate(today, -(span - 1));
  return date >= start && date <= today;
}

type TimedRow = Pick<DigestRow, "publishedAt" | "createdAt" | "id">;

function timeValue(iso: string | null | undefined): number {
  if (!iso) return Number.NEGATIVE_INFINITY;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? Number.NEGATIVE_INFINITY : t;
}

/** 消息时间倒序（无效/缺失排后）；同时间按汇总时间倒序，再按 id 倒序稳定。 */
export function compareHotspotMessageTime(a: TimedRow, b: TimedRow): number {
  const at = timeValue(a.publishedAt);
  const bt = timeValue(b.publishedAt);
  if (at !== bt) return bt - at;
  const ac = timeValue(a.createdAt);
  const bc = timeValue(b.createdAt);
  if (ac !== bc) return bc - ac;
  return b.id.localeCompare(a.id);
}

function compareByDateThenMessage(a: DigestRow, b: DigestRow): number {
  if (a.date !== b.date) return b.date.localeCompare(a.date);
  return compareHotspotMessageTime(a, b);
}

/** 按 id 合并（新行覆盖同 id 旧行），只保留窗口内日期并排序。 */
export function mergeHotspotRows(
  prev: DigestRow[],
  incoming: DigestRow[],
  opts: { today?: string; days?: number } = {},
): DigestRow[] {
  const today = opts.today ?? beijingToday();
  const days = opts.days ?? HOTSPOT_WINDOW_DAYS;
  const byId = new Map<string, DigestRow>();
  for (const row of prev) byId.set(row.id, row);
  for (const row of incoming) byId.set(row.id, row);
  return [...byId.values()]
    .filter((row) => isHotspotInWindow(row.date, today, days))
    .sort(compareByDateThenMessage);
}

/** 按 digest 日期倒序分组，组内按消息时间倒序。 */
export function groupHotspotRows(rows: DigestRow[]): { date: string; rows: DigestRow[] }[] {
  const groups: { date: string; rows: DigestRow[] }[] = [];
  const sorted = [...rows].sort(compareByDateThenMessage);
  for (const row of sorted) {
    const last = groups[groups.length - 1];
    if (last && last.date === row.date) last.rows.push(row);
    else groups.push({ date: row.date, rows: [row] });
  }
  return groups;
}
