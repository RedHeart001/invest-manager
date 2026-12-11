// R22 / A7：会话决策上下文——只记明确信息、普通查询不触发、未知仓位不编造。
import { beforeEach, describe, expect, it, vi } from "vitest";

const update = vi.fn();

vi.mock("./prisma", () => ({
  prisma: { chatSession: { update: (...a: unknown[]) => update(...a) } },
}));

import {
  decisionContextToPrompt,
  extractDecisionContext,
  isDecisionRequest,
  mergeDecisionContext,
  parseDecisionContext,
  saveDecisionContext,
} from "./decision-context";

beforeEach(() => {
  update.mockReset();
  update.mockResolvedValue({});
});

describe("触发边界", () => {
  it("简单行情查询不触发决策上下文", () => {
    expect(isDecisionRequest("600519 现价多少")).toBe(false);
    expect(isDecisionRequest("今天 A 股怎么走")).toBe(false);
    expect(extractDecisionContext("600519 现价多少")).toBeNull();
  });

  it("投资决策请求触发", () => {
    expect(isDecisionRequest("600519 该不该买")).toBe(true);
    expect(isDecisionRequest("帮我看看这个组合风险")).toBe(true);
  });

  it("普通『配置』字样不误触发", () => {
    expect(isDecisionRequest("检查一下 LLM 配置")).toBe(false);
  });
});

describe("抽取", () => {
  it("抽出期限、回撤、成本与仓位", () => {
    const ctx = extractDecisionContext("我打算长期持有 600519，最大回撤 15%，成本 1500，仓位 20%");
    expect(ctx).not.toBeNull();
    expect(ctx?.subjects.map((s) => s.code)).toContain("600519");
    expect(ctx?.horizon).toBe("long_term");
    expect(ctx?.maxDrawdownPct).toBe(15);
    expect(ctx?.position?.cost).toBe(1500);
    expect(ctx?.position?.weightPct).toBe(20);
  });

  it("只写明确持有的状态；『买了点』不推断持仓数量或成本", () => {
    const ctx = extractDecisionContext("要不要加仓 600519，我买了点");
    expect(ctx?.position?.held).toBeUndefined();
    expect(ctx?.position?.cost).toBeUndefined();
    expect(ctx?.position?.weightPct).toBeUndefined();
    expect(ctx?.missing).toContain("组合权重／仓位");
  });

  it("明确说持有才记录 held", () => {
    const ctx = extractDecisionContext("我已经持有 600519，要不要继续拿");
    expect(ctx?.task).toBe("hold_review");
    expect(ctx?.position?.held).toBe(true);
    expect(ctx?.missing).not.toContain("投资期限");
  });

  // 2026-12-11 装载后真实链路第一条对话即复现：用户在同一句里给出了
  // 「成本 1500 元／仓位两成／至少拿三年」，旧实现只认阿拉伯数字与「已经持有」，
  // 三项全漏 → 又被写进 missing 反问用户已经答过的内容。
  it("中文数字与成数同样抽取：『拿三年』『仓位两成』『我持有』", () => {
    const ctx = extractDecisionContext(
      "我持有贵州茅台600519，成本1500元，仓位两成，打算至少拿三年，帮我评估一下",
      null,
      { profile: { riskTolerance: "balanced" } },
    );
    expect(ctx?.subjects.map((s) => s.code)).toContain("600519");
    expect(ctx?.horizon).toBe("3y");
    expect(ctx?.position?.cost).toBe(1500);
    expect(ctx?.position?.weightPct).toBe(20);
    expect(ctx?.position?.held).toBe(true);
    // 用户已经答过的（期限／仓位／持有）与档案里已有的（风险）都不能再作为缺失项反问。
    expect(ctx?.missing).toEqual([]);
  });

  it("档案为空时仍会问风险承受（不能把缺失项一律抹掉）", () => {
    const ctx = extractDecisionContext(
      "我持有600519，成本1500元，仓位两成，打算至少拿三年，帮我评估一下",
    );
    expect(ctx?.missing).toContain("风险承受或最大回撤");
    expect(ctx?.missing).not.toContain("投资期限");
    expect(ctx?.missing).not.toContain("组合权重／仓位");
  });

  it("『十年』『两成仓位』这类语序与两位数中文也对", () => {
    const ctx = extractDecisionContext("打算拿十年，两成仓位，帮我看看要不要继续拿 600519");
    expect(ctx?.horizon).toBe("10y");
    expect(ctx?.position?.weightPct).toBe(20);
  });

  it("『买了点』仍不推断成本与仓位（口语放宽不等于乱猜）", () => {
    const ctx = extractDecisionContext("我买了点 600519，该不该加仓");
    expect(ctx?.position?.held).toBeUndefined();
    expect(ctx?.position?.cost).toBeUndefined();
    expect(ctx?.position?.weightPct).toBeUndefined();
  });

  // 同一条真实对话里另一个假阳性：「要不要继续拿」被子串「不要」命中，
  // 于是用户的**提问**被记成他给出的**约束**，并原样注入 prompt。
  it("疑问短语里的否定词不是约束：『要不要继续拿』『能不能补仓』", () => {
    const ctx = extractDecisionContext(
      "我持有600519，成本1500元，仓位两成，打算至少拿三年，帮我评估一下要不要继续拿",
    );
    expect(ctx?.constraints).toEqual([]);
  });

  it("真约束仍要记录：陈述句里的『不要』『不超过』", () => {
    const ctx = extractDecisionContext("不要买 ST 股，单只不超过 20%，该不该加仓 600519");
    expect(ctx?.constraints.some((c) => c.includes("不要买 ST 股"))).toBe(true);
    expect(ctx?.constraints.some((c) => c.includes("不超过 20%"))).toBe(true);
  });

  it("普通查询在已有上下文上不新增字段", () => {
    const older = extractDecisionContext("该不该买 600519，长期持有");
    const next = extractDecisionContext("600519 现价多少", older);
    expect(next).toEqual(older);
  });

  it("上限：标的与约束不无限增长", () => {
    const long = Array.from({ length: 20 }, (_, i) => `不要买 ${600000 + i}，不超过 10%`).join("。");
    const ctx = extractDecisionContext(`比较这些：${long}`);
    expect((ctx?.subjects.length ?? 0) <= 8).toBe(true);
    expect((ctx?.constraints.length ?? 0) <= 8).toBe(true);
  });
});

