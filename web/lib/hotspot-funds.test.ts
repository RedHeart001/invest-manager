import { describe, expect, it, vi } from "vitest";

import {
  cleanHotspotRelated,
  HOTSPOT_TOPIC_RULES,
  isEligibleFundTags,
  matchedTopicRules,
  relatedFundsFor,
  type FundCandidate,
} from "./hotspot-funds";

const ELIGIBLE = JSON.stringify(["股票型"]);

describe("受控主题规则覆盖（标签/标题别名 → 基金名称关键词）", () => {
  const aliasCases: Array<[string, string]> = [
    ["AI", "AI算力"],
    ["大模型", "AI算力"],
    ["算力", "AI算力"],
    ["GPU", "AI算力"],
    ["数据要素", "AI算力"],
    ["机器人", "机器人"],
    ["人形机器人", "机器人"],
    ["减速器", "机器人"],
    ["半导体", "半导体"],
    ["芯片", "半导体"],
    ["创新药", "创新药"],
    ["基因测序", "创新药"],
    ["生物科技", "创新药"],
    ["新能源", "新能源"],
    ["光伏", "新能源"],
    ["储能", "新能源"],
    ["汽车", "汽车"],
    ["无人驾驶", "汽车"],
    ["特斯拉", "汽车"],
    ["通信", "通信"],
    ["电信", "通信"],
    ["消费", "消费"],
    ["传媒", "传媒"],
    ["黄金", "黄金有色"],
    ["有色", "黄金有色"],
    ["港股", "港股"],
  ];

  it("规则表 11 个主题且每条都有别名与基金关键词", () => {
    expect(HOTSPOT_TOPIC_RULES).toHaveLength(11);
    for (const rule of HOTSPOT_TOPIC_RULES) {
      expect(rule.board).toBeTruthy();
      expect(rule.aliases.length).toBeGreaterThan(0);
      expect(rule.fundKeywords.length).toBeGreaterThan(0);
    }
  });

  it.each(aliasCases)("boardTags [%s] 命中主题 %s", (alias, board) => {
    expect(matchedTopicRules([alias], "").map((r) => r.board)).toContain(board);
  });

  it.each(aliasCases)("无标签命中时标题「%s」兜底命中主题 %s", (alias, board) => {
    expect(matchedTopicRules([], `今日${alias}板块走强`).map((r) => r.board)).toContain(board);
  });

  it("每个主题的基金关键词都能从对应名称的基金生成该主题基金", async () => {
    const themeCases: Array<[string, string]> = [
      ["AI", "AI算力"],
      ["机器人", "机器人"],
      ["半导体", "半导体"],
      ["创新药", "创新药"],
      ["新能源", "新能源"],
      ["汽车", "汽车"],
      ["通信", "通信"],
      ["消费", "消费"],
      ["传媒", "传媒"],
      ["黄金", "黄金有色"],
      ["港股", "港股"],
    ];
    for (const [tag, board] of themeCases) {
      const rule = HOTSPOT_TOPIC_RULES.find((r) => r.board === board)!;
      const keyword = rule.fundKeywords[0];
      const load = vi.fn(async (kw: string): Promise<FundCandidate[]> =>
        kw === keyword
          ? [{ code: "000001", name: `${keyword}主题基金`, tags: ["股票型"] }]
          : [],
      );
      const byTag = await relatedFundsFor({ boardTags: [tag], title: "" }, load);
      expect(byTag).toEqual([
        { type: "fund", code: "000001", name: `${keyword}主题基金`, board },
      ]);
      const byTitle = await relatedFundsFor({ boardTags: [], title: tag }, load);
      expect(byTitle.map((f) => f.board)).toEqual([board]);
    }
  });
});

