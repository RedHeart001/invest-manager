// 「这一类数据是什么时候动的」——一个判据、两个用途
//
// 用途一（#23 当日幂等闸门，主人 2026-10-02 拍板"两道叠加"）：
//   同一台机上的任何东西（定时／手动／重启补跑／我自己的探针）随时能再触发一轮
//   30–40 分钟的取数并烧掉东财额度，而 data-service 的 `lastDate` 是**内存态** ⇒
//   过了 02:00 之后每重启一次 ds 就会再补跑一整轮（10-01 为跑门禁重启五次就是这形态）。
//   内存那条继续管"同进程内当天只试一次（含失败轮）"，本文件这条管"当天成功过 ⇒
//   连重启也不再重复"——**叠加而不是替换**，所以 CR9-28「失败轮不自动重试」那两条
//   被测试钉住的既有取舍一个字都不用改判。
//
// 用途二（#22(b) 快照新鲜度 ＋ #25 stock 主数据陈旧 ＋ CR9-57 的价格缺口，同一条判据、
//   同一处文案）：有问题才说话，正常态一行字都不出。
//
// 为什么看这两列时刻（`Product`）——第三条判据要多看一列 `lastPrice`，理由写在 `Freshness.maxPrice` 上：
//   · `updatedAt`＝Prisma 的 `@updatedAt`，只被 list 阶段的**整表删旧插新**推动
//     ⇒ 它是"主数据什么时候换过"的唯一痕迹；
//   · `snapshotAt`＝刷新腿（`/api/market/refresh`）整批写入的收尾时刻，raw SQL 刻意
//     **不碰** `updatedAt`（否则"主数据变更"与"快照变更"两种语义会混进同一列，
//     而 10-01 那轮的逐类归因正是靠 `max(updatedAt)` 反推出来的）。
//   ⇒ 两列各管一条腿，闸门与陈旧说明才分得清"哪条腿今天动过"。

import { prisma } from "./prisma";
import { type SyncAttempt, retryNote, todayDegradedNote, todayFailure } from "./sync-state";
import { beijingDateOf, beijingToday } from "./time";

/** 分类浏览有 tab 的类型（见 `app/search/search-client.tsx` 的 `TABS`，两处要一起动）。
 *  陈旧说明只报这几类——判据是"有没有入口"，不是"有没有主数据"：给一个没有 tab 的类型
 *  报一句，等于把人引向一个不存在的界面（`us` 在 10-04～10-07 之间就是这一档）。
 *  ⚠️ 这条名单**不要求该类有数据**：`hk` 已在 tab 里而库里 0 行——`freshnessOfTypes` 的
 *  `groupBy` 给不出这一行，`staleNotes` 里那句 `if (!row) continue`（现 :121）因此一个字的
 *  说明都不出；`:60` 的注释记着同一件事。这是既有设计，不是漏报。 */
export const BROWSE_TYPES = ["stock", "fund", "bond", "crypto", "hk", "us"] as const;

export type Freshness = {
  type: string;
  listAt: Date | null;
  snapAt: Date | null;
  /** 该类**有没有一个价格**（`MAX(lastPrice)`）。不能拿 `snapshotAt` 代替它——
   *  crypto 的 250 行在库里就是"有价而 `snapshotAt` 为 null"（09-27 由当时的列表阶段
   *  直接把价写进 `lastPrice`，而 `snapshotAt` 这列是刀 1 之后才加的）。
   *  ⇒ 两列要一起看，否则那一类会被误报成 `pending`（"价格暂时还没有"，CR9-57）。 */
  maxPrice: number | null;
};

/** #22(b) 乙：同一次 `groupBy` 顺带取到的**分母与分子**（零额外查询）。
 *  拆成独立类型而不是塞进 `Freshness`，是因为 `staleNotes` 那三条规则不读它们，
 *  而既有 12 枚用例的输入对象也不该因为我加了一维就被迫改形。 */
export type FreshnessRow = Freshness & {
  /** 该类行数（＝"覆盖 N/M"的 M） */
  total: number;
  /** 该类有快照的行数（＝N） */
  snapCount: number;
};

