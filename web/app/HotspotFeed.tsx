"use client";

// 热点卡片流（P3 / M1：dashboard + SSE 实时推送 + 手动触发）
// R5：所有等待均有可见状态；降级状态在页头显式标注一次（R12/R10，CR8-1 起不再逐卡重复）

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import type { DigestRow } from "@/lib/hotspots";
import { buildHotspotChatHref } from "@/lib/hotspot-prompt";
import { beijingStamp } from "@/lib/time";

// 北京时间 HH:mm（代码审查修复）：此前直接 slice(11,16) 解析 ISO（UTC），
// 显示比北京时间早 8 小时。
const BEIJING_TIME_FMT = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function beijingTimeOf(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "--:--" : BEIJING_TIME_FMT.format(d);
}

/** 最新一条热点的北京时间（YYYY-MM-DD HH:mm）；无效值返回 null。 */
function beijingStampOf(iso: string): string | null {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : beijingStamp(d);
}

// 外部新闻链接协议白名单（安全）：sourceUrls 来自抓取的第三方内容，
// 未过滤时 `javascript:` / `data:` 链接会在本页执行脚本。
function isSafeUrl(u: string): boolean {
  try {
    const parsed = new URL(u);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

const SOURCE_LABEL: Record<string, string> = {
  tavily: "Tavily 搜索",
  cls: "财联社电报",
  "eastmoney-news": "东财快讯",
  none: "无来源",
};

/** OPT-2：一批热点现在可以来自多家源（fusion），来源渲染成一家一个名字。
 *  ⚠️ 这是**本轮新上屏的字**（分隔符与"没有来源时说什么"都是我定的），措辞要改是一句话的事。 */
function sourceText(list?: string[] | null): string {
  const names = (list ?? []).map((s) => SOURCE_LABEL[s] ?? s);
  return names.length ? names.join(" ＋ ") : "-";
}

const ENGINE_LABEL: Record<string, string> = {
  llm: "LLM 结构化",
  keyword: "关键词规则",
  none: "未结构化",
};

// 单卡基金关联最多 8 只（`lib/hotspot-funds.ts` 的 MAX_FUNDS_PER_CARD）；
// 默认只出前 6 个、其余收进「+N 更多」⇒ 信息不丢（可展开）但密度可控。
const RELATED_SHOWN = 6;

function RelatedChips({ related }: { related: DigestRow["related"] }) {
  const [open, setOpen] = useState(false);
  const funds = (related ?? []).filter((p) => p.type === "fund");
  const extra = funds.length - RELATED_SHOWN;
  const shown = open ? funds : funds.slice(0, RELATED_SHOWN);

  return (
    <div className="mt-3">
      <p className="text-[11px] text-zinc-400">相关基金（按基金名称关键词匹配，仅作研究线索）</p>
      {funds.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-2">
          {shown.map((p) => (
            <Link
              key={p.code}
              href={`/funds/${p.code}`}
              className="rounded border border-zinc-200 px-2 py-1 text-xs text-zinc-700 hover:border-zinc-400 hover:bg-zinc-50"
            >
              {p.name}
              <span className="ml-1 text-zinc-400">{p.code}</span>
            </Link>
          ))}
          {extra > 0 && (
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              className="rounded border border-dashed border-zinc-300 px-2 py-1 text-xs text-zinc-500 hover:border-zinc-500 hover:text-zinc-800"
            >
              {open ? "收起" : `+${extra} 更多`}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export default function HotspotFeed({
  initialDate,
  initialRows,
  maxVisible,
}: {
  initialDate: string | null;
  initialRows: DigestRow[];
  /** 只限制渲染条数（首页预览）；数据仍按 30 条读取并保留在状态里。 */
  maxVisible?: number;
}) {
  const [rows, setRows] = useState<DigestRow[]>(initialRows);
  const [date, setDate] = useState<string | null>(initialDate);
  const [connected, setConnected] = useState(false);
  const [pending, setPending] = useState(false);
  const [triggering, setTriggering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  // 2026-12-19：“抓取中”的进度行（不再走 8 秒自动消失的 flash）。整轮约 1–2 分钟，
  // 此前 8 秒后只剩一个灰掉的按钮，用户以为没反应。
  const [triggerNote, setTriggerNote] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const esRef = useRef<EventSource | null>(null);
  const mountedRef = useRef(false);
  const dateRef = useRef(date);
  dateRef.current = date;

  // CR10-29：每次刷新独占一个代次。新刷新或新 digest 会使旧请求失效并中止，
  // 旧响应即使更晚返回也不能覆盖新状态；finally 也只能收尾自己的代次。
  const refreshSeqRef = useRef(0);
  const refreshAbortRef = useRef<AbortController | null>(null);
  const triggerSeqRef = useRef(0);
  const triggerAbortRef = useRef<AbortController | null>(null);
  const triggeringRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      refreshSeqRef.current += 1;
      triggerSeqRef.current += 1;
      refreshAbortRef.current?.abort();
      triggerAbortRef.current?.abort();
    };
  }, []);

  const refresh = useCallback(async () => {
    if (!mountedRef.current) return;
    const seq = ++refreshSeqRef.current;
    refreshAbortRef.current?.abort();
    const controller = new AbortController();
    refreshAbortRef.current = controller;
    const alive = () => mountedRef.current && refreshSeqRef.current === seq;
    setPending(true);
    setError(null);
    try {
      const res = await fetch("/api/hotspots?limit=30", {
        signal: controller.signal,
      });
      const body = await res.json();
      if (!alive()) return;
      if (!res.ok) throw new Error(body.error ?? res.statusText);
      setRows((body.rows ?? []) as DigestRow[]);
      setDate((body.date ?? null) as string | null);
    } catch (e) {
      if (!alive() || controller.signal.aborted) return;
      setError(e instanceof Error ? e.message : "刷新失败");
    } finally {
      if (alive()) setPending(false);
    }
  }, []);

  const refreshRef = useRef(refresh);
  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);

  // SSE 订阅：新 digest 实时插入（去重）
  useEffect(() => {
    const es = new EventSource("/api/hotspots/stream");
    esRef.current = es;
    es.addEventListener("digest", (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as {
          date: string;
          rows: DigestRow[];
        };
        // digest 是服务端新事实：作废此前的整表刷新，避免旧快照随后覆盖它。
        refreshSeqRef.current += 1;
        refreshAbortRef.current?.abort();
        refreshAbortRef.current = null;
        setPending(false);
        // CR10-41：在 updater 外固定本事件是否跨日，避免连续事件共用一个事后 ref。
        const dateChanged = data.date !== dateRef.current;
        dateRef.current = data.date;
        setRows((prev) => {
          // 跨日即使 rows 为空或 id 全重复也整表替换；同日才按 id 去重增量插入。
          if (dateChanged) return data.rows ?? [];
          const seen = new Set(prev.map((r) => r.id));
          const fresh = (data.rows ?? []).filter((r) => !seen.has(r.id));
          if (fresh.length === 0) return prev;
          return [...fresh, ...prev];
        });
        // 副作用移出 state updater（代码审查修复）：updater 必须纯，
        // StrictMode 双调用会触发重复的 flash / 日期抖动
        setDate(data.date);
        setFlash("收到新热点");
      } catch {
        // 忽略坏消息
      }
    });
    // 断线重连后补拉（代码审查修复）：此前 onopen 只置连接状态，断线期间的
    // digest 会漏掉，与 /api/hotspots/stream 的注释承诺不符
    es.onopen = () => {
      if (!mountedRef.current) return;
      setConnected(true);
      void refreshRef.current();
    };
    es.onerror = () => {
      if (mountedRef.current) setConnected(false);
    };
    return () => {
      es.close();
      esRef.current = null;
    };
  }, []);

  const trigger = useCallback(async () => {
    if (!mountedRef.current || triggeringRef.current) return;
    triggeringRef.current = true;
    const seq = ++triggerSeqRef.current;
    const controller = new AbortController();
    triggerAbortRef.current = controller;
    const alive = () => mountedRef.current && triggerSeqRef.current === seq;
    setTriggering(true);
    setError(null);
    setFlash(null);
    setTriggerNote(null);
    setElapsedSec(0);
    let keepNote = false;
    try {
      // 代码审查修复：改走 BFF 代理（此前浏览器直连 data-service，而 P7 容器化
      // 后 data-service 故意不发布端口 → 按钮必然失效）
      // M4：后端改为异步执行——POST 立即返回 accepted，进度经 status 轮询
      const res = await fetch("/api/hotspots/run", {
        method: "POST",
        signal: controller.signal,
      });
      const body = await res.json();
      if (!alive()) return;
      if (!res.ok) throw new Error(body.detail ?? body.error ?? res.statusText);
      if (body.accepted === false) {
        // 已有任务在跑：不 8 秒消失，明确告诉用户等它跑完再刷新。
        keepNote = true;
        setTriggerNote("已有热点任务在执行中，完成后点「刷新」查看");
        return;
      }
      setTriggerNote("后台抓取中，完成后会自动刷新");

      // 轮询调度状态：running=true → false 即完成（上限 4 分钟）
      const startedAt = Date.now();
      let sawRunning = false;
      for (;;) {
        if (!alive()) return;
        if (Date.now() - startedAt > 240_000) {
          setFlash("抓取超时（仍在后台执行，可稍后刷新查看）");
          break;
        }
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 3000);
          controller.signal.addEventListener("abort", () => {
            clearTimeout(timer);
            resolve();
          }, { once: true });
        });
        if (!alive()) return;
        const st = await fetch("/api/hotspots/status", { signal: controller.signal });
        if (!st.ok) continue;
        const sb = (await st.json()) as {
          running?: boolean;
          lastResult?: { topics?: number; ingested?: number; newsSources?: string[]; note?: string; error?: string } | null;
        };
        if (!alive()) return;
        if (!st.ok) continue;
        if (sb.running) {
          sawRunning = true;
          continue;
        }
        // CR5-P5（2026-09-17 review）：只在观测到 running 后才给"完成"文案——
        // sawRunning 为 false 时 lastResult 可能是**上一次**运行的残留，用它会误报。
        if (sawRunning) {
          const lr = sb.lastResult ?? {};
          if (lr.error) {
            setError(`抓取失败：${lr.error}`);
          } else {
            setFlash(
              `抓取完成：${lr.topics ?? 0} 条热点 · 来源 ${sourceText(lr.newsSources)}${lr.note ? ` · ${String(lr.note).slice(0, 80)}` : ""}`,
            );
          }
        } else {
          // 未观测到 running（任务极快或已被其他触发完成）：不谎报完成态，只提示已刷新
          setFlash("已刷新热点列表");
        }
        // 但无论是否观测到 running 都要拉一次：任务可能在首个 3s 轮询前就已完成
        // （sawRunning 恒 false），此前会直接 break 导致界面停留在"已提交"。
        await refresh();
        break;
      }
    } catch (e) {
      if (!alive() || controller.signal.aborted) return;
      setError(
        `触发失败：${e instanceof Error ? e.message : "unknown"}（请确认 data-service 已启动）`,
      );
    } finally {
      if (triggerSeqRef.current === seq) triggeringRef.current = false;
      if (alive()) {
        setTriggering(false);
        if (!keepNote) setTriggerNote(null);
      }
    }
  }, [refresh]);

  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 8000);
    return () => clearTimeout(t);
  }, [flash]);

  // 进度行计时：只在真正轮询（triggering 为真且已拿到 accepted）时每秒加一。
  useEffect(() => {
    if (!triggering) return;
    const t = setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [triggering]);

  // CR8-1：② 引擎退化 / ① 新闻源降级收进页头，一批只显示一次（旧版逐卡重复 N 条）。
  // 存量行的 note 仍可能含 ③ 板块名未命中——读侧不靠文案猜成因，下一次真跑起才干净。
  const batchNotes = Array.from(
    new Set(
      rows
        .filter((r) => r.degraded)
        .map((r) => r.note)
        .filter((n): n is string => Boolean(n)),
    ),
  );
  // 页头展示最新一条的北京时间（列表现为按 createdAt 倒序的最近 N 条，可能跨日）。
  const latestCreatedAt = rows.reduce<string | null>(
    (max, r) => (max === null || r.createdAt > max ? r.createdAt : max),
    null,
  );
  const latestStamp = latestCreatedAt ? beijingStampOf(latestCreatedAt) : null;
  const visibleRows =
    maxVisible === undefined
      ? rows
      : rows.slice(0, Math.max(0, Math.floor(maxVisible)));

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-500">
        <span className="flex items-center gap-1.5">
          <span
            className={`inline-block h-2 w-2 rounded-full ${
              connected ? "bg-green-500" : "bg-zinc-300"
            }`}
          />
          {connected ? "实时推送已连接" : "实时推送未连接（自动重连中）"}
        </span>
        <span>·</span>
        <span>{latestStamp ? `最新 ${latestStamp}` : "暂无数据"}</span>
        <div className="ml-auto flex items-center gap-2">
          <button
            onClick={refresh}
            disabled={pending || triggering}
            className="rounded border border-zinc-300 px-3 py-1 hover:bg-zinc-50 disabled:opacity-50"
          >
            {pending ? "刷新中…" : "刷新"}
          </button>
          <button
            onClick={trigger}
            disabled={pending || triggering}
            className="rounded bg-zinc-900 px-3 py-1 text-white hover:bg-zinc-700 disabled:opacity-50"
          >
            {triggering ? "抓取中…" : "立即抓取热点"}
          </button>
        </div>
      </div>

      {batchNotes.length > 0 && (
        <p className="mt-2 text-[11px] text-zinc-400" title={batchNotes.join(" / ")}>
          产出说明：{batchNotes.slice(0, 2).join(" / ")}
          {batchNotes.length > 2 ? ` 等 ${batchNotes.length} 条` : ""}
        </p>
      )}

      {triggerNote && (
        <p
          data-testid="trigger-progress"
          aria-live="polite"
          className={`mt-2 rounded-md px-3 py-2 text-xs ${
            triggering
              ? "bg-zinc-50 text-zinc-700"
              : "bg-amber-50 text-amber-800"
          }`}
        >
          {triggering && (
            <>
              <span className="mr-1.5 inline-block h-2 w-2 animate-pulse rounded-full bg-zinc-500 align-middle" />
              {triggerNote}（已用时 {elapsedSec} 秒，通常 1–2 分钟）
            </>
          )}
          {!triggering && triggerNote}
        </p>
      )}

      {flash && <p className="mt-2 text-xs text-blue-600">{flash}</p>}
      {error && <p className="mt-2 text-xs text-red-600">{error}</p>}

      {rows.length === 0 ? (
        <div className="mt-6 rounded-xl border border-dashed border-zinc-300 bg-white/50 p-10 text-center">
          <p className="text-sm text-zinc-500">今日暂无热点数据</p>
          <p className="mt-2 text-xs text-zinc-400">
            点击「立即抓取热点」手动触发（自动任务：工作日盘前 08:30 / 盘后 16:30）
          </p>
        </div>
      ) : (
        <ul className="mt-4 space-y-4">
          {visibleRows.map((r) => {
            // 读侧已只返回基金；前端再兜底一层，任何非基金条目都不渲染成基金链接。
            const funds = (r.related ?? []).filter((p) => p.type === "fund");
            return (
            <li
              key={r.id}
              className="rounded-xl border border-zinc-200 bg-white p-5"
            >
              <div className="flex items-start justify-between gap-3">
                <h2 className="text-base font-semibold tracking-tight text-zinc-900">
                  {r.title}
                </h2>
                <div className="shrink-0 text-right text-[11px] text-zinc-400">
                  <div>{beijingTimeOf(r.createdAt)}</div>
                  <div>
                    {sourceText(r.newsSources)} ·{" "}
                    {ENGINE_LABEL[r.engine ?? ""] ?? r.engine ?? "-"}
                  </div>
                </div>
              </div>

              {r.summary && (
                <p className="mt-2 text-sm leading-relaxed text-zinc-600">{r.summary}</p>
              )}

              {r.boardTags.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {r.boardTags.map((t) => (
                    <Link
                      key={t}
                      href={`/search?q=${encodeURIComponent(t)}`}
                      className="rounded bg-blue-50 px-2 py-0.5 text-xs text-blue-600 hover:bg-blue-100"
                    >
                      {t}
                    </Link>
                  ))}
                </div>
              )}

              <RelatedChips related={funds} />

              <div className="mt-4 flex flex-wrap items-center gap-3 text-xs">
                {funds.length > 0 ? (
                  <Link
                    href={buildHotspotChatHref(r)}
                    className="rounded bg-zinc-900 px-3 py-1 font-medium text-white hover:bg-zinc-700"
                  >
                    {/* CR8-2（2026-09-30）曾定档「只改名、接口与跳转一律不动」；2026-11-02
                        主人新字（PLAN R19）推翻其中跳转半句：改跳 /chat?prompt=（热点标题＋摘要），
                        chat 页只预填输入框、不自动发送。按钮字面「去分析 <标的>」维持不变。 */}
                    去分析 {funds[0].name}
                  </Link>
                ) : (
                  <button
                    disabled
                    title="暂未匹配到相关基金"
                    className="rounded bg-zinc-100 px-3 py-1 text-zinc-400"
                  >
                    暂未匹配到相关基金
                  </button>
                )}
                {/* CR8-1：逐卡「降级产出」横幅已删。旧契约把三类不相干成因 OR 成一条
                    note 并复制到每张卡（同批次互相重复），③ 板块名未命中这类纯噪声
                    因此满屏可见。现在 ①② 收进页头小字显示一次、③ 不再进落库契约。 */}
              </div>

              {/* CR8-3：来源链接独立成行，用标题而不是三个无差别的「原文」。
                  存量行没有标题（老契约只存 URL）⇒ 回退显示「原文」，不是回归。 */}
              {r.sourceUrls.filter((s) => isSafeUrl(s.url)).length > 0 && (
                <div className="mt-3">
                  <p className="text-[11px] text-zinc-400">相关文章</p>
                  <ul className="mt-1.5 space-y-1">
                    {r.sourceUrls
                      .filter((s) => isSafeUrl(s.url))
                      .slice(0, 3)
                      .map((s) => (
                        <li key={s.url} className="min-w-0">
                          <a
                            href={s.url}
                            target="_blank"
                            rel="noreferrer"
                            title={s.title || s.url}
                            className="block truncate text-xs text-blue-600 hover:underline"
                          >
                            {s.title || "原文"}
                          </a>
                        </li>
                      ))}
                  </ul>
                </div>
              )}
            </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
