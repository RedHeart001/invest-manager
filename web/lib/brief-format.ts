// 简报摘要的结构化解析（2026-12-19，UI 可读性）：
//
// 落库的 `Digest.summary` 是纯文本，由 `lib/news-brief.ts` 生成，两种形态：
//   1. 模型生成：`首句\n- 要点（证据：id、id）\n…\n缺口：a；b`
//   2. 降级摘录：`本期与「…」相关的新增资讯 N 条：\n1. 标题（来源，时间）\n…\n说明：…`
// 这里**只做读侧解析**：不改库、不改生成文本、不丢字；认不出的行原样归入 plain。
// 历史行与新行共用同一解析，旧卡片立刻受益。

export type BriefBlock =
  | { kind: "lead"; text: string }
  | { kind: "point"; text: string; refs: string[] }
  | { kind: "excerpt"; text: string }
  | { kind: "gap"; items: string[] }
  | { kind: "note"; text: string }
  | { kind: "plain"; text: string };

// 行尾的 `（证据：id、id）`；全角／半角括号与冒号都认，认不出就不剥（保留原文）。
const EVIDENCE_SUFFIX = /\s*[（(]\s*证据\s*[：:]\s*([^）)]*)[）)]\s*$/;
const NUMBERED_LINE = /^\d+\s*[.、]\s*/;

export function parseBriefSummary(raw: string): BriefBlock[] {
  const blocks: BriefBlock[] = [];
  let sawLead = false;
  for (const rawLine of String(raw ?? "").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;

    if (/^-\s+/.test(line)) {
      const body = line.replace(/^-\s+/, "");
      const m = body.match(EVIDENCE_SUFFIX);
      if (m) {
        const text = body.slice(0, m.index ?? 0).trim();
        const refs = [
          ...new Set(
            m[1]
              .split(/[、,，;；\s]+/)
              .map((s) => s.trim())
              .filter(Boolean),
          ),
        ];
        blocks.push({ kind: "point", text: text || body, refs });
      } else {
        blocks.push({ kind: "point", text: body, refs: [] });
      }
      continue;
    }

    if (line.startsWith("缺口：") || line.startsWith("缺口:")) {
      const items = line
        .slice(3)
        .split(/[；;]/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (items.length > 0) {
        blocks.push({ kind: "gap", items });
        continue;
      }
    }

    if (line.startsWith("说明：") || line.startsWith("说明:")) {
      blocks.push({ kind: "note", text: line.slice(3).trim() });
      continue;
    }

    if (NUMBERED_LINE.test(line)) {
      blocks.push({ kind: "excerpt", text: line.replace(NUMBERED_LINE, "").trim() });
      continue;
    }

    if (!sawLead) {
      sawLead = true;
      blocks.push({ kind: "lead", text: line });
      continue;
    }
    blocks.push({ kind: "plain", text: line });
  }
  return blocks;
}

/** 证据 id → 1-based 序号（与卡片上的 [1] 徽标、抽屉里的编号同一口径）。 */
export function evidenceIndex(evidence: ReadonlyArray<{ id: string }>): Map<string, number> {
  const map = new Map<string, number>();
  evidence.forEach((e, i) => {
    if (!map.has(e.id)) map.set(e.id, i + 1);
  });
  return map;
}