/** 逐类的新鲜度面（一次 `groupBy` 取齐三列，比多次全表扫省一半以上） */
export async function freshnessOfTypes(where: { type?: string } = {}): Promise<FreshnessRow[]> {
  const rows = await prisma.product.groupBy({
    by: ["type"],
    where,
    _max: { updatedAt: true, snapshotAt: true, lastPrice: true },
    _count: { _all: true, snapshotAt: true },
  });
  return rows.map((r) => ({
    type: r.type,
    listAt: r._max.updatedAt ?? null,
    snapAt: r._max.snapshotAt ?? null,
    maxPrice: r._max.lastPrice ?? null,
    total: r._count._all,
    snapCount: r._count.snapshotAt ?? 0,
  }));
}

/** 某类**今日**（北京日界）已成功落过列表 ⇒ 返回那个时刻；否则 null。
 *
 * `updatedAt DATETIME NOT NULL` ⇒ 只要该类有行就能取到最大值；空表（如 hk 列表未到货）
 * 走不到这条判据——"0 行"在页面上表现为该类无内容，不需要一句陈旧说明。
 */
export async function listSyncedToday(type: string): Promise<Date | null> {
  const row = await prisma.product.findFirst({
    where: { type },
    orderBy: { updatedAt: "desc" },
    select: { updatedAt: true },
  });
  return row && beijingDateOf(row.updatedAt) === beijingToday() ? row.updatedAt : null;
}

/** 某类**今日**（北京日界）刷过快照 ⇒ 返回那个时刻；否则 null。
 *  这是贵的那条腿（10-01 实测 fund 的 280 个净值批次单独 ≈1,700s）真正的重复触发风险点。 */
export async function snapshotRefreshedToday(type: string): Promise<Date | null> {
  const row = await prisma.product.findFirst({
    where: { type },
    orderBy: { snapshotAt: "desc" },
    select: { snapshotAt: true },
  });
  return row?.snapshotAt && beijingDateOf(row.snapshotAt) === beijingToday()
    ? row.snapshotAt
    : null;
}

export type StaleNote = {
  type: string;
  /** W4 起从三档扩到六档：`failed`／`degraded`／`unavailable` 是**今日同步结果**这一侧
   *  （判据来自 `sync-state.json`），前三档仍是"库里有多旧"那一侧。两侧合起来才是方案要的
   *  四态（fresh 不出字），见下方 `staleNotes` 的说明。 */
  kind: "list" | "snapshot" | "pending" | "failed" | "degraded" | "unavailable";
  /** 这一档的判据日（YYYY-MM-DD）：陈旧三档＝那一列的日子；`failed`／`unavailable`＝
   *  **最近一次成功的名单日**（拿不到时为空串，由文案说"没有"而不是编一个日子）。 */
  since: string;
  /** `failed`／`unavailable` 专用：这份"最近可用数据"的**快照日**（取不到就缺省）。
   *  方案要求 stale 档必须同时说得出"数据时间"，只给名单日是不够的——名单和价格是两条腿。 */
  dataAt?: string;
  /** `failed`／`unavailable` 专用：失败原因（已脱敏、已截断的一句话） */
  reason?: string;
  /** `failed` 专用：补试安排的一句话（来自 `sync-state.json` 的 `retry` 计划） */
  retry?: string;
};

/** 昨日（北京日界）——**给 1 天宽限**：休市日与"服务停了一晚"都不该报陈旧，
 *  否则 10-02 这种国庆休市日会天天出字，那句话就失去判别力了。 */
function previousDay(day: string): string {
  return new Date(new Date(`${day}T00:00:00Z`).getTime() - 86_400_000).toISOString().slice(0, 10);
}

