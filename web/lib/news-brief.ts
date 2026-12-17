// R23 / B5：共享简报生成、证据回链与预算账本。
//
// 关键边界（docs/AI-ENHANCEMENTS.md §5.3–5.5）：
// - Web 是唯一业务库写方；data-service 只回调事件投影与“请生成简报”；
// - 多个订阅命中同一文章只保存一份 NewsItem，只做一次共享摘要；
// - 无新增事件不调用 LLM；每窗口 ≤2 次、每日 ≤4 次；
// - 每批 ≤5 个订阅、≤60 条事件、每订阅 ≤20 条；
// - 证据 ID 必须属于本次输入集合，未知 ID 整条拒绝并降级为客观摘录；
// - 简报幂等键是 (subscriptionId, windowEnd)，重放不重复生成。

import { chatJsonWithUsage } from "./llm";
import { prisma } from "./prisma";
import { broadcast } from "./sse";
import {
  NEWS_BUDGET,
  descendantSlugs,
  isControlledTag,
  matchesSubscription,
  tagBySlug,
} from "./news-tags";

const BJ_OFFSET = 8 * 60 * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;
const WINDOW_MS = 12 * 60 * 60 * 1000;

export type BriefChatFn = (system: string, user: string, timeoutMs?: number) => Promise<unknown>;

type SubTag = { slug: string; name: string; category: string };
type SubRow = { id: string; name: string; tags: { tag: SubTag }[] };
type EventTag = { slug: string; name: string };
type EventRow = {
  id: string;
  title: string;
  summary: string;
  source: string;
  publishedAt: Date | null;
  lastSeenAt: Date;
  tags: { tag: EventTag }[];
};

export type BriefOptions = {
  now?: Date;
  windowEnd?: Date;
  trigger?: string;
  chat?: BriefChatFn;
};

export type BriefDigest = {
  subscriptionId: string;
  subscriptionName: string;
  digestId: string;
  summary: string;
  evidenceIds: string[];
  degraded: boolean;
  note: string | null;
};

export type BriefResult = {
  status: "done" | "skipped" | "failed";
  taskKey: string;
  windowStart: string;
  windowEnd: string;
  eventCount: number;
  subscriptionCount: number;
  generatedCount: number;
  skippedCount: number;
  llmCalls: number;
  budgetReason: string | null;
  error: string | null;
  digests: BriefDigest[];
};

/** 北京时间当日 00:00（用于每日预算账本）。 */
export function startOfBeijingDay(now: Date): Date {
  const shifted = new Date(now.getTime() + BJ_OFFSET);
  const y = shifted.getUTCFullYear();
  const m = shifted.getUTCMonth();
  const d = shifted.getUTCDate();
  return new Date(Date.UTC(y, m, d, 0, 0, 0, 0) - BJ_OFFSET);
}

/**
 * 简报窗口：显式传入时直接用（调度器给 08:30／16:30）；
 * 手动触发按 30 分钟取整，避免同一分钟内重试生成不同幂等键。
 */
export function briefWindow(now: Date, explicitEnd?: Date): { start: Date; end: Date } {
  const end = explicitEnd
    ? new Date(explicitEnd)
    : new Date(Math.floor(now.getTime() / (30 * 60 * 1000)) * (30 * 60 * 1000));
  return { start: new Date(end.getTime() - WINDOW_MS), end };
}

export function briefTaskKey(windowEnd: Date): string {
  return `news-brief:${windowEnd.toISOString()}`;
}

function tagsOf(sub: SubRow): string[] {
  return [...new Set(sub.tags.map((t) => t.tag.slug).filter(isControlledTag))];
}

function eventTagSlugs(e: EventRow): string[] {
  return [...new Set(e.tags.map((t) => t.tag.slug).filter(isControlledTag))];
}

/** 同一类别 OR、跨类别 AND；产品类型不参与标题匹配。 */
export function subscriptionMatchesEvents(sub: SubRow, events: EventRow[]): EventRow[] {
  const selected = tagsOf(sub);
  if (selected.length === 0) return [];
  return events.filter((e) => matchesSubscription(selected, eventTagSlugs(e)));
}

