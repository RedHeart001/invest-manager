"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { FeedDigest, NewsFeed } from "@/lib/news-feed";

type TagDict = {
  domains: { slug: string; name: string; children: { slug: string; name: string }[] }[];
  productTypes: { slug: string; name: string; supported: boolean }[];
  events: { slug: string; name: string }[];
  budget: { activeSubscriptionsMax: number; llmCallsPerWindow: number; llmCallsPerDay: number; windows: readonly string[] };
  coverage: { supported: string[]; notSupported: string[]; note: string };
};

const EMPTY_SELECTION: string[] = [];

export default function NewsFeed({
  initialFeed,
  initialError = null,
}: {
  initialFeed: NewsFeed | null;
  initialError?: string | null;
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
  const [drawer, setDrawer] = useState<FeedDigest | null>(null);
  const [historyDate, setHistoryDate] = useState("");
  const requestSeq = useRef(0);

  const load = useCallback(async (windowEnd?: string) => {
    const seq = ++requestSeq.current;
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ limit: "20" });
      if (windowEnd) qs.set("windowEnd", windowEnd);
      const res = await fetch(`/api/news/feed?${qs.toString()}`, { cache: "no-store" });
      const body = (await res.json().catch(() => ({}))) as NewsFeed & { error?: string };
      if (!res.ok) throw new Error(body.error ?? `加载失败（${res.status}）`);
      if (seq !== requestSeq.current) return; // 旧响应不得覆盖新状态
      setFeed(body);
    } catch (e) {
      if (seq !== requestSeq.current) return;
      setError(e instanceof Error ? e.message : "加载失败");
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetch("/api/news/tags", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("标签字典加载失败"))))
      .then((d: TagDict) => setTags(d))
      .catch((e) => setNotice(e instanceof Error ? e.message : "标签字典加载失败"));
  }, []);

  useEffect(() => {
    if (initialFeed) return;
    void load();
  }, [initialFeed, load]);

  useEffect(() => {
    if (typeof EventSource === "undefined") return;
    const es = new EventSource("/api/hotspots/stream");
    const refresh = () => void load(feed?.windowEnd ?? undefined);
    es.addEventListener("news-event", refresh);
    es.addEventListener("news-brief", refresh);
    return () => {
      es.removeEventListener("news-event", refresh);
      es.removeEventListener("news-brief", refresh);
      es.close();
    };
  }, [feed?.windowEnd, load]);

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
      await load(feed?.windowEnd ?? undefined);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "保存失败");
    } finally {
      setSaving(false);
    }
  };

  const toggleSubscription = async (id: string, enabled: boolean) => {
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
      await load(feed?.windowEnd ?? undefined);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "操作失败");
    }
  };

  const removeSubscription = async (id: string) => {
    setNotice(null);
    try {
      const res = await fetch(`/api/news/subscriptions?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? "删除失败");
      setNotice("订阅已删除");
      if (editingId === id) resetForm();
      await load(feed?.windowEnd ?? undefined);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "删除失败");
    }
  };

  const seedDomains = async () => {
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
      await load(feed?.windowEnd ?? undefined);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "创建失败");
    }
  };

  const viewHistory = () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(historyDate)) {
      setNotice("请选择日期");
      return;
    }
    void load(new Date(`${historyDate}T16:30:00+08:00`).toISOString());
  };

  const statusText = (() => {
    if (!feed) return null;
    const run = feed.run;
    if (run?.status === "failed") return `简报生成失败：${run.error ?? "未知原因"}（未伪装成无资讯）`;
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
            <button type="button" onClick={seedDomains} className="text-sm text-zinc-600 underline">
              一键创建五领域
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
                <legend className="text-xs font-medium text-zinc-500">产品类型（覆盖声明）</legend>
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
                    className="text-zinc-600 underline"
                  >
                    {s.enabled ? "停用" : "启用"}
                  </button>
                  <button type="button" onClick={() => void removeSubscription(s.id)} className="text-red-600 underline">
                    删除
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
            <button type="button" onClick={() => void load()} className="text-zinc-600 underline">
              回到最新
            </button>
          </div>
        </div>
        {feed?.windowEnd && <p className="mt-1 text-xs text-zinc-500">窗口：{feed.windowEnd}</p>}
        {statusText && (
          <p data-testid="run-status" className="mt-2 rounded bg-amber-50 px-3 py-2 text-sm text-amber-800">
            {statusText}
          </p>
        )}
        {feed && feed.digests.length === 0 ? (
          <p className="mt-3 text-sm text-zinc-500">本窗口还没有简报。配置订阅后，下一轮采集会在这里出现。</p>
        ) : null}
        <div className="mt-4 space-y-4">
          {(feed?.digests ?? []).map((d) => (
            <article key={d.id} data-testid="digest-card" className="rounded-lg border border-zinc-200 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-medium">{d.subscriptionName}</h3>
                <span className="text-xs text-zinc-500">{d.windowEnd}</span>
              </div>
              {d.degraded && (
                <p className="mt-2 rounded bg-amber-50 px-2 py-1 text-xs text-amber-800">
                  降级：仅客观摘录，未生成趋势或情景
                </p>
              )}
              {d.note && <p className="mt-2 text-xs text-zinc-500">{d.note}</p>}
              <div className="mt-2 whitespace-pre-wrap text-sm leading-6">{d.summary}</div>
              <button
                type="button"
                onClick={() => setDrawer(d)}
                className="mt-3 text-sm text-zinc-600 underline"
              >
                查看证据（{d.evidence.length}）
              </button>
            </article>
          ))}
        </div>
      </section>

      <section aria-labelledby="news-coverage">
        <h2 id="news-coverage" className="text-lg font-semibold">
          覆盖与来源
        </h2>
        <p className="mt-1 text-sm text-zinc-600">
          本期覆盖：{(feed?.coverage.products ?? []).join("、")}。领域：
          {(feed?.coverage.domains ?? []).join("、") || "尚未选择"}。
        </p>
        <p className="mt-1 text-xs text-zinc-500">{feed?.coverage.note}</p>
        <p className="mt-1 text-xs text-zinc-500">未覆盖的资产不冒充「没有消息」；来源失败与无新增资讯分开显示。</p>
      </section>

      {drawer && (
        <div
          role="dialog"
          aria-label="证据抽屉"
          className="fixed inset-0 z-50 flex justify-end bg-black/30"
          onClick={() => setDrawer(null)}
        >
          <div className="h-full w-full max-w-xl overflow-y-auto bg-white p-6" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">证据 · {drawer.subscriptionName}</h2>
              <button type="button" onClick={() => setDrawer(null)} className="text-sm text-zinc-500">
                关闭
              </button>
            </div>
            <p className="mt-2 text-xs text-zinc-500">每条结论都能回到本次输入集合内的真实资讯与来源。</p>
            <ul className="mt-4 space-y-3">
              {drawer.evidence.map((e) => (
                <li key={e.id} className="rounded border border-zinc-200 p-3">
                  <p className="text-sm font-medium">{e.title}</p>
                  <p className="mt-1 text-xs text-zinc-500">
                    {e.sources.map((s) => s.source).join("、") || e.source} · {e.publishedAt ?? "时间未提供"}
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
              ))}
              {drawer.evidence.length === 0 && <li className="text-sm text-zinc-500">本条暂无证据链接。</li>}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
