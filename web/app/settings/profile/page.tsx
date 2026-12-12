"use client";

// R22 / A6：全局个人档案设置页
// 只编辑白名单字段；每项显示来源与最近修改时间；清空恢复新手默认值。

import { useCallback, useEffect, useState } from "react";

type Profile = {
  id: string;
  experienceLevel: "beginner" | "intermediate" | "advanced";
  explanationStyle: "plain_language" | "balanced" | "professional";
  responseVerbosity: "concise" | "balanced" | "detailed";
  preferredLanguage: string;
  explainJargon: boolean;
  showEvidence: boolean;
  showCounterEvidence: boolean;
  investmentHorizon: string | null;
  riskTolerance: string | null;
  maxDrawdownPct: number | null;
  productRestrictions: string[];
  version: number;
  updatedAt: string | null;
  degraded?: boolean;
};

type Change = {
  id: string;
  field: string;
  oldValue: string | null;
  newValue: string | null;
  source: string;
  status: string;
  reason: string | null;
  createdAt: string;
  appliedAt: string | null;
};

const FIELD_LABEL: Record<string, string> = {
  experienceLevel: "经验水平",
  explanationStyle: "解释方式",
  responseVerbosity: "回答篇幅",
  preferredLanguage: "语言",
  explainJargon: "解释术语",
  showEvidence: "展示证据",
  showCounterEvidence: "展示反证／风险",
  investmentHorizon: "投资期限",
  riskTolerance: "风险承受",
  maxDrawdownPct: "最大可接受回撤（%）",
  communicationPrefs: "表达偏好",
  productRestrictions: "产品限制",
};

const SOURCE_LABEL: Record<string, string> = {
  explicit: "对话显式指令",
  model: "模型建议",
  web: "设置页",
  system: "系统",
};

function fmt(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString("zh-CN");
}