async function eventsForSub(sub: SubRow, start: Date, upper: Date): Promise<EventRow[]> {
  const selected = tagsOf(sub).filter((s) => tagBySlug(s)?.category !== "product_type");
  if (selected.length === 0) return [];
  const expanded = [...new Set(selected.flatMap((s) => [s, ...descendantSlugs(s)]))];
  const rows = (await prisma.newsItem.findMany({
    where: {
      lastSeenAt: { gte: start, lte: upper },
      tags: { some: { tag: { slug: { in: expanded } } } },
    },
    include: { tags: { include: { tag: true } } },
    orderBy: { lastSeenAt: "desc" },
    take: NEWS_BUDGET.eventsPerDomain,
  })) as unknown as EventRow[];
  return subscriptionMatchesEvents(sub, rows);
}

/**
 * 事件查询的实际上界：**不得早于本轮落库时刻**。
 *
 * 简报是热点 pipeline 的最后一个阶段：DS 先 `POST /api/news/ingest`（Web 以
 * `lastSeenAt = new Date()` 落库），再 `POST /api/news/brief`。而窗口结束时刻
 * 由 DS 的 `_brief_window_end` 给出——定时轮固定 08:30／16:30、手动轮按 30 分钟
 * **向下取整**。于是同一轮的 `lastSeenAt` 系统性晚于 `windowEnd`：
 *
 * - 16:47 手动触发 ⇒ `windowEnd=16:30`，`lastSeenAt=16:47`（晚 17 分钟）；
 * - 08:30 定时轮跑完 pipeline 才落库 ⇒ `lastSeenAt≈08:31`（晚 1 分钟）。
 *
 * 若查询直接用 `lte: windowEnd`，本轮自己写入的事件永远被排除在外，每轮都落到
 * `no-new-events` 分支——简报不会产出，而运行账本会把这次假阴性记成"本窗口确实
 * 没有新增"。2026-12-11 装载后的真实链路一轮就复现了（25 条已入库、`eventCount=0`）。
 *
 * 上界取 `max(windowEnd, now)`：幂等键仍用 `windowEnd`（重放不漂移），
 * 但事件匹配覆盖本轮刚落库的记录。窗口起点不变。
 */
function eventsUpperBound(windowEnd: Date, now: Date): Date {
  return windowEnd.getTime() >= now.getTime() ? windowEnd : now;
}

function formatTime(d: Date | null): string {
  if (!d) return "时间未提供";
  return new Date(d.getTime() + BJ_OFFSET).toISOString().slice(0, 16).replace("T", " ") + "（北京时间）";
}

export function objectiveSummary(sub: SubRow, events: EventRow[], note?: string): string {
  const names = sub.tags.map((t) => t.tag.name).join("、");
  const lines = events
    .slice(0, 5)
    .map((e, i) => `${i + 1}. ${e.title}（${e.source}，${formatTime(e.publishedAt)}）`);
  return [
    `本期与「${names}」相关的新增资讯 ${events.length} 条：`,
    ...lines,
    note ? `说明：${note}` : "说明：模型摘要未生成，以上仅为客观摘录。",
  ].join("\n");
}

export type BriefPrompt = { system: string; user: string };

export function buildBriefPrompt(batch: { sub: SubRow; events: EventRow[] }[]): BriefPrompt {
  const system =
    "你是投资资讯简报助手。只输出合法 JSON，不要输出 Markdown。"
    + "每条结论必须引用输入事件 ID；不得虚构 ID、来源、时间或精确概率；"
    + "没有把握的内容写进缺口，不要编造趋势或买卖指令。";
  const payload = {
    task: "为每个订阅生成一段客观、可回链的资讯简报",
    outputSchema: {
      subscriptions: [
        {
          id: "订阅 ID",
          summary: "一句话本期变化",
          points: [{ text: "结论", evidenceIds: ["事件 ID"] }],
          gaps: ["缺失信息"],
        },
      ],
    },
    subscriptions: batch.map(({ sub, events }) => ({
      id: sub.id,
      name: sub.name,
      tags: sub.tags.map((t) => t.tag.name),
      events: events.map((e) => ({
        id: e.id,
        title: e.title,
        summary: e.summary.slice(0, 300),
        source: e.source,
        publishedAt: e.publishedAt?.toISOString() ?? null,
      })),
    })),
  };
  return { system, user: JSON.stringify(payload) };
}

