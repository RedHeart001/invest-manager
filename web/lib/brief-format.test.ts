import { describe, expect, it } from "vitest";

import { evidenceIndex, parseBriefSummary } from "./brief-format";

describe("parseBriefSummary（简报摘要结构化）", () => {
  it("模型生成的摘要：首句 + 要点（剥离证据 ID）+ 缺口拆条", () => {
    const text = [
      "本期仅有一条半导体相关热点图摘要，显示芯片板块内部分化且SOXL上涨。",
      "- 热点图摘要称芯片板块内部分化，并显示三倍做多半导体ETF-Direxion（SOXL.US）上涨3.03%。（证据：cmxu44equ001co83bmqgkl021）",
      "- 同一摘要还提到黄金、白银等板块的涨跌家数。（证据：cmxu1、cmxu2、cmxu1）",
      "缺口：芯片板块摘要被截断，缺少其他芯片标的涨跌。；仅有一条市场热点图摘要，缺少半导体行业供需。",
    ].join("\n");
    expect(parseBriefSummary(text)).toEqual([
      { kind: "lead", text: "本期仅有一条半导体相关热点图摘要，显示芯片板块内部分化且SOXL上涨。" },
      {
        kind: "point",
        text: "热点图摘要称芯片板块内部分化，并显示三倍做多半导体ETF-Direxion（SOXL.US）上涨3.03%。",
        refs: ["cmxu44equ001co83bmqgkl021"],
      },
      {
        kind: "point",
        text: "同一摘要还提到黄金、白银等板块的涨跌家数。",
        refs: ["cmxu1", "cmxu2"],
      },
      {
        kind: "gap",
        items: ["芯片板块摘要被截断，缺少其他芯片标的涨跌。", "仅有一条市场热点图摘要，缺少半导体行业供需。"],
      },
    ]);
  });

  it("降级客观摘录：首句 + 编号摘录（去编号）+ 说明", () => {
    const text = [
      "本期与「半导体」相关的新增资讯 2 条：",
      "1. 晶圆代工涨价（cls，2026-12-11 15:30（北京时间））",
      "2. 设备订单回暖（eastmoney-news，2026-12-11 15:31（北京时间））",
      "说明：模型摘要未生成，以上仅为客观摘录。",
    ].join("\n");
    expect(parseBriefSummary(text)).toEqual([
      { kind: "lead", text: "本期与「半导体」相关的新增资讯 2 条：" },
      { kind: "excerpt", text: "晶圆代工涨价（cls，2026-12-11 15:30（北京时间））" },
      { kind: "excerpt", text: "设备订单回暖（eastmoney-news，2026-12-11 15:31（北京时间））" },
      { kind: "note", text: "模型摘要未生成，以上仅为客观摘录。" },
    ]);
  });

  it("半角括号/冒号与多分隔符也认；认不出的行原样归 plain，不丢字", () => {
    const blocks = parseBriefSummary(
      [
        "第一行",
        "- 半角引用(证据: e1, e2)",
        "没有前缀的补充说明",
        "- 证据括号没闭合（证据：e3",
        "缺口：",
      ].join("\n"),
    );
    expect(blocks).toEqual([
      { kind: "lead", text: "第一行" },
      { kind: "point", text: "半角引用", refs: ["e1", "e2"] },
      { kind: "plain", text: "没有前缀的补充说明" },
      { kind: "point", text: "证据括号没闭合（证据：e3", refs: [] },
      { kind: "plain", text: "缺口：" },
    ]);
  });

  it("空串与纯空白返回空数组", () => {
    expect(parseBriefSummary("")).toEqual([]);
    expect(parseBriefSummary("  \n\n \t")).toEqual([]);
  });

  it("evidenceIndex 按证据数组顺序给 1-based 序号", () => {
    const idx = evidenceIndex([{ id: "e1" }, { id: "e2" }, { id: "e1" }]);
    expect([...idx.entries()]).toEqual([
      ["e1", 1],
      ["e2", 2],
    ]);
  });
});