export default function ProfileSettingsPage() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [changes, setChanges] = useState<Change[]>([]);
  const [pending, setPending] = useState<{ id: string; field: string; newValue: string | null; createdAt: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<"save" | "reset" | `pending:${string}` | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [draft, setDraft] = useState<Record<string, unknown>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const r = await fetch("/api/profile", { cache: "no-store" });
      if (!r.ok) throw new Error(`加载失败（${r.status}）`);
      const data = (await r.json()) as { profile: Profile; changes: Change[]; pending: typeof pending };
      setProfile(data.profile);
      setChanges(data.changes ?? []);
      setPending(data.pending ?? []);
      setDraft({});
    } catch (e) {
      setError(e instanceof Error ? e.message : "加载失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const value = <T,>(key: keyof Profile, fallback: T): T =>
    (key in draft ? draft[key as string] : profile?.[key]) as T ?? fallback;

  const setValue = (key: string, v: unknown) => setDraft((d) => ({ ...d, [key]: v }));

  const save = async () => {
    const updates = Object.entries(draft).map(([field, v]) => ({ field, value: v }));
    if (updates.length === 0) {
      setNotice("没有修改");
      return;
    }
    setBusy("save");
    setError(null);
    setNotice(null);
    try {
      const r = await fetch("/api/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ updates }),
      });
      const data = (await r.json()) as { error?: string; profile?: Profile };
      if (!r.ok) throw new Error(data.error ?? `保存失败（${r.status}）`);
      setProfile(data.profile ?? null);
      setDraft({});
      setNotice("已保存，下一轮对话和新会话立即生效");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存失败");
    } finally {
      setBusy(null);
    }
  };

  const reset = async () => {
    if (!window.confirm("恢复新手默认值？修改历史会保留，可在下方审计记录查看。")) return;
    setBusy("reset");
    setError(null);
    try {
      const r = await fetch("/api/profile", { method: "DELETE" });
      if (!r.ok) throw new Error(`恢复失败（${r.status}）`);
      setNotice("已恢复新手默认值");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "恢复失败");
    } finally {
      setBusy(null);
    }
  };

  const decidePending = async (id: string, apply: boolean) => {
    setBusy(`pending:${id}`);
    setError(null);
    try {
      const r = await fetch("/api/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(apply ? { applyPendingId: id } : { rejectPendingId: id }),
      });
      const data = (await r.json()) as { error?: string };
      if (!r.ok) throw new Error(data.error ?? "操作失败");
      setNotice(apply ? "已记住这条建议" : "已忽略这条建议");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "操作失败");
    } finally {
      setBusy(null);
    }
  };

  if (loading) {
    return <main className="mx-auto max-w-3xl px-4 py-8 text-sm text-zinc-500">加载档案…</main>;
  }

  return (
    <main className="mx-auto max-w-3xl px-4 py-8">
      <div className="mb-6 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold">个人档案</h1>
          <p className="mt-1 text-sm text-zinc-500">
            默认是投资新手，只调整表达和用户明确提供的约束；新手不等于保守型。档案只保存在本机。
          </p>
        </div>
        <span className="shrink-0 rounded-full bg-zinc-100 px-3 py-1 text-xs text-zinc-600">
          v{profile?.version ?? 1}
        </span>
      </div>

      {error && (
        <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      )}
      {notice && <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{notice}</div>}
      {profile?.degraded && (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          档案读取失败，当前按新手默认值运行；聊天不受影响。
        </div>
      )}

      {pending.length > 0 && (
        <section className="mb-6 rounded-xl border border-amber-200 bg-amber-50 p-4">
          <h2 className="text-sm font-semibold text-amber-900">待确认建议</h2>
          <p className="mt-1 text-xs text-amber-800">模型推测的偏好不会自动生效，也不会注入下一轮。</p>
          <ul className="mt-3 space-y-2">
            {pending.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 text-sm">
                <span>
                  {FIELD_LABEL[p.field] ?? p.field}：{p.newValue ?? "清除"}（{fmt(p.createdAt)}）
                </span>
                <span className="flex gap-2">
                  <button
                    className="rounded border border-zinc-300 px-2 py-1 text-xs"
                    disabled={busy !== null}
                    onClick={() => void decidePending(p.id, true)}
                  >
                    {busy === `pending:${p.id}` ? "处理中…" : "记住"}
                  </button>
                  <button
                    className="rounded border border-zinc-300 px-2 py-1 text-xs"
                    disabled={busy !== null}
                    onClick={() => void decidePending(p.id, false)}
                  >
                    {busy === `pending:${p.id}` ? "处理中…" : "忽略"}
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="space-y-4 rounded-xl border border-zinc-200 bg-white p-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="text-sm">
            <span className="mb-1 block text-zinc-600">经验水平</span>
            <select className="w-full rounded-lg border border-zinc-300 px-3 py-2" value={value("experienceLevel", "beginner")} onChange={(e) => setValue("experienceLevel", e.target.value)}>
              <option value="beginner">投资新手</option>
              <option value="intermediate">有一定基础</option>
              <option value="advanced">有经验投资者</option>
            </select>
          </label>
          <label className="text-sm">
            <span className="mb-1 block text-zinc-600">解释方式</span>
            <select className="w-full rounded-lg border border-zinc-300 px-3 py-2" value={value("explanationStyle", "plain_language")} onChange={(e) => setValue("explanationStyle", e.target.value)}>
              <option value="plain_language">通俗解释术语</option>
              <option value="balanced">适度专业</option>
              <option value="professional">专业术语</option>
            </select>
          </label>
          <label className="text-sm">
            <span className="mb-1 block text-zinc-600">回答篇幅</span>
            <select className="w-full rounded-lg border border-zinc-300 px-3 py-2" value={value("responseVerbosity", "balanced")} onChange={(e) => setValue("responseVerbosity", e.target.value)}>
              <option value="concise">简洁</option>
              <option value="balanced">适中</option>
              <option value="detailed">详细</option>
            </select>
          </label>
          <label className="text-sm">
            <span className="mb-1 block text-zinc-600">投资期限（可留空）</span>
            <select className="w-full rounded-lg border border-zinc-300 px-3 py-2" value={value("investmentHorizon", "") ?? ""} onChange={(e) => setValue("investmentHorizon", e.target.value || null)}>
              <option value="">未提供</option>
              <option value="short_term">短期</option>
              <option value="medium_term">中期</option>
              <option value="long_term">长期</option>
            </select>
          </label>
          <label className="text-sm">
            <span className="mb-1 block text-zinc-600">风险承受（可留空）</span>
            <select className="w-full rounded-lg border border-zinc-300 px-3 py-2" value={value("riskTolerance", "") ?? ""} onChange={(e) => setValue("riskTolerance", e.target.value || null)}>
              <option value="">未提供</option>
              <option value="conservative">稳健／低风险</option>
              <option value="balanced">平衡／中等风险</option>
              <option value="aggressive">进取／较高风险</option>
            </select>
          </label>
          <label className="text-sm">
            <span className="mb-1 block text-zinc-600">最大可接受回撤（%）</span>
            <input
              type="number"
              min={0}
              max={100}
              step="0.1"
              className="w-full rounded-lg border border-zinc-300 px-3 py-2"
              value={value<number | null>("maxDrawdownPct", null) ?? ""}
              onChange={(e) => setValue("maxDrawdownPct", e.target.value === "" ? null : Number(e.target.value))}
            />
          </label>
        </div>

        <div className="flex flex-wrap gap-4 text-sm">
          {([
            ["explainJargon", "解释术语"],
            ["showEvidence", "展示证据"],
            ["showCounterEvidence", "展示反证／风险"],
          ] as const).map(([key, label]) => (
            <label key={key} className="flex items-center gap-2">
              <input type="checkbox" checked={Boolean(value(key, true))} onChange={(e) => setValue(key, e.target.checked)} />
              {label}
            </label>
          ))}
        </div>

        <div className="flex flex-wrap gap-2 pt-2">
          <button
            className="rounded-lg bg-zinc-900 px-4 py-2 text-sm text-white disabled:opacity-50"
            disabled={busy !== null}
            onClick={() => void save()}
          >
            {busy === "save" ? "保存中…" : "保存"}
          </button>
          <button
            className="rounded-lg border border-zinc-300 px-4 py-2 text-sm disabled:opacity-50"
            disabled={busy !== null}
            onClick={() => void reset()}
          >
            {busy === "reset" ? "恢复中…" : "恢复新手默认值"}
          </button>
          <a className="rounded-lg border border-zinc-300 px-4 py-2 text-sm" href="/chat">
            返回对话
          </a>
        </div>
      </section>

      <section className="mt-8">
        <h2 className="text-sm font-semibold">修改历史</h2>
        <p className="mt-1 text-xs text-zinc-500">只记录白名单字段；每条都带来源和时间。</p>
        <div className="mt-3 overflow-hidden rounded-xl border border-zinc-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-zinc-50 text-xs text-zinc-500">
              <tr>
                <th className="px-3 py-2">时间</th>
                <th className="px-3 py-2">字段</th>
                <th className="px-3 py-2">变更</th>
                <th className="px-3 py-2">来源</th>
                <th className="px-3 py-2">状态</th>
              </tr>
            </thead>
            <tbody>
              {changes.length === 0 ? (
                <tr>
                  <td className="px-3 py-4 text-zinc-500" colSpan={5}>
                    暂无修改记录
                  </td>
                </tr>
              ) : (
                changes.map((c) => (
                  <tr key={c.id} className="border-t border-zinc-100">
                    <td className="px-3 py-2 text-xs text-zinc-500">{fmt(c.appliedAt ?? c.createdAt)}</td>
                    <td className="px-3 py-2">{FIELD_LABEL[c.field] ?? c.field}</td>
                    <td className="max-w-[260px] truncate px-3 py-2 text-xs" title={`${c.oldValue ?? "—"} → ${c.newValue ?? "—"}`}>
                      {c.oldValue ?? "—"} → {c.newValue ?? "—"}
                    </td>
                    <td className="px-3 py-2 text-xs">{SOURCE_LABEL[c.source] ?? c.source}</td>
                    <td className="px-3 py-2 text-xs">
                      {c.status === "applied" ? "已生效" : c.status === "pending" ? "待确认" : "已忽略"}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