describe("matchedTopicRules（先 boardTags，全未命中才 title 兜底）", () => {
  it("任一标签命中后不再用标题补齐其它主题", () => {
    expect(matchedTopicRules(["消费"], "AI大模型与创新药").map((r) => r.board)).toEqual(["消费"]);
    expect(matchedTopicRules(["半导体"], "AI算力").map((r) => r.board)).toEqual(["半导体"]);
  });

  it("标签全部未命中时才用标题兜底", () => {
    expect(matchedTopicRules(["未收录板块"], "人形机器人减速器").map((r) => r.board)).toEqual(["机器人"]);
    expect(matchedTopicRules(["其它"], "黄金价格创新高").map((r) => r.board)).toEqual(["黄金有色"]);
  });

  it("多主题按规则顺序返回，不按标签输入顺序", () => {
    expect(matchedTopicRules(["半导体", "机器人"], "").map((r) => r.board)).toEqual(["机器人", "半导体"]);
    expect(matchedTopicRules([], "通信与传媒").map((r) => r.board)).toEqual(["通信", "传媒"]);
  });

  it("ASCII 别名按词边界匹配：大小写不敏感，但不误伤 daily/25G 之类子串", () => {
    expect(matchedTopicRules(["gpu"], "").map((r) => r.board)).toEqual(["AI算力"]);
    expect(matchedTopicRules(["AI芯片"], "").map((r) => r.board)).toEqual(["AI算力", "半导体"]);
    expect(matchedTopicRules(["daily"], "").map((r) => r.board)).toEqual([]);
    expect(matchedTopicRules([], "DAILY 快讯").map((r) => r.board)).toEqual([]);
    expect(matchedTopicRules(["25G"], "").map((r) => r.board)).toEqual([]);
    expect(matchedTopicRules(["5G"], "").map((r) => r.board)).toEqual(["通信"]);
    expect(matchedTopicRules(["H股"], "").map((r) => r.board)).toEqual(["港股"]);
  });

  it("空输入或无关文本返回空规则（0 命中）", () => {
    expect(matchedTopicRules(undefined, null)).toEqual([]);
    expect(matchedTopicRules([], "   ")).toEqual([]);
    expect(matchedTopicRules([], "今日市场窄幅震荡")).toEqual([]);
  });
});

describe("isEligibleFundTags（仅股票型/混合型/指数型含 ETF 联接/债券型）", () => {
  const accepted: unknown[] = [
    "股票型",
    ["股票型"],
    "混合型",
    ["混合型-偏股"],
    ["指数型"],
    ["指数型", "ETF联接"],
    ["债券型"],
    JSON.stringify(["股票型"]),
    JSON.stringify(["指数型", "ETF联接"]),
  ];
  const rejected: unknown[] = [
    [],
    "",
    null,
    undefined,
    "not json",
    ["货币市场型"],
    ["股票型", "货币市场型"],
    ["QDII"],
    ["QDII-普通股票"],
    ["指数型", "QDII"],
    ["FOF"],
    ["混合型", "FOF"],
    ["REITs"],
    ["指数型", "REITs"],
    ["商品型"],
    ["其他"],
  ];

  it.each(accepted)("接受合法基金类型 %j", (raw) => {
    expect(isEligibleFundTags(raw)).toBe(true);
  });

  it.each(rejected)("拒绝排除类型/空值/无法识别 %j", (raw) => {
    expect(isEligibleFundTags(raw)).toBe(false);
  });
});

