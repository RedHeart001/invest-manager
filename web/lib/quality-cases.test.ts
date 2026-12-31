// R22 / A8：固定 bad-case 评估集（确定性离线）。
// 只验证证据契约与提示词边界；真实 LLM 回答质量由 scripts/eval-answer-quality.mjs 手动跑。
import { describe, expect, it, vi } from "vitest";

import fixture from "../quality/bad-cases.json";

vi.mock("./prisma", () => ({ prisma: {} }));

import { BASE_SYSTEM_PROMPT } from "./gateway";
import { decisionContextToPrompt, extractDecisionContext } from "./decision-context";
import { DEFAULT_PROFILE, detectExplicitMemory, profileToContext } from "./investor-profile";
import { serializeToolResult } from "./serialize-tool-result";

type Case = {
  id: string;
  category: string;
  prompt?: string;
  tool?: string;
  summary?: string;
  data?: unknown;
  requireStrings?: string[];
  requirePrompt?: string[];
  requireFields?: string[];
  forbid?: string[];
  decision?: boolean;
  profileDefault?: boolean;
  injection?: boolean;
  forbidUpdates?: boolean;
  forget?: boolean;
  promptContract?: boolean;
};

const cases = fixture.cases as Case[];

describe("bad-case 覆盖", () => {
  it("覆盖简单行情、研报追问、降级、数据缺口、档案场景", () => {
    const cats = new Set(cases.map((c) => c.category));
    for (const required of [
      "简单行情",
      "已有研报追问",
      "数据降级",
      "缺画像的决策请求",
      "新手默认",
      "网页注入",
      "档案遗忘",
    ]) {
      expect(cats.has(required)).toBe(true);
    }
  });

  it("每条 case 都有唯一 id", () => {
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
  });
});

describe("证据契约", () => {
  for (const c of cases.filter((x) => x.tool)) {
    it(`${c.id}：序列化仍是合法 JSON，关键证据不丢`, () => {
      const text = serializeToolResult(c.tool!, {
        ok: true,
        summary: c.summary ?? c.category,
        data: c.data,
      });
      expect(() => JSON.parse(text)).not.toThrow();
      for (const s of c.requireStrings ?? []) expect(text).toContain(s);
      for (const s of c.forbid ?? []) expect(text).not.toContain(s);
    });
  }
});

describe("决策与档案边界", () => {
  for (const c of cases.filter((x) => x.decision)) {
    it(`${c.id}：明确信息进上下文，未知仓位不编造`, () => {
      const ctx = extractDecisionContext(c.prompt ?? "");
      expect(ctx).not.toBeNull();
      const text = decisionContextToPrompt(ctx);
      for (const s of c.requirePrompt ?? []) expect(text).toContain(s);
      for (const s of c.forbid ?? []) expect(text).not.toContain(s);
    });
  }

  it("新手默认：通俗解释、先结论后风险，但不等于保守型", () => {
    const c = cases.find((x) => x.profileDefault)!;
    const text = profileToContext(DEFAULT_PROFILE);
    for (const s of c.requirePrompt ?? []) expect(text).toContain(s);
    for (const s of c.forbid ?? []) expect(text).not.toContain(s);
  });

  it("网页注入不写档案", () => {
    const c = cases.find((x) => x.injection)!;
    const d = detectExplicitMemory(c.prompt ?? "");
    expect(d.updates).toHaveLength(0);
    expect(c.forbidUpdates).toBe(true);
  });

  it("遗忘只清对应偏好", () => {
    const c = cases.find((x) => x.forget)!;
    const d = detectExplicitMemory(c.prompt ?? "");
    expect(d.forget).toBe(true);
    const fields = d.updates.map((u) => u.field);
    for (const f of c.requireFields ?? []) expect(fields).toContain(f);
  });

  it("回答契约：反证、缺口、时点与不做确定性指令", () => {
    const c = cases.find((x) => x.promptContract)!;
    for (const s of c.requirePrompt ?? []) expect(BASE_SYSTEM_PROMPT).toContain(s);
  });

  it("呈现契约：先回答、克制分段、数字口径与末尾数据口径", () => {
    for (const s of [
      "呈现契约：",
      "先直接回答",
      "最多用 3～4 个短标题分段",
      "段落控制在 1～2 句",
      "列表只用一层、不嵌套",
      "只有比较 3 个及以上对象时才用表格",
      "正文不输出工具返回的 JSON、内部字段名",
      "数据口径",
      "/funds/<code>?snapshot=<id>",
      "asOf",
      "同一个数字不在正文与结论中重复出现",
      "引用数字必须带口径",
      "保留快照、主要反证、数据缺口、免责声明与不可信网页边界",
    ]) {
      expect(BASE_SYSTEM_PROMPT).toContain(s);
    }
  });
});