type GeneratedSub = {
  id?: unknown;
  summary?: unknown;
  points?: unknown;
  gaps?: unknown;
};

export type ValidatedBrief =
  | { ok: true; summary: string; evidenceIds: string[]; gaps: string[] }
  | { ok: false; reason: string };

/**
 * 服务端校验模型输出：订阅必须存在；每条结论必须有非空 evidenceIds，
 * 且所有 ID 都在本次输入集合里；任一未知 ID 整条拒绝。
 */
export function validateGeneratedBrief(raw: unknown, allowedIds: Set<string>): ValidatedBrief {
  if (!raw || typeof raw !== "object") return { ok: false, reason: "模型输出不是对象" };
  const summary = String((raw as GeneratedSub).summary ?? "").trim();
  if (!summary) return { ok: false, reason: "缺少 summary" };
  if (summary.length > 2000) return { ok: false, reason: "summary 超长" };
  const points = (raw as GeneratedSub).points;
  if (!Array.isArray(points) || points.length === 0) return { ok: false, reason: "缺少可回链的结论" };
  const cited: string[] = [];
  const lines: string[] = [];
  for (const p of points.slice(0, 8)) {
    if (!p || typeof p !== "object") return { ok: false, reason: "结论格式非法" };
    const text = String((p as { text?: unknown }).text ?? "").trim();
    if (!text) return { ok: false, reason: "结论为空" };
    const ids = (p as { evidenceIds?: unknown }).evidenceIds;
    if (!Array.isArray(ids) || ids.length === 0) return { ok: false, reason: "结论缺少证据 ID" };
    const cleaned = [...new Set(ids.map((x) => String(x ?? "").trim()).filter(Boolean))];
    for (const id of cleaned) {
      if (!allowedIds.has(id)) return { ok: false, reason: `未知证据 ID：${id.slice(0, 60)}` };
    }
    cited.push(...cleaned);
    lines.push(`- ${text}（证据：${cleaned.join("、")}）`);
  }
  const gaps = Array.isArray((raw as GeneratedSub).gaps)
    ? ((raw as GeneratedSub).gaps as unknown[]).map((g) => String(g ?? "").trim()).filter(Boolean).slice(0, 5)
    : [];
  return {
    ok: true,
    summary: [summary, ...lines, ...(gaps.length ? [`缺口：${gaps.join("；")}`] : [])].join("\n"),
    evidenceIds: [...new Set(cited)],
    gaps,
  };
}

function pickGenerated(raw: unknown, subId: string): unknown {
  if (!raw || typeof raw !== "object") return null;
  const list = (raw as { subscriptions?: unknown }).subscriptions;
  if (!Array.isArray(list)) return null;
  return list.find((x) => x && typeof x === "object" && String((x as { id?: unknown }).id ?? "") === subId) ?? null;
}

type BatchItem = { sub: SubRow; events: EventRow[] };

const SUB_QUERY_CONCURRENCY = 4;

/** P2-1（2026-12-17）：有界并发查各订阅事件，结果按 subs 原下标回填以保持输出顺序。 */
async function eventsForSubs(subs: SubRow[], start: Date, upper: Date): Promise<EventRow[][]> {
  const results: EventRow[][] = new Array(subs.length);
  let next = 0;
  const worker = async () => {
    while (true) {
      const i = next;
      next += 1;
      if (i >= subs.length) return;
      results[i] = await eventsForSub(subs[i], start, upper);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(SUB_QUERY_CONCURRENCY, subs.length) }, () => worker()),
  );
  return results;
}

