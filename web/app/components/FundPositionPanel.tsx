"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import type { FundPositionView } from "@/lib/fund-portfolio";
import { beijingDateOf } from "@/lib/time";

type Props = { initialItems: FundPositionView[]; onChanged?: () => void };

function todayBeijing(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" }).format(new Date());
}

function displayDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", dateStyle: "medium" }).format(d);
}

/** 手动录入/修改/删除基金持仓。只记录用户确认的数据，无自动同步。 */
export default function FundPositionPanel({ initialItems, onChanged }: Props) {
  const router = useRouter();
  const [items, setItems] = useState(initialItems);
  const [code, setCode] = useState("");
  const [shares, setShares] = useState("");
  const [avgCost, setAvgCost] = useState("");
  const [confirmedAt, setConfirmedAt] = useState(todayBeijing);
  const [note, setNote] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => setItems(initialItems), [initialItems]);

  function resetForm() {
    setCode(""); setShares(""); setAvgCost(""); setConfirmedAt(todayBeijing()); setNote("");
    setEditing(null); setError(null);
  }

  function startEdit(item: FundPositionView) {
    setEditing(item.code);
    setCode(item.code);
    setShares(String(item.shares));
    setAvgCost(item.avgCost == null ? "" : String(item.avgCost));
    // 库里的 confirmedAt 是 UTC 瞬间；“YYYY-MM-DD”必须按北京日界回填，不能用 UTC 日期。
    // 例如 2026-12-29T00:00:00+08:00 存为 2026-12-28T16:00:00Z，取 UTC 会少一天。
    const stored = new Date(item.confirmedAt);
    setConfirmedAt(Number.isNaN(stored.getTime()) ? todayBeijing() : beijingDateOf(stored));
    setNote(item.note ?? "");
    setError(null); setMessage(null);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null); setMessage(null);
    const sharesNum = Number(shares);
    const avgCostNum = avgCost.trim() === "" ? null : Number(avgCost);
    if (!/^\d{6}$/.test(code.trim())) { setError("基金代码必须是 6 位数字"); return; }
    if (!Number.isFinite(sharesNum) || sharesNum <= 0) { setError("持有份额必须是大于 0 的数字"); return; }
    if (avgCostNum != null && (!Number.isFinite(avgCostNum) || avgCostNum <= 0)) {
      setError("平均成本必须是大于 0 的数字，或留空"); return;
    }
    if (!confirmedAt) { setError("请选择确认日期"); return; }
    setBusy(true);
    try {
      const res = await fetch("/api/funds/positions", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: code.trim(),
          shares: sharesNum,
          avgCost: avgCostNum,
          confirmedAt: `${confirmedAt}T00:00:00+08:00`,
          note: note.trim() || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "持仓保存失败");
      setItems((prev) => [data.item as FundPositionView, ...prev.filter((p) => p.code !== data.item.code)]);
      setMessage(`已保存 ${data.item.code} 的持仓`);
      resetForm();
      onChanged?.();
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "持仓保存失败");
    } finally {
      setBusy(false);
    }
  }

  async function remove(item: FundPositionView) {
    if (!window.confirm(`删除 ${item.code} 的手动持仓记录？`)) return;
    setBusy(true); setError(null); setMessage(null);
    try {
      const res = await fetch(`/api/funds/positions?code=${encodeURIComponent(item.code)}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "删除失败");
      setItems((prev) => prev.filter((p) => p.code !== item.code));
      if (editing === item.code) resetForm();
      setMessage(`已删除 ${item.code} 的持仓`);
      onChanged?.();
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "删除失败");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4">
      <h2 className="text-lg font-semibold text-slate-900">手动持仓</h2>
      <p className="mt-1 text-sm text-slate-600">
        只记录你确认过的份额与平均成本；不连接交易账户，不自动同步。留空平均成本时不会计算成本占比。记录持仓只用于集中度提示，不代表实际市值占比。
      </p>

      {items.length === 0 ? (
        <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          尚未录入持仓。空表不等于确认零持仓；建议相关适配会先询问，而不是假设你没有持仓。
        </p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead className="border-b border-slate-200 text-slate-500">
              <tr><th className="py-2 pr-3">基金</th><th className="py-2 pr-3">份额</th><th className="py-2 pr-3">平均成本</th><th className="py-2 pr-3">确认日期</th><th className="py-2 pr-3">备注</th><th className="py-2">操作</th></tr>
            </thead>
            <tbody>
              {items.map((p) => (
                <tr key={p.code} className="border-b border-slate-100">
                  <td className="py-2 pr-3"><a className="font-medium text-blue-700 hover:underline" href={`/funds/${p.code}`}>{p.code}</a></td>
                  <td className="py-2 pr-3">{p.shares}</td>
                  <td className="py-2 pr-3">{p.avgCost == null ? "未填" : p.avgCost}</td>
                  <td className="py-2 pr-3">{displayDate(p.confirmedAt)}</td>
                  <td className="max-w-[140px] truncate py-2 pr-3" title={p.note ?? ""}>{p.note || "—"}</td>
                  <td className="whitespace-nowrap py-2">
                    <button type="button" disabled={busy} onClick={() => startEdit(p)} className="mr-2 text-blue-700 hover:underline">编辑</button>
                    <button type="button" disabled={busy} onClick={() => remove(p)} className="text-red-600 hover:underline">删除</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <form onSubmit={submit} className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-6 lg:items-end">
        <label className="text-sm text-slate-700">基金代码<input value={code} onChange={(e) => setCode(e.target.value)} disabled={editing !== null || busy} inputMode="numeric" maxLength={6} placeholder="如 110011" className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 disabled:bg-slate-100" /></label>
        <label className="text-sm text-slate-700">持有份额<input value={shares} onChange={(e) => setShares(e.target.value)} disabled={busy} inputMode="decimal" placeholder="必须大于 0" className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5" /></label>
        <label className="text-sm text-slate-700">平均成本<input value={avgCost} onChange={(e) => setAvgCost(e.target.value)} disabled={busy} inputMode="decimal" placeholder="可留空" className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5" /></label>
        <label className="text-sm text-slate-700">确认日期<input type="date" value={confirmedAt} onChange={(e) => setConfirmedAt(e.target.value)} disabled={busy} className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5" /></label>
        <label className="text-sm text-slate-700">备注<input value={note} onChange={(e) => setNote(e.target.value)} disabled={busy} maxLength={200} placeholder="可选" className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5" /></label>
        <div className="flex gap-2">
          <button type="submit" disabled={busy} className="rounded-lg bg-slate-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-50">{editing ? "更新持仓" : "保存持仓"}</button>
          {editing && <button type="button" disabled={busy} onClick={resetForm} className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700">取消</button>}
        </div>
      </form>
      {error && <p role="alert" className="mt-2 rounded-lg bg-red-50 p-2 text-sm text-red-700">{error}</p>}
      {message && <p role="status" className="mt-2 rounded-lg bg-emerald-50 p-2 text-sm text-emerald-800">{message}</p>}
    </section>
  );
}
