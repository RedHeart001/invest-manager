"use client";

// 智能助手聊天界面（PLAN M4）：会话列表 + 流式回复（Markdown 渲染）+ 工具状态透明化（R5）
// LLM 未配置时展示明确指引（llm_not_configured 错误事件）

import { useCallback, useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { classifyStreamExit } from "@/lib/chat-stream-exit";
import { parseStoredSummary, DECISION_CARD_KEYS, type StoredSummary } from "@/lib/chat-summary-view";

// P2-6：warn／remember／research 是系统提示，不属于助手正文；用独立 notice 语义标记，
// 不再靠 role==="assistant" 或内容前缀区分，后续 delta 也就不会拼进提示。
type ChatNotice = "warn" | "remember" | "research" | "research-failed";

type ChatItem = {
  id: number;
  // 批3：`card` 是纯前端形态（摘要卡），DB 的 role 仍只有 user|assistant|tool。
  // P2-6：`notice` 同为纯前端系统提示（告警／记忆提示／研报推送），不落库、历史回放不产生。
  role: "user" | "assistant" | "tool" | "card" | "notice";
  content: string;
  chips?: string[];
  // 卡片项专用：成功时有 summary；失败时有 summaryError（正文照旧完整）。
  summary?: StoredSummary;
  summaryError?: string;
  pending?: boolean;
  notice?: ChatNotice;
};

// B5：稳定 key——每条消息创建时分配递增 id，流式追加不再靠数组下标定位
let msgSeq = 0;
function mkMsg(
  role: ChatItem["role"],
  content: string,
  extra?: Omit<ChatItem, "id" | "role" | "content">,
): ChatItem {
  return { id: msgSeq++, role, content, ...extra };
}

type SessionItem = { id: string; title: string; messageCount: number };

const TOOL_LABEL: Record<string, string> = {
  search_products: "搜索产品",
  get_quote: "查询行情",
  get_kline: "查询走势",
  get_hotspots: "查询热点",
  get_fund_holdings: "查询基金重仓",
  get_phase_analysis: "阶段分析",
  load_skill: "加载技能指引",
};

// Markdown 渲染样式：克制排版——统一标题/段距/列表，表头浅底、数字列右对齐等宽、长链接可换行
function plainText(node: React.ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(plainText).join("");
  if (node && typeof node === "object" && "props" in node) {
    const props = (node as { props?: { children?: React.ReactNode } }).props;
    return plainText(props?.children);
  }
  return "";
}

// 纯数字/金额/百分比/带常见单位的数值单元格：右对齐 + 等宽数字
const NUMERIC_CELL_RE =
  /^[+-]?[¥￥$]?\d[\d,]*(?:\.\d+)?\s*(?:%|％|倍|bp|BP|元|万元|亿元|万|亿)?$/;
function isNumericCell(children: React.ReactNode): boolean {
  const text = plainText(children).trim();
  return text.length > 0 && NUMERIC_CELL_RE.test(text);
}

const mdComponents = {
  h1: (props: React.ComponentProps<"h1">) => (
    <h1
      className="mt-3.5 mb-1.5 text-base font-semibold leading-snug tracking-tight text-ink first:mt-0"
      {...props}
    />
  ),
  h2: (props: React.ComponentProps<"h2">) => (
    <h2
      className="mt-3.5 mb-1.5 text-[15px] font-semibold leading-snug tracking-tight text-ink first:mt-0"
      {...props}
    />
  ),
  h3: (props: React.ComponentProps<"h3">) => (
    <h3 className="mt-3 mb-1 text-sm font-semibold leading-snug text-ink first:mt-0" {...props} />
  ),
  p: (props: React.ComponentProps<"p">) => (
    <p className="my-1.5 leading-relaxed first:mt-0 last:mb-0" {...props} />
  ),
  ul: (props: React.ComponentProps<"ul">) => (
    <ul className="my-1.5 list-disc space-y-0.5 pl-5 marker:text-muted/80" {...props} />
  ),
  ol: (props: React.ComponentProps<"ol">) => (
    <ol className="my-1.5 list-decimal space-y-0.5 pl-5 marker:text-muted/80" {...props} />
  ),
  li: (props: React.ComponentProps<"li">) => (
    <li className="pl-0.5 leading-relaxed [&>p]:my-0" {...props} />
  ),
  blockquote: (props: React.ComponentProps<"blockquote">) => (
    <blockquote
      className="my-2 rounded-r-lg border-l-2 border-brand/40 bg-page py-1.5 pl-3 pr-2 text-muted [&>p]:my-0"
      {...props}
    />
  ),
  code: (props: React.ComponentProps<"code">) => (
    <code
      className="rounded bg-page px-1 py-0.5 font-mono text-[12px] text-ink [overflow-wrap:anywhere]"
      {...props}
    />
  ),
  pre: (props: React.ComponentProps<"pre">) => (
    <pre
      className="my-2.5 overflow-x-auto rounded-xl border border-line bg-page p-3 font-mono text-[12px] leading-relaxed text-ink [&>code]:break-normal [&>code]:bg-transparent [&>code]:p-0"
      {...props}
    />
  ),
  a: (props: React.ComponentProps<"a">) => (
    <a
      className="font-medium text-brand underline decoration-blue-200 underline-offset-2 [overflow-wrap:anywhere] hover:decoration-blue-500"
      target="_blank"
      rel="noreferrer"
      {...props}
    />
  ),
  table: (props: React.ComponentProps<"table">) => (
    <div className="my-2.5 overflow-x-auto rounded-lg border border-line">
      <table className="w-full border-collapse text-left text-[13px]" {...props} />
    </div>
  ),
  th: ({ align, className, ...props }: React.ComponentProps<"th">) => (
    <th
      align={align}
      className={
        "whitespace-nowrap border-b border-line bg-page px-2.5 py-1.5 text-xs font-medium text-muted " +
        (align === "right" ? "text-right " : align === "center" ? "text-center " : "text-left ") +
        (className ?? "")
      }
      {...props}
    />
  ),
  td: ({ align, className, children, ...props }: React.ComponentProps<"td">) => {
    const numeric = isNumericCell(children);
    return (
      <td
        align={align}
        className={
          "border-b border-line px-2.5 py-1.5 align-top text-ink " +
          (align === "right" || numeric ? "text-right " : align === "center" ? "text-center " : "") +
          (numeric ? "whitespace-nowrap font-mono tabular-nums " : "") +
          (className ?? "")
        }
        {...props}
      >
        {children}
      </td>
    );
  },
  strong: (props: React.ComponentProps<"strong">) => (
    <strong className="font-semibold text-ink" {...props} />
  ),
};

// 批3：结构化摘要卡九分区的中文标签。顺序即渲染顺序（结论 → 下一步）。
const CARD_LABELS: Record<(typeof DECISION_CARD_KEYS)[number], string> = {
  conclusion: "结论",
  fit: "用户适配",
  known: "已知信息",
  missing: "缺失信息",
  evidence: "关键证据",
  alternatives: "备选方案",
  risks: "主要风险",
  invalidatedBy: "失效条件",
  nextSteps: "下一步",
};

// 摘要卡降噪（任务 task-4）：「决策要点」直接展示核心项，其余依据默认折叠在「更多依据」。
// 两组并集仍覆盖全部九分区，不新增事实。
const CARD_CORE_KEYS: readonly (typeof DECISION_CARD_KEYS)[number][] = [
  "conclusion",
  "fit",
  "risks",
  "nextSteps",
];
const CARD_MORE_KEYS: readonly (typeof DECISION_CARD_KEYS)[number][] = [
  "known",
  "missing",
  "evidence",
  "alternatives",
  "invalidatedBy",
];

type CardSection = {
  key: (typeof DECISION_CARD_KEYS)[number];
  label: string;
  items: string[];
};

function cardSections(
  summary: StoredSummary,
  keys: readonly (typeof DECISION_CARD_KEYS)[number][],
): CardSection[] {
  const card = (summary.card ?? {}) as unknown as Record<string, unknown>;
  return keys
    .map((k) => {
      const v = card[k];
      const items = Array.isArray(v) ? (v as string[]) : typeof v === "string" && v.trim() ? [v] : [];
      return { key: k, label: CARD_LABELS[k], items };
    })
    .filter((s) => s.items.length > 0);
}

function CardSectionGrid({ sections }: { sections: CardSection[] }) {
  return (
    <div className="grid grid-cols-1 gap-x-5 gap-y-3 sm:grid-cols-2">
      {sections.map((s) => (
        <div
          key={s.key}
          className={s.items.length > 1 || s.key === "conclusion" ? "sm:col-span-2" : ""}
        >
          <p className="text-[11px] font-medium tracking-wide text-muted">{s.label}</p>
          {s.items.length === 1 ? (
            <p
              className={
                "mt-0.5 leading-relaxed " +
                (s.key === "conclusion" ? "text-sm font-medium text-ink" : "text-ink")
              }
            >
              {s.items[0]}
            </p>
          ) : (
            <ul className="mt-0.5 list-disc space-y-0.5 pl-4 leading-relaxed marker:text-muted/80">
              {s.items.map((it, i) => (
                <li key={i}>{it}</li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </div>
  );
}

// 品牌小图标（内联 SVG，无外部资源）：上升趋势线
function BrandMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M4 17.5 9.5 12l3.5 3 7-8" />
      <path d="M14.5 7H20v5.5" />
    </svg>
  );
}

// 空态三个基金向建议问题：点击只填入输入框，不自动发送
const SUGGESTED_QUESTIONS = [
  "分析一下 110022 的近期走势",
  "110022 重仓了哪些股票？",
  "最近有哪些基金相关的热点？",
];

/**
 * 决策要点卡（批3，task-4 降噪）：纯 div，**不复用 react-markdown**——
 * 卡片内容是模型输出的结构化字段，再当 markdown 渲染一遍只会引入新的注入面。
 * 核心项直接展示；已知/缺失/证据/备选/失效条件折叠在原生 <details>「更多依据」里。
 * 空分区不渲染：用户关掉「展示反证／风险」时正文本来就没有风险段，卡片自动一致。
 */
function SummaryCard({ summary }: { summary: StoredSummary }) {
  const asOf = typeof summary.asOf === "string" ? summary.asOf : "";
  const coreSections = cardSections(summary, CARD_CORE_KEYS);
  const moreSections = cardSections(summary, CARD_MORE_KEYS);
  if (coreSections.length === 0 && moreSections.length === 0) return null;
  return (
    <section
      aria-label="决策要点"
      className="w-full rounded-xl border border-line bg-white px-4 py-3 text-[13px] text-ink shadow-sm"
    >
      <div className="mb-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-line pb-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink">
          <span aria-hidden="true" className="h-3.5 w-1 rounded-full bg-brand" />
          决策要点
        </span>
        {asOf && (
          <span className="text-[11px] tabular-nums text-muted/80">
            {asOf.slice(0, 16).replace("T", " ")}
          </span>
        )}
      </div>
      {coreSections.length > 0 && <CardSectionGrid sections={coreSections} />}
      {moreSections.length > 0 && (
        <details className="group mt-3 border-t border-line pt-2">
          <summary className="flex cursor-pointer list-none items-center gap-1.5 text-xs font-medium text-muted transition hover:text-ink [&::-webkit-details-marker]:hidden">
            <span aria-hidden="true" className="text-[10px] transition group-open:rotate-90">▸</span>
            更多依据
          </summary>
          <div className="mt-2.5">
            <CardSectionGrid sections={moreSections} />
          </div>
        </details>
      )}
      <p className="mt-3 border-t border-line pt-2 text-[11px] text-muted/80">
        按上方正文提炼，不新增事实
      </p>
    </section>
  );
}

// 工具过程降噪（任务 task-4）：把连续 tool 消息合并进原生 <details>，默认折叠；
// 折叠摘要给出步数与失败数，展开后逐条显示状态，流式期间仍显示「进行中」与当前一步。
function isFailedStep(chip: string): boolean {
  return / 失败(：|$)/.test(chip);
}

// 历史回放时从落库的工具结果 JSON 中保留失败信息（成功保持原有「完成」文案）。
function toolHistoryChip(name: string | undefined, content: string): string {
  const label = TOOL_LABEL[name ?? ""] ?? name ?? "工具";
  try {
    const parsed = JSON.parse(content) as { ok?: unknown; summary?: unknown } | null;
    if (parsed && typeof parsed === "object" && parsed.ok === false) {
      const summary = typeof parsed.summary === "string" ? parsed.summary.trim() : "";
      return `${label} 失败${summary ? `：${summary}` : ""}`;
    }
  } catch {
    // 非 JSON 旧记录：仅显示标签，不猜测结果
  }
  return `${label} 完成`;
}

function ToolSteps({ items }: { items: ChatItem[] }) {
  const chips = items.flatMap((it) => it.chips ?? []);
  if (chips.length === 0) return null;
  const failedCount = chips.filter(isFailedStep).length;
  const calling = chips.some((c) => c.startsWith("调用 "));
  return (
    <div className="flex min-w-0">
      <details className="group w-full min-w-0 rounded-xl border border-line bg-page/60 px-3 py-2 text-xs text-muted">
        <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-1 rounded outline-none focus-visible:ring-2 focus-visible:ring-brand [&::-webkit-details-marker]:hidden">
          <span aria-hidden="true" className="text-[10px] transition group-open:rotate-90">▸</span>
          <span className="font-medium text-muted">查看取数过程（{chips.length} 步）</span>
          {failedCount > 0 && (
            <span className="rounded-full border border-red-200 bg-red-50 px-1.5 py-0.5 text-[10px] font-medium leading-none text-red-600">
              {failedCount} 个查询失败
            </span>
          )}
          {calling && (
            <span className="inline-flex items-center gap-1.5 text-[11px] text-muted">
              <span aria-hidden="true" className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-400" />
              进行中…
            </span>
          )}
        </summary>
        <ul className="mt-2 space-y-1.5 border-t border-line pt-2">
          {chips.map((c, j) => {
            const failed = isFailedStep(c);
            const isCalling = c.startsWith("调用 ");
            return (
              <li key={j} className="flex items-start gap-2">
                <span
                  aria-hidden="true"
                  className={
                    "mt-1 h-1.5 w-1.5 shrink-0 rounded-full " +
                    (failed
                      ? "bg-red-500"
                      : isCalling
                        ? "animate-pulse bg-amber-400"
                        : "bg-emerald-500")
                  }
                />
                <span className={"min-w-0 flex-1 break-words " + (failed ? "text-red-600" : "text-muted")}>
                  {c}
                </span>
              </li>
            );
          })}
        </ul>
      </details>
    </div>
  );
}

export default function ChatUI({ initialInput }: { initialInput?: string }) {
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  // 研报推送按发起会话过滤（代码审查修复）：用 ref 避免订阅 effect 随会话重建
  const sessionIdRef = useRef<string | null>(null);
  useEffect(() => {
    sessionIdRef.current = sessionId;
  }, [sessionId]);
  const [items, setItems] = useState<ChatItem[]>([]);
  // R19：?prompt= 入口的预填只发生在挂载时；不自动发送，发送仍由用户确认
  const [input, setInput] = useState(initialInput ?? "");
  const [streaming, setStreaming] = useState(false);
  const [statusText, setStatusText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // R5/R16：会话列表与历史加载必须可见、失败必须可重试，不得静默呈空。
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [sessionsError, setSessionsError] = useState<string | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [deletingSessionId, setDeletingSessionId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  // C32：历史请求用序号＋AbortController 守卫，迟到的旧响应不得覆盖新会话。
  const historySeqRef = useRef(0);
  const historyAbortRef = useRef<AbortController | null>(null);
  // CR10-54：聊天流同样用序号＋AbortController 守卫；切换／新建／删除当前会话时作废旧流。
  const streamSeqRef = useRef(0);
  const streamAbortRef = useRef<AbortController | null>(null);

  const loadSessions = useCallback(async () => {
    setSessionsLoading(true);
    setSessionsError(null);
    try {
      const res = await fetch("/api/chat/sessions");
      // CR4/B3 同口径：fetch 对 4xx/5xx 不抛错，必须显式检查，否则失败会静默呈空。
      if (!res.ok) throw new Error(`会话列表加载失败（${res.status}）`);
      const body = await res.json();
      setSessions((body.sessions ?? []) as SessionItem[]);
    } catch (e) {
      setSessionsError(e instanceof Error ? e.message : "会话列表加载失败");
    } finally {
      setSessionsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  // 组件卸载时取消在途历史请求与聊天流（避免卸载后仍写状态）
  useEffect(() => {
    return () => {
      historyAbortRef.current?.abort();
      streamAbortRef.current?.abort();
      streamSeqRef.current += 1;
    };
  }, []);

  // 研报完成推送（P5：SSE 广播 → 会话内提示，PLAN"任务完成后在同一会话推送"）
  useEffect(() => {
    const es = new EventSource("/api/hotspots/stream");
    es.addEventListener("research", (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as {
          type: string;
          code: string;
          failed?: boolean;
          error?: string;
          rating?: string;
          summary?: string;
          bull?: string | null;
          bear?: string | null;
          risk?: string | null;
          asOf?: string;
          sessionIds?: string[];
        };
        // 只认领自己会话的推送（代码审查修复：跨会话串消息）
        const sid = sessionIdRef.current;
        if (!sid || !data.sessionIds?.includes(sid)) return;
        // CR5-2（2026-09-17 review）：失败分支此前不判别，一律走下方成功渲染 →
        // rating 缺失回落"中性"、summary 为空，把"研究失败"显示成"已完成·中性"。
        // 服务端失败广播带 failed=true（lib/research.ts 的 else 分支）。
        if (data.failed) {
          setItems((prev) => [
            ...prev,
            mkMsg(
              "notice",
              `⚠️ 深度研究未能完成（**${data.code}**）：${data.error ?? "未知原因"}\n\n可稍后在详情页「深度分析」区重试。`,
              { notice: "research-failed" },
            ),
          ]);
          return;
        }
        const extra = [
          data.bull ? `- 主要多方依据：${data.bull}` : "",
          data.bear ? `- 主要空方依据：${data.bear}` : "",
          data.risk ? `- 关键风险／缺口：${data.risk}` : "",
        ]
          .filter(Boolean)
          .join("\n");
        setItems((prev) => [
          ...prev,
          mkMsg(
            "notice",
            `📄 深度研究报告已完成：**${data.code}** 评级「${data.rating ?? "中性"}」${
              data.asOf ? `（截至 ${data.asOf}）` : ""
            }\n\n${data.summary ?? ""}${extra ? `\n\n${extra}` : ""}\n\n[查看完整研报 →](/product/${data.type}/${data.code}?from=chat#research)`,
            { notice: "research" },
          ),
        ]);
      } catch {
        // 忽略坏消息
      }
    });
    return () => es.close();
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [items, statusText]);

  // CR10-54：作废当前聊天流。切换／新建／删除当前会话必须先调用，
  // 否则旧流的 meta／delta／status 会写进新会话界面。
  const stopStream = useCallback(() => {
    streamSeqRef.current += 1;
    streamAbortRef.current?.abort();
    streamAbortRef.current = null;
    setStreaming(false);
    setStatusText(null);
  }, []);

  const openSession = useCallback(async (id: string) => {
    // CR10-54：先作废旧聊天流，再加载目标会话历史。
    stopStream();
    // 作废旧请求：A→B 快速切换时，A 的迟到响应不得覆盖 B。
    historyAbortRef.current?.abort();
    const controller = new AbortController();
    historyAbortRef.current = controller;
    const seq = ++historySeqRef.current;
    setSessionId(id);
    // 立即清空旧会话内容，避免把 A 的消息当成 B 的历史展示。
    setItems([]);
    setStatusText(null);
    setError(null);
    setHistoryError(null);
    setHistoryLoading(true);
    try {
      const res = await fetch(`/api/chat/sessions/${id}`, { signal: controller.signal });
      if (!res.ok) throw new Error(`加载会话失败（${res.status}）`);
      const body = await res.json();
      if (seq !== historySeqRef.current) return;
      const msgs = (body.messages ?? []) as {
        role: string;
        content: string;
        name?: string;
        summary?: unknown;
        toolCalls?: unknown;
      }[];
      const view: ChatItem[] = [];
      for (const m of msgs) {
        if (m.role === "tool") {
          view.push(mkMsg("tool", "", { chips: [toolHistoryChip(m.name, m.content)] }));
        } else {
          // 工具调用轮的空 assistant 占位不进正文：既不显示成「…」，也不打断连续取数过程分组
          if (m.role === "assistant" && !(m.content ?? "").trim() && m.toolCalls) continue;
          view.push(mkMsg(m.role as "user" | "assistant", m.content));
          // 批3：重放摘要卡。坏 JSON／未知 kind／更高版本一律 `null` ⇒ 不渲染、不报错
          // （卡片是派生视图，历史里没有它也不影响正文可读）。
          if (m.role === "assistant") {
            const s = parseStoredSummary(m.summary);
            if (s) view.push(mkMsg("card", "", { summary: s }));
          }
        }
      }
      setItems(view);
    } catch (e) {
      if (controller.signal.aborted || seq !== historySeqRef.current) return;
      setHistoryError(e instanceof Error ? e.message : "加载会话失败");
    } finally {
      if (seq === historySeqRef.current) setHistoryLoading(false);
    }
  }, [stopStream]);

  const newSession = useCallback(() => {
    // CR10-54：新建会话时作废在途聊天流，避免旧流写入空会话。
    stopStream();
    historyAbortRef.current?.abort();
    historySeqRef.current += 1;
    setHistoryLoading(false);
    setHistoryError(null);
    setSessionId(null);
    setItems([]);
    setStatusText(null);
    setError(null);
  }, [stopStream]);

  const removeSession = useCallback(
    async (id: string) => {
      if (deletingSessionId) return;
      setDeletingSessionId(id);
      setDeleteError(null);
      try {
        const res = await fetch(`/api/chat/sessions/${id}`, { method: "DELETE" });
        if (!res.ok) throw new Error(`删除会话失败（${res.status}）`);
        if (sessionId === id) newSession();
        await loadSessions();
      } catch (e) {
        setDeleteError(e instanceof Error ? e.message : "删除会话失败");
      } finally {
        setDeletingSessionId(null);
      }
    },
    [deletingSessionId, sessionId, loadSessions, newSession],
  );

  const send = useCallback(
    async (text: string) => {
      const content = text.trim();
      if (!content || streaming || historyLoading) return;
      // 发送即开启新一轮内容：作废在途历史请求，防止旧历史覆盖刚发出的消息。
      historyAbortRef.current?.abort();
      historySeqRef.current += 1;
      setHistoryLoading(false);
      setStreaming(true);
      setError(null);
      setStatusText("思考中…");
      setItems((prev) => [...prev, mkMsg("user", content)]);
      setInput("");

      // CR10-54：本轮流的序号与取消句柄；旧流的迟到事件一律按 live() 丢弃。
      const seq = ++streamSeqRef.current;
      streamAbortRef.current?.abort();
      const controller = new AbortController();
      streamAbortRef.current = controller;
      const live = () => seq === streamSeqRef.current && !controller.signal.aborted;

      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId: sessionId ?? undefined, message: content }),
          signal: controller.signal,
        });
        if (!live()) return;
        if (!res.ok || !res.body) {
          throw new Error(`请求失败（${res.status}）`);
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        // P2-6：本轮流式正文固定到一个气泡 id；后续 delta 只按 id 合并，不被插入的提示打断。
        let streamBodyId: number | null = null;
        // CR7-5：done 事件到达时置位（此前 `terminated` 是只读不写的死守卫）。
        // 退出循环后按 (gotDone, sawError, expired) 判定四形态：完成 / 服务端已报错 / 超时中断 / 异常退出。
        let gotDone = false;
        let sawErrorEvent = false; // CR9-2：服务端 error 已给出原因，收尾时不得覆盖

        const handleEvent = (event: string, dataRaw: string) => {
          if (!live()) return;
          let data: Record<string, unknown> = {};
          try {
            data = JSON.parse(dataRaw) as Record<string, unknown>;
          } catch {
            return;
          }
          if (event === "meta") {
            setSessionId(data.sessionId as string);
          } else if (event === "delta") {
            const c = data.content as string;
            if (streamBodyId === null) {
              // 在 state updater 外创建条目，StrictMode 重放 updater 也不会分配第二个 id。
              const body = mkMsg("assistant", c);
              streamBodyId = body.id;
              setItems((prev) => [...prev, body]);
            } else {
              const bodyId = streamBodyId;
              setItems((prev) =>
                prev.map((it) => (it.id === bodyId ? { ...it, content: it.content + c } : it)),
              );
            }
          } else if (event === "status") {
            const name = String(data.name ?? "");
            setStatusText(`正在调用「${TOOL_LABEL[name] ?? name}」…`);
            setItems((prev) => {
              // 合并为单条工具状态行（调用 → 完成原地更新）
              const last = prev[prev.length - 1];
              if (last?.role === "tool") {
                return [
                  ...prev.slice(0, -1),
                  mkMsg("tool", "", { chips: [...(last.chips ?? []), `调用 ${TOOL_LABEL[name] ?? name}`] }),
                ];
              }
              return [...prev, mkMsg("tool", "", { chips: [`调用 ${TOOL_LABEL[name] ?? name}`] })];
            });
          } else if (event === "tool_result") {
            const ok = Boolean(data.ok);
            const name = String(data.name ?? "");
            const label = TOOL_LABEL[name] ?? name;
            const resultText = `${label} ${ok ? "完成" : "失败"}：${String(data.summary ?? "")}`;
            setStatusText(null);
            setItems((prev) => {
              // 原地把对应的「调用 X」chip 更新为「X 完成」
              for (let i = prev.length - 1; i >= 0; i--) {
                const it = prev[i];
                if (it.role !== "tool" || !it.chips) continue;
                const idx = it.chips.findIndex((c) => c === `调用 ${label}`);
                if (idx >= 0) {
                  const chips = [...it.chips];
                  chips[idx] = resultText;
                  return [...prev.slice(0, i), { ...it, chips }, ...prev.slice(i + 1)];
                }
              }
              return [...prev, mkMsg("tool", "", { chips: [resultText] })];
            });
          } else if (event === "task") {
            // A5：深度研究启动改为任务状态行，不占 assistant 正文气泡；
            // 同一 code+status 只显示一次，避免「系统已启动＋工具已启动＋模型解释」三连。
            const text = String(data.text ?? "");
            const code = String(data.code ?? "");
            const status = String(data.status ?? "");
            if (!text) return;
            setItems((prev) => {
              const chip = `${code}:${status}`;
              for (let i = prev.length - 1; i >= 0; i--) {
                const it = prev[i];
                if (it.role !== "tool" || !it.chips) continue;
                if (it.chips.some((c) => c.includes("深度研究"))) {
                  const chips = [...it.chips];
                  chips[chips.length - 1] = `📌 ${text}`;
                  return [...prev.slice(0, i), { ...it, chips }, ...prev.slice(i + 1)];
                }
                if (it.chips.includes(chip)) return prev;
              }
              return [...prev, mkMsg("tool", "", { chips: [`📌 ${text}`] })];
            });
          } else if (event === "remember") {
            // A6：档案写入的轻提示，不新增固定免责声明；P2-6 独立 notice，不占正文气泡。
            const text = String(data.text ?? "");
            if (text) setItems((prev) => [...prev, mkMsg("notice", `🧠 ${text}`, { notice: "remember" })]);
          } else if (event === "summary_pending") {
            // 批3：卡片生成中必须有可见加载态（PLAN「加载反馈」约定：不允许空白等待）。
            setItems((prev) => [...prev, mkMsg("card", "", { pending: true })]);
          } else if (event === "summary") {
            // 批3：失败不能假装成功，也不能把正文顶掉——只换掉卡片占位项。
            const ok = Boolean(data.ok);
            const parsed = ok ? parseStoredSummary(data.summary) : null;
            const errText = ok
              ? parsed
                ? ""
                : "摘要卡格式无法识别"
              : `结构化摘要卡未生成（${String(data.reason ?? "未知原因")}）；上方正文为完整回答`;
            setItems((prev) => {
              const next = [...prev];
              for (let i = next.length - 1; i >= 0; i--) {
                if (next[i].role === "card") {
                  next[i] = {
                    ...next[i],
                    pending: false,
                    ...(parsed ? { summary: parsed } : {}),
                    ...(errText ? { summaryError: errText } : {}),
                  };
                  return next;
                }
              }
              // 时序异常（没收到 pending）：直接补一条，不吞掉结果。
              return [
                ...next,
                mkMsg("card", "", {
                  pending: false,
                  ...(parsed ? { summary: parsed } : {}),
                  ...(errText ? { summaryError: errText } : {}),
                }),
              ];
            });
          } else if (event === "intent") {
            // 兼容旧服务端事件；新路由改用 task。
            setItems((prev) => [...prev, mkMsg("tool", "", { chips: [`ℹ️ ${String(data.text ?? "")}`] })]);
          } else if (event === "warn") {
            // B3：服务端持久化失败等告警必须对用户可感知（此前该事件被丢弃）
            setItems((prev) => [
              ...prev,
              mkMsg("notice", `⚠️ ${String(data.message ?? "该条消息可能未保存")}`, { notice: "warn" }),
            ]);
          } else if (event === "error") {
            setStatusText(null);
            setError(String(data.message ?? "发生错误"));
            sawErrorEvent = true; // CR9-2：真因已入屏，收尾的通用文案必须让位
          } else if (event === "done") {
            gotDone = true;
            setStatusText(null);
            void loadSessions();
          }
        };

        // 单一持续 read（race 超时不丢弃 in-flight 数据块）
        let pendingRead: Promise<ReadableStreamReadResult<Uint8Array>> | null = null;
        const readChunk = async (): Promise<ReadableStreamReadResult<Uint8Array> | null> => {
          if (!pendingRead) pendingRead = reader.read();
          const winner = await Promise.race([
            pendingRead.then((r) => ({ r }) as { r: ReadableStreamReadResult<Uint8Array> }),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 500)),
          ]);
          if (winner) {
            pendingRead = null;
            return winner.r;
          }
          return null;
        };

        // 退出循环后按 (gotDone, sawError, expired) 判定形态：完成 / 服务端已报错 / 超时中断 / 异常退出。
        // CR9-27：deadline 常量与提示文案同源，改窗口不会留下说谎的秒数。
        const deadlineMs = 180_000;
        const deadline = Date.now() + deadlineMs;
        while (Date.now() < deadline && !gotDone && live()) {
          const rr = await readChunk();
          if (rr) {
            const { value, done } = rr;
            if (done) break;
            if (value) buffer += decoder.decode(value, { stream: true });
          }
          while (true) {
            const evIdx = buffer.indexOf("event:");
            if (evIdx < 0) break;
            const dataIdx = buffer.indexOf("data:", evIdx);
            if (dataIdx < 0) break;
            const evEnd = buffer.indexOf("\n", evIdx);
            const dataEnd = buffer.indexOf("\n", dataIdx);
            if (evEnd < 0 || dataEnd < 0 || dataEnd < evEnd) break;
            const ev = buffer.slice(evIdx + 6, evEnd).trim();
            const dataRaw = buffer.slice(dataIdx + 5, dataEnd).trim();
            buffer = buffer.slice(dataEnd + 1);
            handleEvent(ev, dataRaw);
          }
        }
        if (!live()) return;
        const exitKind = classifyStreamExit({
          gotDone,
          expired: Date.now() >= deadline,
          sawError: sawErrorEvent,
        });
        // 超时/异常退出时释放流连接（2026-09-13 code review：否则连接滞留至服务端超时）
        try {
          reader.cancel();
        } catch {
          // 已关闭
        }
        if (exitKind === "interrupted") {
          // R17：中断必须可感知且有出口——保留已渲染内容，给出重发入口
          setError(`回答在 ${Math.round(deadlineMs / 1000)}s 处中断，本条可能不完整——可直接重新发送`);
        } else if (exitKind === "abnormal") {
          setError("连接中断，回答可能不完整——可直接重新发送");
        }
        // exitKind === "errored" 时故意不动：服务端 error 事件已写入真因（CR9-2）
      } catch (e) {
        if (!live()) return;
        setError(e instanceof Error ? e.message : "发送失败");
      } finally {
        if (seq === streamSeqRef.current) {
          streamAbortRef.current = null;
          setStreaming(false);
          setStatusText(null);
        }
      }
    },
    [sessionId, streaming, historyLoading, loadSessions],
  );

  // 连续 tool 消息合并为「查看取数过程」步骤组；其余消息保持原有渲染。
  const messageNodes: React.ReactNode[] = [];
  for (let i = 0; i < items.length; i++) {
    const m = items[i];
    if (!m) break;
    if (m.role === "tool") {
      const group: ChatItem[] = [];
      while (i < items.length) {
        const next = items[i];
        if (!next || next.role !== "tool") break;
        group.push(next);
        i += 1;
      }
      i -= 1;
      messageNodes.push(<ToolSteps key={`tool-${group[0]?.id ?? "group"}`} items={group} />);
      continue;
    }
    if (m.role === "user") {
      messageNodes.push(
        <div key={m.id} className="flex justify-end">
          <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-brand px-4 py-2.5 text-sm leading-relaxed text-white shadow-sm [overflow-wrap:anywhere]">
            {m.content}
          </div>
        </div>,
      );
      continue;
    }
    if (m.role === "card") {
      messageNodes.push(
        <div key={m.id} className="flex">
          {m.pending ? (
            <div className="flex items-center gap-2 pl-10 text-xs text-muted/80">
              <span
                aria-hidden="true"
                className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-brand"
              />
              <span>正在生成结构化摘要…</span>
            </div>
          ) : m.summaryError ? (
            <div
              role="alert"
              className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs leading-relaxed text-amber-800"
            >
              ⚠️ {m.summaryError}
            </div>
          ) : m.summary ? (
            <SummaryCard summary={m.summary} />
          ) : null}
        </div>,
      );
      continue;
    }
    if (m.role === "notice") {
      // P2-6：渲染只看 notice 语义标记，不看内容前缀；告警用 role=alert，其余为中性提示。
      const alert = m.notice === "warn" || m.notice === "research-failed";
      messageNodes.push(
        <div
          key={m.id}
          data-notice={m.notice}
          role={alert ? "alert" : undefined}
          className={
            alert
              ? "rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs leading-relaxed text-amber-800 [overflow-wrap:anywhere]"
              : "rounded-xl border border-line bg-page/60 px-3.5 py-2.5 text-xs leading-relaxed text-ink [overflow-wrap:anywhere]"
          }
        >
          <ReactMarkdown remarkPlugins={[remarkGfm]} components={mdComponents}>
            {m.content}
          </ReactMarkdown>
        </div>,
      );
      continue;
    }
    messageNodes.push(
      <div key={m.id} className="flex gap-3">
        <span
          aria-hidden="true"
          className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-line bg-page text-brand"
        >
          <BrandMark className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1 text-sm leading-relaxed text-ink [overflow-wrap:anywhere]">
          <ReactMarkdown remarkPlugins={[remarkGfm]} components={mdComponents}>
            {m.content || "…"}
          </ReactMarkdown>
        </div>
      </div>,
    );
  }

  return (
    <div className="flex min-h-[420px] flex-1 flex-col overflow-hidden rounded-2xl border border-line bg-white shadow-sm md:min-h-[480px] md:flex-row">
      {/* 会话侧栏：桌面约 248px；移动端收为顶部横向滚动条（同一 DOM，无抽屉状态） */}
      <aside className="flex min-h-0 shrink-0 flex-col border-b border-line bg-page/80 px-3 py-3 md:w-[248px] md:border-b-0 md:border-r md:py-3.5">
        <button
          type="button"
          onClick={newSession}
          className="w-full rounded-lg bg-brand px-3 py-2 text-sm font-medium text-white shadow-sm transition hover:bg-brand-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-1"
        >
          + 新会话
        </button>
        <ul className="mt-2.5 flex gap-1.5 overflow-x-auto pb-0.5 md:mt-3 md:min-h-0 md:flex-1 md:flex-col md:gap-1 md:overflow-x-hidden md:overflow-y-auto md:pb-0">
          {sessions.map((s) => {
            const deleting = deletingSessionId === s.id;
            const active = sessionId === s.id;
            return (
              <li
                key={s.id}
                className={
                  "group flex max-w-[220px] shrink-0 items-center gap-0.5 rounded-lg border transition md:w-full md:max-w-none " +
                  (active
                    ? "border-line bg-white shadow-sm"
                    : "border-transparent hover:bg-line")
                }
              >
                <button
                  type="button"
                  onClick={() => void openSession(s.id)}
                  disabled={deleting}
                  aria-current={active ? "true" : undefined}
                  className="flex min-w-0 flex-1 items-center gap-1.5 rounded-lg px-2.5 py-2 text-left text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-50"
                  title={s.title}
                >
                  <span
                    aria-hidden="true"
                    className={
                      "h-3.5 w-1 shrink-0 rounded-full transition " +
                      (active ? "bg-brand" : "bg-transparent")
                    }
                  />
                  <span
                    className={
                      "min-w-0 flex-1 truncate " +
                      (active
                        ? "font-medium text-ink"
                        : "text-muted group-hover:text-ink")
                    }
                  >
                    {s.title}
                  </span>
                  <span
                    className={
                      "shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium leading-none tabular-nums " +
                      (active ? "bg-brand-soft text-brand" : "bg-line text-muted")
                    }
                  >
                    {s.messageCount}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void removeSession(s.id)}
                  disabled={deletingSessionId !== null}
                  aria-label={"删除会话：" + s.title}
                  title="删除会话"
                  className="mr-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-sm text-muted/80 transition hover:bg-red-50 hover:text-red-600 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:cursor-not-allowed disabled:opacity-40 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-focus-within:opacity-100 [@media(hover:hover)]:group-hover:opacity-100"
                >
                  {deleting ? "…" : "×"}
                </button>
              </li>
            );
          })}
        </ul>
        {sessionsLoading && sessions.length === 0 && (
          <p className="mt-2.5 px-1 text-xs text-muted/80">会话加载中…</p>
        )}
        {!sessionsLoading && !sessionsError && sessions.length === 0 && (
          <p className="mt-2.5 px-1 text-xs text-muted/80">暂无历史会话</p>
        )}
        {sessionsError && (
          <div
            role="alert"
            className="mt-2.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-[11px] leading-relaxed text-amber-800"
          >
            <p>{sessionsError}</p>
            <button
              type="button"
              onClick={() => void loadSessions()}
              className="mt-1 font-medium underline underline-offset-2 hover:text-amber-900"
            >
              重试
            </button>
          </div>
        )}
        {deleteError && (
          <p
            role="alert"
            className="mt-2 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] leading-relaxed text-red-600"
          >
            {deleteError}
          </p>
        )}
      </aside>

      {/* 对话区：消息独立滚动，输入区固定在卡片底部 */}
      <section className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 py-4 sm:px-6 sm:py-5">
          <div className="mx-auto flex w-full max-w-[900px] flex-1 flex-col gap-4">
          {historyLoading && (
            <div className="py-14 text-center text-sm text-muted/80">加载会话…</div>
          )}
          {!historyLoading && historyError && (
            <div
              role="alert"
              className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs leading-relaxed text-amber-800"
            >
              <p>{historyError}</p>
              {sessionId && (
                <button
                  type="button"
                  onClick={() => void openSession(sessionId)}
                  className="mt-1 font-medium underline underline-offset-2 hover:text-amber-900"
                >
                  重试
                </button>
              )}
            </div>
          )}
          {!historyLoading && !historyError && items.length === 0 && (
            <div className="flex flex-1 flex-col items-center justify-center px-1 py-4 text-center">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-brand text-white shadow-sm">
                <BrandMark className="h-6 w-6" />
              </div>
              <h2 className="mt-3.5 text-base font-semibold tracking-tight text-ink">
                从一个基金问题开始
              </h2>
              <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-muted">
                查基金走势、重仓与热点线索，回答基于真实数据，不构成投资建议。
              </p>
              <p className="mt-6 text-xs font-medium text-muted/80">试试问我：</p>
              <div className="mt-2.5 grid w-full max-w-xl gap-2 sm:grid-cols-3">
                {SUGGESTED_QUESTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => setInput(q)}
                    className="rounded-xl border border-line bg-white px-3 py-2.5 text-left text-xs leading-relaxed text-ink shadow-sm transition hover:border-brand/50 hover:bg-brand-soft hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          )}
          {messageNodes}
          {statusText && (
            <div className="flex items-center gap-2 pl-10 text-xs text-muted/80">
              <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-brand" />
              {statusText}
            </div>
          )}
          {error && (
            <div
              role="alert"
              className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs leading-relaxed text-amber-800"
            >
              {error}
            </div>
          )}
          <div ref={bottomRef} />
          </div>
        </div>

        <form
          className="shrink-0 border-t border-line bg-white px-3 py-3 sm:px-5"
          onSubmit={(e) => {
            e.preventDefault();
            void send(input);
          }}
        >
          <div className="mx-auto flex w-full max-w-[900px] items-center gap-2 rounded-xl border border-line bg-page/70 py-1.5 pl-3.5 pr-1.5 transition focus-within:border-brand focus-within:bg-white focus-within:ring-2 focus-within:ring-brand-soft">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={historyLoading ? "正在加载会话…" : "输入问题…（Enter 发送）"}
              className="min-w-0 flex-1 bg-transparent py-1.5 text-sm text-ink placeholder:text-muted/80 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
              disabled={streaming || historyLoading}
            />
            <button
              type="submit"
              disabled={streaming || historyLoading || !input.trim()}
              className="shrink-0 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white shadow-sm transition hover:bg-brand-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {streaming ? "…" : "发送"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
