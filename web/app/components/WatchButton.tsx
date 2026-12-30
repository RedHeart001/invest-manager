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

  useEffect(() => {
    setWatched(initialWatched);
  }, [initialWatched]);

  useEffect(() => {
    if (initialWatched !== null) return;
    let alive = true;
    fetch("/api/watchlist")
      .then((r) => {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      })
      .then((b: { items?: { type: string; code: string }[] }) => {
        if (!alive) return;
        setWatched(Boolean(b.items?.some((x) => x.type === type && x.code === code)));
      })
      .catch(() => {
        if (alive) setWatched(false);
      });
    return () => {
      alive = false;
    };
  }, [type, code, initialWatched]);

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

  return (
    <span className="inline-flex items-center gap-2">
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
    </span>
  );
}