/** 陈旧／缺口说明（纯函数，便于把日界与"正常态不出字"都钉成断言）
 *
 * 两条来源合起来才是方案要的四态（`fresh` 一律不出字）：
 *
 * **甲、今日同步结果这一侧**（`attempt`＝Web 读到的 DS `sync-state.json`，W4 新增）：
 *  · 今日这一轮该类型**失败** ⇒ `failed`：立刻标'历史快照'，**不等超过一天**。
 *    这一档治的正是"昨天成功、今天 02:00 失败"——旧判据只看库里有多旧，于是那一整天
 *    页面都在把昨天的名单当今天的用，一句提示都没有（方案 §9 的分界：保留旧数据 ≠ 当最新）。
 *    库里连一行都没有 ⇒ `unavailable`（"暂无数据／获取失败"，不虚构）。
 *  · 今日取到了但**来源降级** ⇒ `degraded`：当日数据仍展示，只说清它降过级。
 *    它与 `failed` 必须分开：旧数据不一定降级，新数据也可能降级。
 *  · `skipped`（当日幂等闸门挡下）**不是失败**，也不产生说明——那说明这一类今天已经做完了。
 *  · 今日这一轮**还没跑**（盘上还是昨天那轮）⇒ 这一侧一个字都不出。夜里 00:30 打开页面时
 *    把昨天那轮的结果说成"今日失败"就是造假；而"数据确实老了"由下面乙那一侧照旧说。
 *
 * **乙、库内新鲜度这一侧**（原有三档，一条都不改判），**同一类只报一条**
 * （优先级 `failed` ＞ `degraded` ＞ `list` ＞ `pending` ＞ `snapshot`）：
 *  · `listAt` 早于昨日 ⇒ 「{类}名单有些日子没换了」——列表是主数据（名称/代码/币种）之源，
 *    它旧了会连带 CR8-8 那类"按库内权威名判退市"的前提一起变旧（#25 的牵动项）。
 *  · 该类**一个价都没有**（`snapshotAt` 与 `lastPrice` 双双为 null）⇒ 「{类}的价格暂时还没有」。
 *    这一档是 CR9-57（主人 10-03 拍板"那句要上屏"）补进来的：刀 3 拆腿后列表阶段会把
 *    新行价格写成 null（`sync.test.ts` 钉着那个窗口），刷新腿还没跑到之前用户看到的
 *    就是**一整列空白＋一句话都没有**——10-03 实测那个形态挂了约 20 小时。
 *    它**不是陈旧**，所以措辞不许用"未更新"；它也不许承诺"正在刷新"（刷新腿可能整晚
 *    没跑，那是第二种谎）⇒ 只锚在两个用户能自己核对的事实上：名单什么时候换的、
 *    这一列现在是空的。判据要 `snapshotAt` 与 `lastPrice` 两列一起看，理由见 `Freshness.maxPrice`。
 *  · `snapAt` 早于昨日 ⇒ 「{类}价格有些日子没刷新了」。
 *
 * ⚠️ 上面的「」只是**这一句在说什么**的记号，不是屏上字面：屏上的话住在
 * `app/search/search-client.tsx` 的 `STALE_PHRASE`（主人 10-04 定"柔和一档"后已改写，
 * 全仓没有一条断言钉住文案 ⇒ 改文案不会红，但也别把这里的引用当字面）。
 *
 * **本函数不截断**：条数上限属于渲染层（CR8-1「一批最多两条」），归 `browse.ts` 与前端，
 * 因为它们要一并说出"还有几条"。在这里 `slice(0,2)` 会把第三类**静默丢掉**——
 * 10-02 的活体探针正好撞上：stock／bond／crypto 三类同日陈旧，屏上只剩两条，
 * 被藏掉的那一条恰恰是这句话要防的那种"看不见的降级"（R16）。
 */
export function staleNotes(
  rows: Freshness[],
  today: string = beijingToday(),
  attempt: SyncAttempt | null = null,
  scope: readonly string[] = BROWSE_TYPES,
): StaleNote[] {
  const cutoff = previousDay(today);
  const notes: StaleNote[] = [];
  // CR10-55：`scope` 是"这一屏该说哪几类"，不是"哪几类库里存在数据"。
  // 单类页只查了本类的 freshness 行；若这里仍遍历全部 BROWSE_TYPES，别的类今日失败时
  // `!row` 会把"本页没查它"误判成"库里从未有过数据"，屏上凭空多出一条他类的 unavailable。
  // 输出顺序仍由 tab 名单决定；名单外的类型一律不报（与 CR9-75 同一道圈）。
  for (const type of BROWSE_TYPES.filter((t) => scope.includes(t))) {
    const row = rows.find((r) => r.type === type);
    const failure = attempt ? todayFailure(attempt, type, today) : null;
    // ① 今日这一轮失败了：不等超过一天，立刻把"这是最近可用数据"说出来。
    if (failure) {
      const listDay = row?.listAt ? beijingDateOf(row.listAt) : "";
      if (!row) {
        // 库里连一行都没有 ⇒ 从未取得过有效数据（不是"旧"，是"没有"）
        notes.push({
          type,
          kind: "unavailable",
          since: "",
          reason: failure.error,
          ...(attempt?.retry ? { retry: retryText(attempt, type, today) } : {}),
        });
        continue;
      }
      notes.push({
        type,
        kind: "failed",
        since: listDay,
        ...(row.snapAt ? { dataAt: beijingDateOf(row.snapAt) } : {}),
        reason: failure.error,
        ...(attempt?.retry ? { retry: retryText(attempt, type, today) } : {}),
      });
      continue;
    }
    // ② 今日取到了但来源降级：当日数据照常展示，只说清它降过级。
    const degraded = attempt ? todayDegradedNote(attempt, type, today) : null;
    if (degraded) {
      if (row) {
        notes.push({ type, kind: "degraded", since: today, reason: degraded });
      } else {
        // 取到了但库里一行都没落（例如缩水闸把这次写入挡掉了）⇒ 别把"今日已更新"说出口，
        // 那是第一种谎；按"没有数据"报，原因照实带上降级那句。
        notes.push({ type, kind: "unavailable", since: "", reason: degraded });
      }
      continue;
    }
    if (!row) continue;
    if (row.listAt && beijingDateOf(row.listAt) < cutoff) {
      notes.push({ type, kind: "list", since: beijingDateOf(row.listAt) });
    } else if (row.listAt && !row.snapAt && row.maxPrice === null) {
      notes.push({ type, kind: "pending", since: beijingDateOf(row.listAt) });
    } else if (row.snapAt && beijingDateOf(row.snapAt) < cutoff) {
      notes.push({ type, kind: "snapshot", since: beijingDateOf(row.snapAt) });
    }
  }
  return notes;
}