/**
 * P2-1（2026-12-17）：evidenceIds 去重后批量 createMany。
 * Prisma SQLite 不支持 skipDuplicates；若撞 P2002（已有链接/并发），回退逐条 create 并跳过唯一冲突。
 */
async function createEvidenceLinks(digestId: string, evidenceIds: string[]): Promise<void> {
  const ids = [...new Set(evidenceIds)];
  if (ids.length === 0) return;
  const rows = ids.map((newsItemId) => ({ ownerType: "digest", ownerId: digestId, newsItemId }));
  try {
    await prisma.evidenceLink.createMany({ data: rows });
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
    for (const row of rows) {
      try {
        await prisma.evidenceLink.create({ data: row });
      } catch (err) {
        if (!isUniqueViolation(err)) throw err;
      }
    }
  }
}

/**
 * 批4：LLM 用量累加器。只由**真实 LLM 调用**贡献。
 *
 * `unknown` 是「全有或全无」的闸：任一次真实调用没拿到 `usage`，本轮整列写 `null`，
 * 不写「部分和」。理由——第二批缺 usage 而第一批有时，累加出来的是**半个真相**，
 * 而偏小的数比「不知道」更危险（读的人会拿它核算成本）。
 */
type TokenTally = { input: number; output: number; calls: number; unknown: boolean };

/** 从 `chatJsonWithUsage` 的结果里取用量；路径写死一条，别处不再各自猜形状。 */
function tallyTokens(tally: TokenTally, r: unknown): void {
  const usage = (r as { usage?: { inputTokens?: unknown; outputTokens?: unknown } } | null)?.usage;
  const i = usage?.inputTokens;
  const o = usage?.outputTokens;
  if (typeof i === "number" && typeof o === "number") {
    tally.input += i;
    tally.output += o;
  } else {
    tally.unknown = true;
  }
}

type BatchOutcome = {
  calls: number;
  results: Map<string, { ok: true; summary: string; evidenceIds: string[] } | { ok: false; reason: string }>;
};

async function runBatch(
  batch: BatchItem[],
  chat: BriefChatFn,
  remainingCalls: number,
): Promise<BatchOutcome> {
  const allowed = new Map(batch.map((b) => [b.sub.id, new Set(b.events.map((e) => e.id))]));
  let lastRaw: unknown = null;
  let lastReason = "";
  let calls = 0;
  let unconfigured = false;
  // 每批最多 1 次主生成 + 1 次失败重试/补缺，受窗口总预算约束。
  for (let attempt = 0; attempt < 2 && calls < remainingCalls; attempt += 1) {
    calls += 1;
    try {
      const { system, user } = buildBriefPrompt(batch);
      lastRaw = await chat(system, user, 30_000);
      if (lastRaw == null) {
        lastReason = "LLM 未配置或返回空";
        unconfigured = true;
        break; // 未配置时不再重试，直接降级
      }
      break;
    } catch (e) {
      lastReason = e instanceof Error ? e.message : "LLM 调用失败";
    }
  }
  // 没配置 LLM 不是一次真实调用：不扣预算，也不让“回退摘要”看起来像花过钱。
  if (unconfigured) calls = 0;

  const results: BatchOutcome["results"] = new Map();
  for (const { sub } of batch) {
    const raw = pickGenerated(lastRaw, sub.id);
    const v = validateGeneratedBrief(raw, allowed.get(sub.id) ?? new Set());
    if (v.ok) results.set(sub.id, v);
    else
      results.set(sub.id, {
        ok: false,
        reason: (lastRaw == null && lastReason) || v.reason || lastReason || "模型输出不可用",
      });
  }
  return { calls, results };
}

async function claimRun(taskKey: string, start: Date, end: Date, now: Date) {
  const existing = await prisma.newsBriefRun.findUnique({ where: { taskKey } });
  if (existing?.status === "done") return { row: existing, skip: true as const };
  if (existing?.status === "running" && now.getTime() - existing.updatedAt.getTime() < 10 * 60 * 1000) {
    return { row: existing, skip: true as const };
  }
  const row = await prisma.newsBriefRun.upsert({
    where: { taskKey },
    create: {
      taskKey,
      windowStart: start,
      windowEnd: end,
      status: "running",
    },
    update: { status: "running", error: null, budgetReason: null },
  });
  return { row, skip: false as const };
}