describe("注入 prompt", () => {
  it("未知仓位明确写未提供，不编造比例", () => {
    const ctx = extractDecisionContext("该不该加仓 600519，长期持有");
    const text = decisionContextToPrompt(ctx);
    expect(text).toContain("组合权重未提供");
    expect(text).not.toMatch(/仓位\s*\d+%/);
  });

  it("保留期限、风险与失效条件", () => {
    const ctx = extractDecisionContext(
      "该不该买 600519，长期持有，最大回撤 15%，上次结论是行业景气仍在，失效条件是季报低于预期",
    );
    const text = decisionContextToPrompt(ctx);
    expect(text).toContain("长期");
    expect(text).toContain("15%");
    expect(text).toContain("行业景气仍在");
    expect(text).toContain("季报低于预期");
  });

  it("简单查询即使带旧上下文也提示不要追问", () => {
    const ctx = extractDecisionContext("该不该买 600519，长期持有");
    expect(decisionContextToPrompt(ctx)).toContain("若本条只是简单行情查询");
  });
});

describe("合并与持久化", () => {
  it("旧上下文在长历史裁剪后仍保留明确约束", () => {
    const older = extractDecisionContext("该不该买 600519，长期持有，最大回撤 15%");
    const newer = extractDecisionContext("现价多少", older);
    const merged = mergeDecisionContext(older, newer);
    expect(merged?.horizon).toBe("long_term");
    expect(merged?.maxDrawdownPct).toBe(15);
  });

  it("新信息覆盖旧信息，标的去重", () => {
    const older = extractDecisionContext("该不该买 600519，短期");
    const newer = extractDecisionContext("改成长期持有 600519，仓位 10%");
    const merged = mergeDecisionContext(older, newer);
    expect(merged?.horizon).toBe("long_term");
    expect(merged?.subjects.filter((s) => s.code === "600519")).toHaveLength(1);
    expect(merged?.position?.weightPct).toBe(10);
  });

  it("损坏 JSON 与越界字段不会抛出", () => {
    expect(parseDecisionContext("{bad")).toBeNull();
    const ctx = parseDecisionContext(
      JSON.stringify({ subjects: [{ code: "600519" }], constraints: ["x"], updatedAt: "2026-01-01" }),
    );
    expect(ctx?.subjects[0].code).toBe("600519");
  });

  it("保存失败只记录，不阻塞对话", async () => {
    update.mockRejectedValue(new Error("db down"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(
      saveDecisionContext("s1", extractDecisionContext("该不该买 600519，长期持有")),
    ).resolves.toBeUndefined();
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});
