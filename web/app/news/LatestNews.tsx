"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { NewsLatest } from "@/lib/news-latest";
import { beijingStamp } from "@/lib/time";

// R24 / 批1：最新资讯区块——展示 `NewsItem` 原始资讯流。
//
// 与上方简报区**完全独立**：它不随日期切换、不共享错误状态、不共享在途请求。
// 把资讯流塞进按日期切换的简报区，会出现「切到 12-10 却看到今天」的错位。

function stamp(iso: string | null | undefined): string {
  if (!iso) return "时间未知";
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? "时间未知" : beijingStamp(at).slice(5);
}

export default function LatestNews({
  initialLatest,
  initialError = null,
}: {
  initialLatest: NewsLatest | null;
  initialError?: string | null;
}) {
  const [latest, setLatest] = useState<NewsLatest | null>(initialLatest);
  const [page, setPage] = useState(initialLatest?.page ?? 1);
  const [loading, setLoading] = useState(!initialLatest);
  const [error, setError] = useState<string | null>(initialError);
  // page>1 时收到 SSE 只立提示、不自动刷新：翻页途中插入新条目会让整页内容后移。
  const [stale, setStale] = useState(false);
  const seqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const pageRef = useRef(page);
  pageRef.current = page;

  const load = useCallback(async (target: number) => {
    const seq = ++seqRef.current;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/news/latest?page=${target}&limit=20`, {
        cache: "no-store",
        signal: controller.signal,
      });
      const body = (await res.json().catch(() => ({}))) as NewsLatest & { error?: string };
      if (!res.ok) throw new Error(body.error ?? `加载失败（${res.status}）`);
      if (seq !== seqRef.current) return; // 旧响应不得覆盖新状态
      setLatest(body);
      setPage(body.page);
      setStale(false);
    } catch (e) {
      if (controller.signal.aborted || seq !== seqRef.current) return;
      setError(e instanceof Error ? e.message : "加载失败");
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }, []);

  // 没有 SSR 数据时才自取；有就先用，不重复拉。
  useEffect(() => {
    if (initialLatest) return;
    void load(1);
  }, [initialLatest, load]);

  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  useEffect(() => {
    if (typeof EventSource === "undefined") return;
    const es = new EventSource("/api/hotspots/stream");
    const onNews = () => {
      if (pageRef.current === 1) void load(1);
      else setStale(true);
    };
    es.addEventListener("news-event", onNews);
    es.addEventListener("news-brief", onNews);
    return () => {
      es.removeEventListener("news-event", onNews);
      es.removeEventListener("news-brief", onNews);
      es.close();
    };
  }, [load]);

  const total = latest?.total ?? 0;
  const limit = latest?.limit ?? 20;
  const hasPrev = page > 1;
  const hasNext = latest?.hasMore ?? false;

  return (
    <section aria-labelledby="news-latest">
      <h2 id="news-latest" className="text-lg font-semibold">
        最新资讯
      </h2>
      <p className="mt-1 text-sm text-zinc-500">
        最近收录的原始资讯，<strong>不随上方日期切换</strong>；保留 {latest?.retentionDays ?? 90}{" "}
        天，只有摘录与原文链接，不含模型摘要。
      </p>

      {error && (
        <div role="alert" className="mt-3 rounded bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
          <button type="button" onClick={() => void load(page)} className="ml-2 underline">
            重试
          </button>
        </div>
      )}

      {loading && <p className="mt-3 text-sm text-zinc-500">加载中…</p>}

      {stale && (
        <button
          type="button"
          onClick={() => void load(1)}
          className="mt-3 rounded bg-blue-50 px-3 py-1.5 text-sm text-blue-700"
        >
          有新资讯，回到最新
        </button>
      )}

      {!loading && !error && latest && latest.items.length === 0 ? (
        <p className="mt-3 text-sm text-zinc-500">留存期内还没有资讯。</p>
      ) : null}

      <ul className="mt-3 space-y-3">
        {(latest?.items ?? []).map((item) => {
          const url = item.sources[0]?.url ?? null;
          return (
            <li key={item.id} data-testid="latest-item" className="rounded border border-zinc-200 p-3">
              {url ? (
                <a
                  href={url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-sm font-medium text-blue-700 underline"
                >
                  {item.title}
                </a>
              ) : (
                <p className="text-sm font-medium">{item.title}</p>
              )}
              <p className="mt-1 text-xs text-zinc-500">
                {item.source} · {item.publishedAt ? stamp(item.publishedAt) : "发布时间未知"}
              </p>
              {item.sources.length > 1 && (
                <p className="mt-1 text-xs text-zinc-500">
                  多来源：{item.sources.map((s) => s.source).join("、")}
                </p>
              )}
              {item.tags.length > 0 && (
                <p className="mt-1 text-xs text-zinc-500">{item.tags.map((t) => t.name).join("、")}</p>
              )}
              <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-zinc-700">{item.summary}</p>
            </li>
          );
        })}
      </ul>

      {(hasPrev || hasNext) && (
        <div className="mt-4 flex items-center gap-3 text-sm">
          <button
            type="button"
            onClick={() => void load(page - 1)}
            disabled={!hasPrev}
            className="rounded border border-zinc-300 px-2 py-1 disabled:opacity-40"
          >
            上一页
          </button>
          <span className="text-zinc-600">
            第 {page} 页 · 共 {total} 条
          </span>
          <button
            type="button"
            onClick={() => void load(page + 1)}
            disabled={!hasNext}
            className="rounded border border-zinc-300 px-2 py-1 disabled:opacity-40"
          >
            下一页
          </button>
          <span className="text-xs text-zinc-400">（每页 {limit} 条）</span>
        </div>
      )}
    </section>
  );
}