async function dailyLlmCalls(now: Date): Promise<number> {
  try {
    const agg = await prisma.newsBriefRun.aggregate({
      _sum: { llmCalls: true },
      where: { windowEnd: { gte: startOfBeijingDay(now) } },
    });
    return Number(agg._sum.llmCalls ?? 0);
  } catch {
    return 0;
  }
}

export async function runNewsBriefs(opts: BriefOptions = {}): Promise<BriefResult> {
  const now = opts.now ?? new Date();
  const { start, end } = briefWindow(now, opts.windowEnd);
  const taskKey = briefTaskKey(end);
  // 批4：用量累加器。**只有默认路径（真 LLM）贡献**——注入的 `opts.chat` 替身没有
  // usage 契约，编不出用量，也不该让离线测试看起来花过 token。
  const tally: TokenTally = { input: 0, output: 0, calls: 0, unknown: false };
  const chat: BriefChatFn = opts.chat ?? (async (system, user, timeoutMs) => {
    const r = await chatJsonWithUsage(system, user, timeoutMs);
    // 未配置 LLM（`model` 为 null）＝请求根本没发出：不算一次调用，不进 token 账。
    if (r.model !== null) {
      tally.calls += 1;
      tallyTokens(tally, r);
    }
    return r.data;
  });
  const base: BriefResult = {
    status: "done",
    taskKey,
    windowStart: start.toISOString(),
    windowEnd: end.toISOString(),
    eventCount: 0,
    subscriptionCount: 0,
    generatedCount: 0,
    skippedCount: 0,
    llmCalls: 0,
    budgetReason: null,
    error: null,
    digests: [],
  };

  const claim = await claimRun(taskKey, start, end, now);
  if (claim.skip) {
    return {
      ...base,
      status: "skipped",
      generatedCount: 0,
      budgetReason: "same-window-already-claimed",
    };
  }

  try {
    const subs = (await prisma.subscription.findMany({
      where: { enabled: true },
      include: { tags: { include: { tag: true } } },
      orderBy: { createdAt: "asc" },
      take: NEWS_BUDGET.activeSubscriptionsMax,
    })) as unknown as SubRow[];
    base.subscriptionCount = subs.length;
    if (subs.length === 0) {
      base.budgetReason = "no-subscription";
      await prisma.newsBriefRun.update({
        where: { taskKey },
        data: { status: "done", subscriptionCount: 0, budgetReason: base.budgetReason },
      });
      return base;
    }

    const upper = eventsUpperBound(end, now);
    const eventsBySub = await eventsForSubs(subs, start, upper);
    const withEvents: BatchItem[] = [];
    for (let i = 0; i < subs.length; i += 1) {
      const events = eventsBySub[i] ?? [];
      if (events.length === 0) {
        base.skippedCount += 1;
        continue;
      }
      withEvents.push({ sub: subs[i], events });
    }
    base.eventCount = withEvents.reduce((n, b) => n + b.events.length, 0);
    if (withEvents.length === 0) {
      base.budgetReason = "no-new-events";
      await prisma.newsBriefRun.update({
        where: { taskKey },
        data: {
          status: "done",
          subscriptionCount: subs.length,
          eventCount: 0,
          skippedCount: base.skippedCount,
          budgetReason: base.budgetReason,
        },
      });
      return base;
    }

    // 打包：每批 ≤5 个订阅、≤60 条事件；事件多的窗口自然分两批。
    const batches: BatchItem[][] = [];
    let current: BatchItem[] = [];
    let currentEvents = 0;
    for (const item of withEvents) {
      if (
        current.length >= NEWS_BUDGET.subscriptionsPerBatch
        || currentEvents + item.events.length > NEWS_BUDGET.eventsPerBatch
      ) {
        if (current.length) batches.push(current);
        current = [];
        currentEvents = 0;
      }
      current.push(item);
      currentEvents += item.events.length;
    }
    if (current.length) batches.push(current);

    const usedDaily = await dailyLlmCalls(now);
    let callsLeft = Math.max(0, Math.min(NEWS_BUDGET.llmCallsPerWindow, NEWS_BUDGET.llmCallsPerDay - usedDaily));
    const model = process.env.LLM_MODEL ?? process.env.DEEPSEEK_MODEL ?? null;

    for (const batch of batches) {
      let outcomes: BatchOutcome = { calls: 0, results: new Map() };
      if (callsLeft > 0) {
        outcomes = await runBatch(batch, chat, callsLeft);
        callsLeft -= outcomes.calls;
        base.llmCalls += outcomes.calls;
      }
      const budgetSkipped = callsLeft <= 0 && outcomes.calls === 0;
      if (budgetSkipped && !base.budgetReason) base.budgetReason = "daily-budget-exhausted";

      for (const { sub, events } of batch) {
        const generated = outcomes.results.get(sub.id);
        let summary: string;
        let evidenceIds: string[];
        let degraded = false;
        let note: string | null = null;
        if (generated?.ok) {
          summary = generated.summary;
          evidenceIds = generated.evidenceIds;
        } else {
          degraded = true;
          note = budgetSkipped
            ? "预算跳过：本期未调用模型，仅客观摘录"
            : `摘要降级：${generated && "reason" in generated ? generated.reason : "模型输出不可用"}；以下为客观摘录`;
          summary = objectiveSummary(sub, events, note);
          evidenceIds = events.slice(0, 5).map((e) => e.id);
        }
        try {
          const digest = await prisma.digest.create({
            data: {
              subscriptionId: sub.id,
              windowStart: start,
              windowEnd: end,
              summary,
              evidenceIdsJson: JSON.stringify(evidenceIds),
              degraded,
              note,
              model: generated?.ok ? model : null,
            },
            select: { id: true },
          });
          await createEvidenceLinks(digest.id, evidenceIds);
          base.generatedCount += 1;
          base.digests.push({
            subscriptionId: sub.id,
            subscriptionName: sub.name,
            digestId: digest.id,
            summary,
            evidenceIds,
            degraded,
            note,
          });
        } catch (e) {
          if (isUniqueViolation(e)) {
            base.skippedCount += 1;
            continue;
          }
          throw e;
        }
      }
    }

    // 批4：token 账。全有或全无——`tally.unknown` 时整列写 `null`，不写「部分和」。
    // 零真实调用（预算跳过／未配置）同样写 `null`：那几支本来就没花 token，
    // 「没花」与「不知道」在 R16 口径下都是「不能报一个数」。
    const tokenData =
      tally.calls > 0 && !tally.unknown
        ? { inputTokens: tally.input, outputTokens: tally.output }
        : { inputTokens: null, outputTokens: null };

    await prisma.newsBriefRun.update({
      where: { taskKey },
      data: {
        status: "done",
        eventCount: base.eventCount,
        subscriptionCount: subs.length,
        generatedCount: base.generatedCount,
        skippedCount: base.skippedCount,
        llmCalls: base.llmCalls,
        budgetReason: base.budgetReason,
        error: null,
        ...tokenData,
      },
    });
    if (base.generatedCount > 0) {
      broadcast("news-brief", {
        windowEnd: base.windowEnd,
        generatedCount: base.generatedCount,
        skippedCount: base.skippedCount,
        degradedCount: base.digests.filter((d) => d.degraded).length,
      });
    }
    return base;
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await prisma.newsBriefRun
      .update({ where: { taskKey }, data: { status: "failed", error: message.slice(0, 500) } })
      .catch(() => undefined);
    return { ...base, status: "failed", error: message };
  }
}

export function isUniqueViolation(err: unknown): boolean {
  return Boolean(err && typeof err === "object" && (err as { code?: string }).code === "P2002");
}