describe("relatedFundsFor（主题顺序、主题内代码升序、白名单、去重与上限）", () => {
  const eligible = (code: string, name: string): FundCandidate => ({ code, name, tags: ["股票型"] });

  it("按规则命中顺序输出，主题内按代码升序；返回 fund 结构", async () => {
    const table: Record<string, FundCandidate[]> = {
      人工智能: [
        eligible("C003", "人工智能主题C"),
        eligible("C001", "人工智能主题A"),
        eligible("C002", "人工智能主题B"),
        eligible("C004", "人工智能主题D"),
      ],
      半导体: [eligible("S002", "半导体主题B"), eligible("S001", "半导体主题A")],
    };
    const load = vi.fn(async (keyword: string) => table[keyword] ?? []);
    const out = await relatedFundsFor({ boardTags: ["半导体", "AI"], title: "" }, load);

    expect(out).toEqual([
      { type: "fund", code: "C001", name: "人工智能主题A", board: "AI算力" },
      { type: "fund", code: "C002", name: "人工智能主题B", board: "AI算力" },
      { type: "fund", code: "C003", name: "人工智能主题C", board: "AI算力" },
      { type: "fund", code: "S001", name: "半导体主题A", board: "半导体" },
      { type: "fund", code: "S002", name: "半导体主题B", board: "半导体" },
    ]);
    expect(load.mock.calls.slice(0, 3).map((c) => c[0])).toEqual(["人工智能", "AI", "算力"]);
  });

  it("过滤不合格基金：非白名单/名称不含关键词/空代码或名称/市场不匹配", async () => {
    const table: Record<string, FundCandidate[]> = {
      半导体: [
        { code: "F8", name: "半导体混合C", tags: [] },
        { code: "F7", name: "半导体QDII", tags: ["QDII-普通股票"] },
        { code: "F6", name: "半导体FOF", tags: ["FOF"] },
        { code: "F5", name: "半导体商品", tags: ["商品型"] },
        { code: "F4", name: "医疗主题基金", tags: ["股票型"] },
        { code: "", name: "半导体空代码", tags: ["股票型"] },
        { code: "F3", name: "  ", tags: ["股票型"] },
        { code: "F2", name: "半导体主题B", tags: ["混合型-偏股"] },
        { code: "F1", name: "半导体ETF联接A", tags: ["指数型", "ETF联接"] },
        { code: "F0", name: "半导体债券", tags: ["债券型"] },
      ],
    };
    const load = vi.fn(async (keyword: string) => table[keyword] ?? []);
    const out = await relatedFundsFor({ boardTags: ["半导体"], title: "" }, load);
    expect(out.map((f) => f.code)).toEqual(["F0", "F1", "F2"]);
    expect(out.every((f) => f.type === "fund" && f.board === "半导体")).toBe(true);
  });

  it("名称里 ASCII 关键词要求词边界（AI/5G），中文关键词正常子串匹配", async () => {
    const table: Record<string, FundCandidate[]> = {
      AI: [eligible("D001", "DAILY增强"), eligible("G001", "中证AIGC基金"), eligible("A002", "ai主题基金")],
      人工智能: [eligible("A001", "人工智能主题")],
      芯片: [eligible("S001", "芯片产业ETF")],
      "5G": [eligible("T001", "25G主题基金"), eligible("T002", "5G通信主题")],
    };
    const load = vi.fn(async (keyword: string) => table[keyword] ?? []);
    const out = await relatedFundsFor({ boardTags: ["AI", "芯片", "5G"], title: "" }, load);
    expect(out.map((f) => `${f.board}:${f.code}`)).toEqual([
      "AI算力:A001",
      "AI算力:A002",
      "半导体:S001",
      "通信:T002",
    ]);
  });

  it("同卡跨主题去重；每主题最多 3 只，整卡最多 8 只（达到上限即停）", async () => {
    const table: Record<string, FundCandidate[]> = {
      机器人: [
        eligible("R004", "机器人主题4"),
        eligible("R003", "机器人主题3"),
        eligible("R002", "机器人主题2"),
        eligible("R001", "机器人主题1"),
      ],
      半导体: [
        eligible("R001", "半导体主题重复"),
        eligible("S003", "半导体主题3"),
        eligible("S001", "半导体主题1"),
        eligible("S002", "半导体主题2"),
      ],
      通信: [eligible("C003", "通信主题3"), eligible("C001", "通信主题1"), eligible("C002", "通信主题2")],
      消费: [eligible("K001", "消费主题1"), eligible("K002", "消费主题2")],
    };
    const load = vi.fn(async (keyword: string) => table[keyword] ?? []);
    const out = await relatedFundsFor({ boardTags: ["机器人", "半导体", "通信", "消费"], title: "" }, load);

    expect(out.map((f) => `${f.board}:${f.code}`)).toEqual([
      "机器人:R001",
      "机器人:R002",
      "机器人:R003",
      "半导体:S001",
      "半导体:S002",
      "半导体:S003",
      "通信:C001",
      "通信:C002",
    ]);
    expect(new Set(out.map((f) => f.code)).size).toBe(out.length);
    expect(out).toHaveLength(8);
    expect(load).not.toHaveBeenCalledWith("消费");
  });

  it("0 命中返回空数组；无规则命中时不查候选", async () => {
    const load = vi.fn(async () => [eligible("X001", "无关基金")]);
    expect(await relatedFundsFor({ boardTags: [], title: "市场平稳" }, load)).toEqual([]);
    expect(load).not.toHaveBeenCalled();

    const emptyLoad = vi.fn(async () => []);
    expect(await relatedFundsFor({ boardTags: ["半导体"], title: "" }, emptyLoad)).toEqual([]);
    expect(emptyLoad).toHaveBeenCalled();
  });
});

describe("cleanHotspotRelated（读侧只保留结构完整的基金、去重保序）", () => {
  it("剔除股票/非基金/脏条目，按代码去重并保持首次出现顺序，board 缺省为空串", () => {
    const cleaned = cleanHotspotRelated([
      null,
      "fund",
      { type: "stock", code: "600056", name: "中国医药", board: "创新药" },
      { type: "fund", code: "012737", name: "广发创新药ETF联接A", board: "创新药" },
      { type: "fund", code: "012737", name: "重复代码基金", board: "半导体" },
      { type: "fund", code: " 019999 ", name: " 无板块基金 ", board: 123 },
      { type: "fund", code: 123, name: "代码非字符串", board: "创新药" },
      { type: "fund", code: "020000", name: "  ", board: "创新药" },
      { type: "fund", code: "", name: "空代码基金", board: "创新药" },
      { type: "fund", code: "020001", name: "无板块字段基金" },
    ]);

    expect(cleaned).toEqual([
      { type: "fund", code: "012737", name: "广发创新药ETF联接A", board: "创新药" },
      { type: "fund", code: "019999", name: "无板块基金", board: "" },
      { type: "fund", code: "020001", name: "无板块字段基金", board: "" },
    ]);
  });

  it("非数组输入回退空数组", () => {
    expect(cleanHotspotRelated(null)).toEqual([]);
    expect(cleanHotspotRelated({ type: "fund", code: "1", name: "x" })).toEqual([]);
    expect(cleanHotspotRelated("[]")).toEqual([]);
  });
});
