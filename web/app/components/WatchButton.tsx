"use client";

// 详情页自选按钮：加入/移除关注（Watchlist type=fund）。操作有可见 pending，失败如实提示且不翻转本地状态。
import { useEffect, useState } from "react";

export default function WatchButton({
  type,
  code,
  name,
  initialWatched = null,
}: {
  type: string;
  code: string;
  name: string;
  initialWatched?: boolean | null;
}) {
  const [watched, setWatched] = useState<boolean | null>(initialWatched);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // P3-4：探测失败保持未知态（watched 仍为 null），另存探测错误与重试序号。
  const [probeError, setProbeError] = useState<string | null>(null);
  const [probeSeq, setProbeSeq] = useState(0);

  useEffect(() => {
    setWatched(initialWatched);
    setProbeError(null);
    setError(null);
  }, [initialWatched]);

  useEffect(() => {
    if (initialWatched !== null) return;
    let alive = true;
    setProbeError(null);
    setError(null);
    fetch("/api/watchlist")
      .then((r) => {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      })
      .then((b: { items?: { type: string; code: string }[] }) => {
        if (!alive) return;
        setWatched(Boolean(b.items?.some((x) => x.type === type && x.code === code)));
        setProbeError(null);
      })
      .catch((e: unknown) => {
        if (!alive) return;
        // 探测失败不能当成“未关注”：保持 watched 未知，如实报错并让用户重试。
        setProbeError(`关注状态读取失败${e instanceof Error && e.message ? `（${e.message}）` : ""}，请重试`);
      });
    return () => {
      alive = false;
    };
  }, [type, code, initialWatched, probeSeq]);

  const toggle = async () => {
    if (pending || watched === null) return;
    setPending(true);
    setError(null);
    try {
      const res = watched
        ? await fetch(`/api/watchlist?type=${type}&code=${code}`, { method: "DELETE" })
        : await fetch("/api/watchlist", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ type, code, name }),
          });
      if (!res.ok) {
        const b = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(b.error ?? `HTTP ${res.status}`);
      }
      setWatched(!watched);
    } catch (e) {
      setError(e instanceof Error ? e.message : "操作失败");
    } finally {
      setPending(false);
    }
  };

  const probeFailed = watched === null && probeError !== null;

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {probeFailed ? (
        <>
          <button
            type="button"
            onClick={() => setProbeSeq((n) => n + 1)}
            className="ui-btn ui-btn-sm ui-btn-secondary"
          >
            重试读取关注状态
          </button>
          <span role="alert" className="text-xs text-red-600">{probeError}</span>
        </>
      ) : (
        <>
          <button
            type="button"
            onClick={() => void toggle()}
            disabled={pending || watched === null}
            className={"ui-btn ui-btn-sm " + (watched ? "ui-btn-rose" : "ui-btn-secondary")}
            aria-pressed={watched ?? undefined}
          >
            {pending ? "处理中…" : watched ? "★ 已自选" : "☆ 加自选"}
          </button>
          {error && <span role="alert" className="text-xs text-red-600">{error}</span>}
        </>
      )}
    </span>
  );
}