/** 补试那一句只在**这一类**属于本次补试范围时才说（否则会让人以为别的类也被重试了）。 */
function retryText(attempt: SyncAttempt, type: string, today: string): string | undefined {
  const plan = attempt.retry;
  if (!plan || !(plan.types ?? []).includes(type)) return undefined;
  return retryNote(plan, today) ?? undefined;
}


/** #22(b) 乙＝「快照截至 X（覆盖 N/M）」的数据层出口（机器可读位；屏上那句住在
 *  `app/search/search-client.tsx`，与 `STALE_PHRASE` 同一层——文案归主人定）。
 *
 * 三条判据都是"不许谎报"那一族：
 *  · 总行数 0（hk 在库里根本没有那一类）⇒ **返回 null**，不许写成 `0/0`；
 *  · 有行但**一行快照都没有** ⇒ `asOf` 留 null，只报覆盖、不报一个不存在的时刻；
 *  · `asOf` 取的是各类 `snapshotAt` 的**最大值**（"这批数里最近的那一次落快照"），
 *    不是"最早"——报最早会把 10-15 说成 10-09 那种更旧的形态，反向误导。 */
export type SnapshotBadgeType = {
  type: string;
  /** 该类行数；库里连一行都没有时＝0 */
  total: number;
  snapCount: number;
  snapAt: Date | null;
  /** B3＝「有 tab 入口，但这一类压根不在分母里」那一档。`groupBy` 给不出这种类，
   *  所以它只能由**范围名单**补出来：少了这一位，`hk` 那种缺席会在 `covered/total` 的
   *  求和里静默消失，读的人只能看见"30,172／35,151"而不知道六类里有一类是零。 */
  absent: boolean;
};

export type SnapshotBadge = {
  asOf: Date | null;
  covered: number;
  total: number;
  byType: SnapshotBadgeType[];
};

/** B3 的出口：`snapshotBadge` 除求和外再逐类带一份，机器可读位（**不上屏**——屏上那句
 *  「覆盖 N／M」此刻已说实话，主人 10-17 已定稿＝一字不改）。
 *  `scope` 缺省＝`rows` 里出现的类型，所以不传名单时不会凭空造出缺席行。 */
export function snapshotBadge(
  rows: FreshnessRow[],
  scope: readonly string[] = rows.map((r) => r.type),
): SnapshotBadge | null {
  const total = rows.reduce((a, r) => a + (r.total ?? 0), 0);
  if (total === 0) return null;
  const covered = rows.reduce((a, r) => a + (r.snapCount ?? 0), 0);
  const times = rows.map((r) => r.snapAt).filter((d): d is Date => !!d).map((d) => d.getTime());
  const byType: SnapshotBadgeType[] = scope.map((type) => {
    const r = rows.find((x) => x.type === type);
    const rowCount = r?.total ?? 0;
    return {
      type,
      total: rowCount,
      snapCount: r?.snapCount ?? 0,
      snapAt: r?.snapAt ?? null,
      absent: rowCount === 0,
    };
  });
  return { asOf: times.length ? new Date(Math.max(...times)) : null, covered, total, byType };
}
