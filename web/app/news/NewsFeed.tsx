"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { FeedDigest, NewsFeed } from "@/lib/news-feed";
import { COLLECTION_TASK_PREFIX } from "@/lib/news-collection";
import { evidenceIndex, parseBriefSummary } from "@/lib/brief-format";
import { beijingStamp } from "@/lib/time";

type TagDict = {
  domains: { slug: string; name: string; children: { slug: string; name: string }[] }[];
  productTypes: { slug: string; name: string; supported: boolean }[];
  events: { slug: string; name: string }[];
  budget: { activeSubscriptionsMax: number; llmCallsPerWindow: number; llmCallsPerDay: number; windows: readonly string[] };
  coverage: { supported: string[]; notSupported: string[]; note: string };
};

const EMPTY_SELECTION: string[] = [];

type Busy = { kind: "toggle" | "remove"; id: string } | { kind: "seed" } | null;

// 窗口／证据时间统一按北京时间上屏；无效值不编一个时间出来。
function feedStamp(iso: string | null | undefined): string {
  if (!iso) return "时间未知";
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? "时间未知" : beijingStamp(at).slice(5);
}

/** 采集耗时（只在两端都可信时调用）。负值／异常值不臆造，写「未知」。 */
function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "未知";
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} 秒`;
  const m = Math.floor(s / 60);
  return `${m} 分 ${s % 60} 秒`;
}

/** 2026-12-19：简报摘要的结构化呈现（只读解析，不改库、不丢字）。
 *  证据引用 `（证据：id）` 换成可点的 [n] 徽标，对应抽屉里的同号条目。 */
function BriefBody({
  summary,
  evidence,
  id,
  onEvidence,
}: {
  summary: string;
  evidence: FeedDigest["evidence"];
  id: string;
  onEvidence: (evidenceId: string) => void;
}) {
  const blocks = parseBriefSummary(summary);
  const idx = evidenceIndex(evidence);
  return (
    <div className="mt-3 space-y-2 text-sm leading-6 text-zinc-700">
      {blocks.map((b, i) => {
        if (b.kind === "lead") {
          return (
            <p key={`${id}-${i}`} className="text-[15px] font-medium leading-7 text-zinc-900">
              {b.text}
            </p>
          );
        }
        if (b.kind === "point") {
          return (
            <div key={`${id}-${i}`} className="flex gap-2">
              <span className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-zinc-400" aria-hidden />
              <p className="min-w-0">
                {b.text}
                {b.refs.length > 0 && (
                  <span className="ml-1 inline-flex flex-wrap gap-1 align-middle">
                    {b.refs.map((ref) => {
                      const n = idx.get(ref);
                      return n ? (
                        <button
                          key={ref}
                          type="button"
                          onClick={() => onEvidence(ref)}
                          aria-label={`查看证据 ${n}`}
                          className="rounded bg-blue-50 px-1.5 py-0.5 text-[11px] font-medium leading-4 text-blue-700 hover:bg-blue-100"
                        >
                          [{n}]
                        </button>
                      ) : (
                        <span
                          key={ref}
                          title={ref}
                          className="rounded bg-zinc-100 px-1.5 py-0.5 text-[11px] leading-4 text-zinc-500"
                        >
                          [?]
                        </span>
                      );
                    })}
                  </span>
                )}
              </p>
            </div>
          );
        }
        if (b.kind === "gap") {
          return (
            <div key={`${id}-${i}`} className="rounded-md bg-amber-50/80 px-3 py-2">
              <p className="text-xs font-medium text-amber-800">信息缺口</p>
              <ul className="mt-1 list-disc space-y-1 pl-4 text-xs leading-5 text-amber-900">
                {b.items.map((it, j) => (
                  <li key={j}>{it}</li>
                ))}
              </ul>
            </div>
          );
        }
        if (b.kind === "note") {
          return (
            <p key={`${id}-${i}`} className="text-xs leading-5 text-zinc-500">
              {b.text}
            </p>
          );
        }
        if (b.kind === "excerpt") {
          return (
            <div key={`${id}-${i}`} className="flex gap-2 text-[13px] leading-6 text-zinc-600">
              <span className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-zinc-300" aria-hidden />
              <p className="min-w-0">{b.text}</p>
            </div>
          );
        }
        return (
          <p key={`${id}-${i}`} className="min-w-0">
            {b.text}
          </p>
        );
      })}
    </div>
  );
}

export default function NewsFeed({
  initialFeed,
  initialError = null,
  latestSlot = null,
}: {
  initialFeed: NewsFeed | null;
  initialError?: string | null;
  // R24 / 批1：让出「本期简报 → 覆盖与来源」之间的渲染位置给最新资讯区块。
  // 只让位置，**不改自身 state**：两块数据的加载、错误与在途请求各自独立。
  latestSlot?: React.ReactNode;
}) {
  const [feed, setFeed] = useState<NewsFeed | null>(initialFeed);
  const [tags, setTags] = useState<TagDict | null>(null);
  const [loading, setLoading] = useState(!initialFeed);
  const [error, setError] = useState<string | null>(initialError);
  const [notice, setNotice] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [selected, setSelected] = useState<string[]>(EMPTY_SELECTION);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState<Busy>(null);
  const busyRef = useRef<Busy>(null);
  const [drawer, setDrawer] = useState<FeedDigest | null>(null);
  // 2026-12-19：点卡片上的 [n] 徽标打开抽屉并定位该条证据。
  const [focusEvidence, setFocusEvidence] = useState<string | null>(null);
  const [historyDate, setHistoryDate] = useState("");
  const requestSeq = useRef(0);
  // C32（批1 补齐 C5 后半）：在途请求要能取消，不能只靠序号丢弃旧响应。
  // 序号防的是「旧响应覆盖新状态」，abort 防的是「白等一个不要的结果」。
  const abortRef = useRef<AbortController | null>(null);

  const load = useCallback(async (view: { windowEnd?: string; date?: string } = {}) => {
    const seq = ++requestSeq.current;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (view.windowEnd) qs.set("windowEnd", view.windowEnd);
      if (view.date) qs.set("date", view.date);
      const query = qs.toString();
      const res = await fetch(`/api/news/feed${query ? `?${query}` : ""}`, {
        cache: "no-store",
        signal: controller.signal,
      });
      const body = (await res.json().catch(() => ({}))) as NewsFeed & { error?: string };
      if (!res.ok) throw new Error(body.error ?? `加载失败（${res.status}）`);
      if (seq !== requestSeq.current) return; // 旧响应不得覆盖新状态
      setFeed(body);
    } catch (e) {
      if (controller.signal.aborted || seq !== requestSeq.current) return;
      setError(e instanceof Error ? e.message : "加载失败");
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    return () => abortRef.current?.abort(); // 卸载时取消在途请求
  }, []);

  // 证据抽屉内的定位：focusEvidence 非空时把对应条目滚进视野（jsdom 无 scrollIntoView，
  // 用存在性判断，不假设浏览器 API 一定在场）。
  useEffect(() => {
    if (!drawer || !focusEvidence) return;
    const el = document.getElementById(`evidence-${drawer.id}-${focusEvidence}`);
    el?.scrollIntoView?.({ block: "nearest" });
  }, [drawer, focusEvidence]);

  const openEvidence = useCallback((digest: FeedDigest, evidenceId: string | null = null) => {
    setFocusEvidence(evidenceId);
    setDrawer(digest);
  }, []);

  useEffect(() => {
    fetch("/api/news/tags", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("标签字典加载失败"))))
      .then((d: TagDict) => setTags(d))
      .catch((e) => setNotice(e instanceof Error ? e.message : "标签字典加载失败"));
  }, []);

  // 刷新当前视图：日期视图跟随当天最新窗口，默认视图跟随全局最新。
  // 订阅操作与 SSE 都走这里，避免日期视图被 feed.windowEnd 钉死在旧窗口。
  const refreshCurrentView = useCallback(() => {
    return load(historyDate ? { date: historyDate } : {});
  }, [historyDate, load]);

  useEffect(() => {
    if (initialFeed) return;
    void load();
  }, [initialFeed, load]);

  useEffect(() => {
    if (typeof EventSource === "undefined") return;
    const es = new EventSource("/api/hotspots/stream");
    const refresh = () => void refreshCurrentView();
    es.addEventListener("news-event", refresh);
    es.addEventListener("news-brief", refresh);
    return () => {
      es.removeEventListener("news-event", refresh);
      es.removeEventListener("news-brief", refresh);
      es.close();
    };
  }, [refreshCurrentView]);

  const toggleTag = (slug: string) => {
    setSelected((prev) => (prev.includes(slug) ? prev.filter((x) => x !== slug) : [...prev, slug]));
  };

  const resetForm = () => {
    setEditingId(null);
    setName("");
    setSelected([]);
  };

  const startEdit = (sub: NewsFeed["subscriptions"][number]) => {
    setEditingId(sub.id);
    setName(sub.name);
    setSelected(sub.tags.map((t) => t.slug));
    setNotice(null);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setNotice("请填写订阅名称");
      return;
    }
    if (selected.length === 0) {
      setNotice("至少选择一个领域或产品类型");
      return;
    }
    // 产品类型只是覆盖声明，单靠它永不命中；与校验层同口径，先挡在表单里。
    const productTypeSlugs = new Set((tags?.productTypes ?? []).map((p) => p.slug));
    if (selected.every((slug) => productTypeSlugs.has(slug))) {
      setNotice("产品类型只是覆盖声明，请至少再选一个领域或主题事件");
      return;
    }
    setSaving(true);
    setNotice(null);
    try {
      const res = await fetch("/api/news/subscriptions", {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: editingId ?? undefined, name, tags: selected }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? "保存失败");
      setNotice(editingId ? "订阅已更新" : "订阅已创建");
      resetForm();
      await refreshCurrentView();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "保存失败");
    } finally {
      setSaving(false);
    }
  };

  const toggleSubscription = async (id: string, enabled: boolean) => {
    if (busyRef.current) return;
    const next: Busy = { kind: "toggle", id };
    busyRef.current = next;
    setBusy(next);
    setNotice(null);
    try {
      const res = await fetch("/api/news/subscriptions", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, enabled }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? "操作失败");
      setNotice(enabled ? "订阅已启用" : "订阅已停用");
      await refreshCurrentView();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "操作失败");
    } finally {
      busyRef.current = null;
      setBusy(null);
    }
  };

  const removeSubscription = async (id: string) => {
    if (busyRef.current) return;
    const next: Busy = { kind: "remove", id };
    busyRef.current = next;
    setBusy(next);
    setNotice(null);
    try {
      const res = await fetch(`/api/news/subscriptions?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? "删除失败");
      setNotice("订阅已删除");
      if (editingId === id) resetForm();
      await refreshCurrentView();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "删除失败");
    } finally {
      busyRef.current = null;
      setBusy(null);
    }
  };

  const seedDomains = async () => {
    if (busyRef.current) return;
    const next: Busy = { kind: "seed" };
    busyRef.current = next;
    setBusy(next);
    setNotice(null);
    try {
      const res = await fetch("/api/news/subscriptions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ seedDomains: true }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string; created?: number; existing?: number };
      if (!res.ok) throw new Error(body.error ?? "创建失败");
      setNotice(`五领域订阅已就绪（新建 ${body.created ?? 0}，已有 ${body.existing ?? 0}）`);
      await refreshCurrentView();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "创建失败");
    } finally {
      busyRef.current = null;
      setBusy(null);
    }
  };

  const viewHistory = () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(historyDate)) {
      setNotice("请选择日期");
      return;
    }
    void load({ date: historyDate });
  };

  // R23 批2：采集账与屏上窗口同源（`taskKey` 由 windowEnd 派生）。不同源就不拿它解释
  // 这一屏——与上面 run 的同源判据同一条纪律。
  const collection =
    feed?.collection && feed.windowEnd && feed.collection.taskKey === `${COLLECTION_TASK_PREFIX}${feed.windowEnd}`
      ? feed.collection
      : null;

  const statusText = (() => {
    if (!feed) return null;
    // 展示层再守一道：run 与屏上窗口不同源时不拿它的状态解释这一屏。
    const run = feed.run && feed.run.windowEnd === feed.windowEnd ? feed.run : null;
    if (run?.status === "failed") return `简报生成失败：${run.error ?? "未知原因"}（未伪装成无资讯）`;
    if (run?.status === "running") return "正在生成本期简报…";
    if (run?.status === "skipped") return "本窗口已处理过，未重复生成";
    if (run?.budgetReason === "no-subscription") return "尚未配置订阅";
    if (run?.budgetReason === "no-new-events") return "本窗口无新增资讯，未调用模型";
    if (run?.budgetReason === "same-window-already-claimed") return "本窗口已生成过简报";
    if (feed.digests.some((d) => d.degraded)) return "部分简报已降级：仅显示客观摘录，未生成趋势或情景";
    return null;
  })();

  return (
    <div className="space-y-8">
      <section aria-labelledby="news-config">
        <h2 id="news-config" className="text-lg font-semibold">
          我的领域
        </h2>
        <p className="mt-1 text-sm text-zinc-500">
          五个领域：半导体、黄金、AI、稀有金属、红利。首期覆盖 A 股与已入库的股票型／混合型／指数基金（含场内 ETF）。
        </p>
        <form onSubmit={save} className="mt-4 space-y-4 rounded-lg border border-zinc-200 p-4">
          <div className="flex flex-wrap items-center gap-3">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="订阅名称"
              maxLength={60}
              className="w-56 rounded border border-zinc-300 px-3 py-1.5 text-sm"
            />
            <button
              type="submit"
              disabled={saving}
              className="rounded bg-zinc-900 px-3 py-1.5 text-sm text-white disabled:opacity-50"
            >
              {editingId ? "保存修改" : "创建订阅"}
            </button>
            {editingId && (
              <button type="button" onClick={resetForm} className="text-sm text-zinc-500">
                取消编辑
              </button>
            )}
            <button
              type="button"
              onClick={seedDomains}
              disabled={busy?.kind === "seed"}
              className="text-sm text-zinc-600 underline disabled:opacity-50"
            >
              {busy?.kind === "seed" ? "创建中…" : "一键创建五领域"}
            </button>
          </div>
          {tags ? (
            <div className="grid gap-4 md:grid-cols-3">
              <fieldset>
                <legend className="text-xs font-medium text-zinc-500">领域（同类别 OR）</legend>
                <div className="mt-2 space-y-1">
                  {tags.domains.map((d) => (
                    <label key={d.slug} className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={selected.includes(d.slug)}
                        onChange={() => toggleTag(d.slug)}
                      />
                      {d.name}
                    </label>
                  ))}
                </div>
              </fieldset>
              <fieldset>
                <legend className="text-xs font-medium text-zinc-500">产品类型（覆盖声明，需配合领域或主题事件）</legend>
                <div className="mt-2 space-y-1">
                  {tags.productTypes.map((p) => (
                    <label key={p.slug} className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={selected.includes(p.slug)}
                        onChange={() => toggleTag(p.slug)}
                      />
                      {p.name}
                    </label>
                  ))}
                </div>
              </fieldset>
              <fieldset>
                <legend className="text-xs font-medium text-zinc-500">主题事件（跨类别 AND）</legend>
                <div className="mt-2 space-y-1">
                  {tags.events.map((ev) => (
                    <label key={ev.slug} className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={selected.includes(ev.slug)}
                        onChange={() => toggleTag(ev.slug)}
                      />
                      {ev.name}
                    </label>
                  ))}
                </div>
              </fieldset>
            </div>
          ) : (
            <p className="text-sm text-zinc-500">标签字典加载中…</p>
          )}
          <p className="text-xs text-zinc-500">
            频率：工作日 {tags?.budget.windows.join("／") ?? "08:30／16:30"}；每窗口最多{" "}
            {tags?.budget.llmCallsPerWindow ?? 2} 次简报模型调用，每日最多 {tags?.budget.llmCallsPerDay ?? 4} 次；
            活跃订阅最多 {tags?.budget.activeSubscriptionsMax ?? 10} 个。{tags?.coverage.note}
          </p>
        </form>
        {notice && <p className="mt-2 text-sm text-amber-700">{notice}</p>}
        {error && (
          <p role="alert" className="mt-2 text-sm text-red-700">
            {error}
          </p>
        )}
        {loading && <p className="mt-2 text-sm text-zinc-500">加载中…</p>}

        <ul className="mt-4 space-y-2">
          {(feed?.subscriptions ?? []).map((s) => (
            <li key={s.id} data-testid="subscription-row" className="rounded border border-zinc-200 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-medium">{s.name}</span>
                  <span className="ml-2 text-xs text-zinc-500">{s.enabled ? "启用中" : "已停用"}</span>
                  <div className="mt-1 text-xs text-zinc-500">
                    {s.tags.map((t) => t.name).join("、")} · {s.frequency === "daily" ? "每日" : s.frequency}
                  </div>
                  <div className="mt-1 text-xs text-zinc-500">{s.coverage}</div>
                </div>
                <div className="flex gap-2 text-sm">
                  <button type="button" onClick={() => startEdit(s)} className="text-zinc-600 underline">
                    编辑
                  </button>
                  <button
                    type="button"
                    onClick={() => void toggleSubscription(s.id, !s.enabled)}
                    disabled={busy?.kind === "toggle" && busy.id === s.id}
                    className="text-zinc-600 underline disabled:opacity-50"
                  >
                    {busy?.kind === "toggle" && busy.id === s.id
                      ? "处理中…"
                      : s.enabled
                        ? "停用"
                        : "启用"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void removeSubscription(s.id)}
                    disabled={busy?.kind === "remove" && busy.id === s.id}
                    className="text-red-600 underline disabled:opacity-50"
                  >
                    {busy?.kind === "remove" && busy.id === s.id ? "删除中…" : "删除"}
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="news-digest">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="news-digest" className="text-lg font-semibold">
            本期简报
          </h2>
          <div className="flex items-end gap-2 text-sm">
            <input
              type="date"
              aria-label="历史日期"
              value={historyDate}
              onChange={(e) => setHistoryDate(e.target.value)}
              className="rounded border border-zinc-300 px-2 py-1"
            />
            <button type="button" onClick={viewHistory} className="rounded border border-zinc-300 px-2 py-1">
              查看该日
            </button>
            <button
              type="button"
              onClick={() => {
                setHistoryDate("");
                void load();
              }}
              className="text-zinc-600 underline"
            >
              回到最新
            </button>
          </div>
        </div>
        {feed?.windowEnd && (
          <p className="mt-1 text-xs text-zinc-500">
            窗口：{feedStamp(feed.windowEnd)}（北京时间）
          </p>
        )}
        {statusText && (
          <p data-testid="run-status" className="mt-2 rounded bg-amber-50 px-3 py-2 text-sm text-amber-800">
            {statusText}
          </p>
        )}
        {feed && feed.digests.length === 0 ? (
          <p className="mt-3 text-sm text-zinc-500">
            {historyDate
              ? "该日还没有简报。"
              : "本窗口还没有简报。配置订阅后，下一轮采集会在这里出现。"}
          </p>
        ) : null}
        <div className="mt-4 space-y-4">
          {(feed?.digests ?? []).map((d) => (
            <article
              key={d.id}
              data-testid="digest-card"
              className="rounded-xl border border-zinc-200 bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 pb-3">
                <h3 className="text-base font-semibold tracking-tight text-zinc-900">
                  {d.subscriptionName}
                </h3>
                <span className="text-xs text-zinc-400">{feedStamp(d.windowEnd)}</span>
              </div>
              {d.degraded && (
                <p className="mt-3 rounded-md bg-amber-50 px-2.5 py-1.5 text-xs text-amber-800">
                  降级：仅客观摘录，未生成趋势或情景
                </p>
              )}
              {d.note && <p className="mt-2 text-xs leading-5 text-zinc-500">{d.note}</p>}
              <BriefBody
                summary={d.summary}
                evidence={d.evidence}
                id={d.id}
                onEvidence={(evidenceId) => openEvidence(d, evidenceId)}
              />
              <div className="mt-4 flex items-center justify-between border-t border-zinc-100 pt-3">
                <button
                  type="button"
                  onClick={() => openEvidence(d)}
                  className="rounded text-sm font-medium text-zinc-600 hover:text-zinc-900 hover:underline"
                >
                  查看证据（{d.evidence.length}）
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>

      {latestSlot}

      <section aria-labelledby="news-coverage">
        <h2 id="news-coverage" className="text-lg font-semibold">
          覆盖与来源
        </h2>
        <p className="mt-1 text-sm text-zinc-600">
          本期覆盖：{(feed?.coverage.products ?? []).join("、")}。领域：
          {(feed?.coverage.domains ?? []).join("、") || "尚未选择"}。
        </p>
        <p className="mt-1 text-xs text-zinc-500">{feed?.coverage.note}</p>
        <p className="mt-1 text-xs text-zinc-500">未覆盖的资产不冒充「没有消息」。</p>

        {/* R23 批2：采集账与来源失败分开两段——「没采集」和「采集了但某家挂了」是两件事。 */}
        <h3 className="mt-4 text-sm font-medium">本期采集</h3>
        {collection ? (
          <p data-testid="collection-counts" className="mt-1 text-xs text-zinc-600">
            入库 {collection.totalInserted} 条，去重跳过 {collection.skipped} 条，截断{" "}
            {collection.truncated} 条（{collection.rounds} 轮）
            {/* startedAtUnknown 时不显示用时：DS 没送采集起点，算出来的差值不是采集区间。 */}
            {!collection.startedAtUnknown && collection.finishedAt ? (
              <>
                ，用时{" "}
                {formatDuration(
                  new Date(collection.finishedAt).getTime() - new Date(collection.startedAt).getTime(),
                )}
              </>
            ) : null}
          </p>
        ) : (
          <p data-testid="collection-missing" className="mt-1 text-xs text-zinc-500">
            本期还没有采集账（老版本回调或本窗口未采集），因此无法判断来源是否失败。
          </p>
        )}

        <h3 className="mt-3 text-sm font-medium">本期来源失败</h3>
        {collection ? (
          collection.sourceFailures.length > 0 ? (
            <ul data-testid="source-failures" className="mt-1 space-y-1">
              {collection.sourceFailures.map((f) => (
                <li key={f.source} className="text-xs text-amber-800">
                  {f.source}：{f.reason || "未给出原因"}
                </li>
              ))}
            </ul>
          ) : (
            <p data-testid="source-ok" className="mt-1 text-xs text-zinc-600">
              本期来源无异常（{collection.rounds} 轮回调均正常）。
            </p>
          )
        ) : (
          // 关键：没有账本时**不写「无异常」**——「不知道」和「没有」是两件事。
          <p data-testid="source-unknown" className="mt-1 text-xs text-zinc-500">
            来源状态未知（无采集账）。
          </p>
        )}
      </section>

      {drawer && (
        <div
          role="dialog"
          aria-label="证据抽屉"
          className="fixed inset-0 z-50 flex justify-end bg-black/30"
          onClick={() => {
            setFocusEvidence(null);
            setDrawer(null);
          }}
        >
          <div className="h-full w-full max-w-xl overflow-y-auto bg-white p-6" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">证据 · {drawer.subscriptionName}</h2>
              <button
                type="button"
                onClick={() => {
                  setFocusEvidence(null);
                  setDrawer(null);
                }}
                className="text-sm text-zinc-500"
              >
                关闭
              </button>
            </div>
            <p className="mt-2 text-xs text-zinc-500">每条结论都能回到本次输入集合内的真实资讯与来源。</p>
            <ul className="mt-4 space-y-3">
              {drawer.evidence.map((e, i) => {
                const focused = focusEvidence === e.id;
                return (
                  <li
                    key={e.id}
                    id={`evidence-${drawer.id}-${e.id}`}
                    data-focused={focused ? "true" : undefined}
                    className={`rounded-lg border p-3 ${
                      focused ? "border-blue-300 bg-blue-50/50" : "border-zinc-200"
                    }`}
                  >
                    <p className="text-sm font-medium">
                      <span className="mr-1.5 inline-block rounded bg-blue-50 px-1.5 py-0.5 text-[11px] font-medium leading-4 text-blue-700">
                        [{i + 1}]
                      </span>
                      {e.title}
                    </p>
                    <p className="mt-1 text-xs text-zinc-500">
                      {e.sources.map((s) => s.source).join("、") || e.source} ·{" "}
                      {feedStamp(e.publishedAt)}
                    </p>
                    {e.sources.length > 1 && (
                      <p className="mt-1 text-xs text-zinc-500">多来源：{e.sources.map((s) => s.source).join("、")}</p>
                    )}
                    {e.sources[0]?.url && (
                      <a
                        href={e.sources[0].url}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-1 inline-block text-xs text-blue-700 underline"
                      >
                        原文
                      </a>
                    )}
                    <p className="mt-1 text-xs text-zinc-500">{e.tags.map((t) => t.name).join("、")}</p>
                  </li>
                );
              })}
              {drawer.evidence.length === 0 && <li className="text-sm text-zinc-500">本条暂无证据链接。</li>}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
