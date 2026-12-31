import { beforeEach, describe, expect, it, vi } from "vitest";

// D1（CR7-11）：ingestDigests 两条此前只靠集成测试覆盖的语义——
// ① (date,title) 200 字截断去重（库内与入库双侧一致）
// ② P2002 唯一约束竞态分支（并发 ingest 的"先读后写"兜底，CR-11）
// 热点基金化后：关联基金只按受控主题规则生成（忽略负载 relatedCodes）；
// 读侧与存量回填同样只认基金。prisma 全 mock，不触真实库。

const findMany = vi.fn();
const create = vi.fn();
const update = vi.fn();
const productFindMany = vi.fn();

vi.mock("@/lib/prisma", () => ({
  prisma: {
    hotspotDigest: {
      findMany: (...a: unknown[]) => findMany(...a),
      create: (...a: unknown[]) => create(...a),
      update: (...a: unknown[]) => update(...a),
    },
    product: { findMany: (...a: unknown[]) => productFindMany(...a) },
  },
}));

import { backfillHotspotFundRelations, ingestDigests, toDigestRow } from "./hotspots";

type FundRow = { code: string; name: string; tags?: unknown };

const dbRow = (over: Record<string, unknown> = {}) => ({
  id: "r1",
  date: new Date("2026-09-25T00:00:00.000Z"),
  title: "t",
  summary: "",
  boardTags: "[]",
  sourceUrls: "[]",
  relatedCodes: "[]",
  newsSource: null,
  engine: null,
  degraded: false,
  note: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  ...over,
});

const storedRelated = (callIndex = 0) =>
  JSON.parse(create.mock.calls[callIndex][0].data.relatedCodes) as Array<{
    type: string;
    code: string;
    name: string;
    board: string;
  }>;

const productCalls = () =>
  productFindMany.mock.calls.map(([args]) => args as Record<string, any>);

/** 按「基金名称关键词」返回候选（真实查询是 name contains；这里按关键词分派便于断言）。 */
function mockFundsByName(table: Record<string, FundRow[]>) {
  productFindMany.mockImplementation(async (args: any) => {
    if (args?.where?.type !== "fund") return [];
    return table[args.where.name?.contains] ?? [];
  });
}

beforeEach(() => {
  findMany.mockReset();
  create.mockReset();
  update.mockReset();
  productFindMany.mockReset();
  productFindMany.mockResolvedValue([]);
});

describe("ingestDigests（D1：去重与竞态）", () => {
  it("① 库内已有前 200 字相同的长标题 → 截断去重命中，skipped", async () => {
    const longTitle = "长".repeat(250);
    findMany.mockResolvedValue([{ title: longTitle }]); // 库内存的是未截断原串
    create.mockResolvedValue(dbRow());
    const res = await ingestDigests({
      date: "2026-09-25",
      items: [{ title: longTitle.slice(0, 200) }], // 新批次标题被截断到 200
    });
    expect(res.skipped).toBe(1);
    expect(res.inserted).toBe(0);
    expect(create).not.toHaveBeenCalled();
  });

  it("①b 同批内重复标题 → 第二条 skipped", async () => {
    findMany.mockResolvedValue([]);
    create.mockResolvedValue(dbRow());
    const res = await ingestDigests({
      date: "2026-09-25",
      items: [{ title: "同一条新闻" }, { title: "同一条新闻" }],
    });
    expect(res.inserted).toBe(1);
    expect(res.skipped).toBe(1);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("② create 抛 P2002（并发先读后写竞态）→ 按已存在处理，不重复卡片", async () => {
    findMany.mockResolvedValue([]); // 读时库里没有
    create.mockRejectedValueOnce({ code: "P2002" }); // 写时撞唯一约束
    create.mockResolvedValue(dbRow());
    const res = await ingestDigests({
      date: "2026-09-25",
      items: [{ title: "竞态标题" }, { title: "后续正常标题" }],
    });
    expect(res.inserted).toBe(1); // 第二条正常入库
    expect(res.skipped).toBe(1); // P2002 的那条跳过
  });

  it("②b 非 P2002 错误原样上抛（不吞真实故障）", async () => {
    findMany.mockResolvedValue([]);
    create.mockRejectedValueOnce(new Error("db down"));
    await expect(
      ingestDigests({ date: "2026-09-25", items: [{ title: "x" }] }),
    ).rejects.toThrow("db down");
  });

  it("③ 非法 date 前置拒绝", async () => {
    await expect(
      ingestDigests({ date: "20260925", items: [] }),
    ).rejects.toThrow("invalid date");
  });
});

// 热点基金化（2026-12-30）：关联基金不再信任 DS 负载里的 relatedCodes，
// 只按 `lib/hotspot-funds.ts` 受控主题规则匹配基金名称关键词（仅研究线索）。
describe("ingestDigests 基金关联（规则重算，忽略负载 relatedCodes）", () => {
  it("按规则写入基金，忽略负载里的股票与伪造基金，排除不合格类型", async () => {
    findMany.mockResolvedValue([]);
    create.mockResolvedValue(dbRow());
    mockFundsByName({
      半导体: [
        { code: "008889", name: "半导体主题B", tags: ["股票型"] },
        { code: "008888", name: "半导体ETF联接A", tags: ["指数型", "ETF联接"] },
        { code: "008887", name: "半导体QDII", tags: ["QDII-普通股票"] },
        { code: "008886", name: "半导体货币", tags: ["货币市场型"] },
        { code: "008885", name: "其它主题", tags: ["股票型"] },
      ],
    });

    await ingestDigests({
      date: "2026-09-30",
      items: [
        {
          title: "芯片设备走强",
          boardTags: ["半导体"],
          relatedCodes: [
            { type: "stock", code: "600056", name: "中国医药", board: "创新药" },
            { type: "fund", code: "PAYLOAD", name: "负载伪造基金", board: "半导体" },
          ],
        },
      ],
    });

    expect(storedRelated()).toEqual([
      { type: "fund", code: "008888", name: "半导体ETF联接A", board: "半导体" },
      { type: "fund", code: "008889", name: "半导体主题B", board: "半导体" },
    ]);
    const raw = create.mock.calls[0][0].data.relatedCodes as string;
    expect(raw).not.toContain("600056");
    expect(raw).not.toContain("PAYLOAD");
    expect(productCalls().every((a) => a.where?.type === "fund")).toBe(true);
  });

  it("boardTags 全未命中才用标题兜底；标签已命中时不混入标题里的其它主题", async () => {
    findMany.mockResolvedValue([]);
    create.mockResolvedValue(dbRow());
    mockFundsByName({
      消费: [{ code: "K001", name: "消费主题基金", tags: ["股票型"] }],
      人工智能: [{ code: "A001", name: "人工智能主题基金", tags: ["股票型"] }],
      创新药: [{ code: "Y001", name: "创新药主题基金", tags: ["股票型"] }],
    });

    const res = await ingestDigests({
      date: "2026-09-30",
      items: [
        { title: "AI大模型算力突破", boardTags: ["消费"] },
        { title: "创新药出海再传捷报", boardTags: ["未收录板块"] },
      ],
    });

    expect(res.inserted).toBe(2);
    expect(storedRelated(0)).toEqual([
      { type: "fund", code: "K001", name: "消费主题基金", board: "消费" },
    ]);
    expect(storedRelated(1)).toEqual([
      { type: "fund", code: "Y001", name: "创新药主题基金", board: "创新药" },
    ]);
    const queried = productCalls().map((a) => a.where.name.contains as string);
    expect(queried).toContain("消费");
    expect(queried).toContain("创新药");
    expect(queried).not.toContain("人工智能"); // 第一张卡标签已命中消费，不得再打标题里的 AI 主题
  });

  it("同批共享查询缓存避免 N+1：同关键词只查一次，跳过项不触发查询，查询参数不截断", async () => {
    findMany.mockResolvedValue([]);
    create.mockResolvedValue(dbRow());
    mockFundsByName({ 港股: [{ code: "H001", name: "港股主题基金", tags: ["股票型"] }] });

    const res = await ingestDigests({
      date: "2026-09-25",
      items: [
        { title: "港股科技走强", boardTags: ["港股"] },
        { title: "港股科技走强", boardTags: ["港股"] }, // 同批重复，跳过且不查
        { title: "港股通资金流入", boardTags: ["港股"] },
      ],
    });

    expect(res.inserted).toBe(2);
    expect(res.skipped).toBe(1);
    const calls = productCalls();
    const names = calls.map((a) => a.where.name.contains as string);
    expect(names).toEqual(["港股", "恒生", "香港", "H股", "沪港深", "中概", "恒指"]);
    expect(new Set(names).size).toBe(names.length); // 跨卡共享缓存，无重复查询
    expect(calls[0]).toEqual({
      where: { type: "fund", name: { contains: "港股" } },
      select: { code: true, name: true, tags: true },
      orderBy: { code: "asc" },
    });
    expect(calls.every((a) => a.take === undefined)).toBe(true); // 不在 SQL 层截断，先取全候选再按白名单过滤/取前3
    expect(storedRelated(0)).toEqual([
      { type: "fund", code: "H001", name: "港股主题基金", board: "港股" },
    ]);
    expect(storedRelated(1).map((r) => r.code)).toEqual(["H001"]);
  });

  it("主题顺序 + 每主题最多 3 只 + 整卡最多 8 只，主题内代码升序", async () => {
    findMany.mockResolvedValue([]);
    create.mockResolvedValue(dbRow());
    const mk = (keyword: string, codes: string[]): FundRow[] =>
      codes.map((c) => ({ code: c, name: `${keyword}主题${c}`, tags: ["股票型"] }));
    mockFundsByName({
      消费: mk("消费", ["K004", "K001", "K003", "K002"]),
      传媒: mk("传媒", ["M003", "M001", "M004", "M002"]),
      港股: mk("港股", ["H004", "H001", "H003", "H002"]),
    });

    await ingestDigests({
      date: "2026-09-25",
      // 标签输入顺序故意打乱，输出按规则命中顺序：消费 → 传媒 → 港股
      items: [{ title: "多主题共振", boardTags: ["港股", "传媒", "消费"] }],
    });

    expect(storedRelated().map((r) => `${r.board}:${r.code}`)).toEqual([
      "消费:K001",
      "消费:K002",
      "消费:K003",
      "传媒:M001",
      "传媒:M002",
      "传媒:M003",
      "港股:H001",
      "港股:H002",
    ]);
  });

  it("0 命中落空数组且不查询基金候选", async () => {
    findMany.mockResolvedValue([]);
    create.mockResolvedValue(dbRow());
    await ingestDigests({
      date: "2026-09-25",
      items: [{ title: "市场窄幅震荡", boardTags: ["未收录板块"] }],
    });
    expect(storedRelated()).toEqual([]);
    expect(productFindMany).not.toHaveBeenCalled();
  });
});

// CR8-3（2026-10-01）：`sourceUrls` 从裸 URL 升级为 `{url,title}`（标题此前在 ds
// 返回时被丢掉，前端拿不到 ⇒ 三个无差别的「原文」）。写侧归一化 + 读侧兼容存量
// 纯字符串行——同 CR8-8 那条教训：**只改写侧会留下存量缺口**。
describe("sourceUrls（CR8-3：{url,title} 透传与存量兼容）", () => {
  const storedUrls = () =>
    JSON.parse(create.mock.calls[0][0].data.sourceUrls) as Array<{
      url: string;
      title: string;
    }>;

  const ingestUrls = async (sourceUrls: unknown) => {
    findMany.mockResolvedValue([]);
    create.mockResolvedValue(dbRow());
    await ingestDigests({
      date: "2026-10-01",
      items: [{ title: "标题透传", sourceUrls }],
    });
  };

  const readUrls = (raw: string) =>
    toDigestRow(dbRow({ sourceUrls: raw }) as Parameters<typeof toDigestRow>[0]).sourceUrls;

  it("① 新契约 {url,title} 原样落库", async () => {
    await ingestUrls([{ url: "https://a.com/x", title: "芯片设备板块领涨" }]);
    expect(storedUrls()).toEqual([{ url: "https://a.com/x", title: "芯片设备板块领涨" }]);
  });

  it("①b 旧契约裸字符串 → 补 title 空串，不整条丢弃", async () => {
    await ingestUrls(["https://old.com/1", "https://old.com/2"]);
    expect(storedUrls()).toEqual([
      { url: "https://old.com/1", title: "" },
      { url: "https://old.com/2", title: "" },
    ]);
  });

  it("①c 🔁 反向：脏元素（null/数字/空串/无 url/空 url）被滤，合法元素不受牵连", async () => {
    await ingestUrls([
      null,
      7,
      "",
      { title: "没有链接" },
      { url: "" },
      { url: "https://ok.com", title: undefined },
    ]);
    expect(storedUrls()).toEqual([{ url: "https://ok.com", title: "" }]);
  });

  it("①d 非数组入参按原语义落空数组（本改动不放宽既有兜底）", async () => {
    await ingestUrls("https://not-an-array");
    expect(storedUrls()).toEqual([]);
  });

  it("①e 仍截断到 5 条（本改动不放宽既有上限）", async () => {
    await ingestUrls(
      Array.from({ length: 8 }, (_, i) => ({ url: `https://a.com/${i}`, title: `t${i}` })),
    );
    expect(storedUrls()).toHaveLength(5);
  });

  it("② 读侧：存量行的裸字符串补 title 空串（不重写库也能渲染）", () => {
    expect(readUrls('["https://old.com/1"]')).toEqual([
      { url: "https://old.com/1", title: "" },
    ]);
  });

  it("②b 读侧：新形状原样读出，标题不丢", () => {
    expect(readUrls('[{"url":"https://a.com/x","title":"标题 A"}]')).toEqual([
      { url: "https://a.com/x", title: "标题 A" },
    ]);
  });

  it("②c 读侧：脏 JSON 仍回退空数组", () => {
    expect(readUrls("{not json")).toEqual([]);
  });
});

describe("publishedAt（消息时间：来源时间与 topic 最新时间落库/读侧）", () => {
  const storedUrls = () =>
    JSON.parse(create.mock.calls[0][0].data.sourceUrls) as Array<Record<string, unknown>>;
  const readUrls = (raw: string) =>
    toDigestRow(dbRow({ sourceUrls: raw }) as Parameters<typeof toDigestRow>[0]).sourceUrls;

  it("写侧：来源合法 publishedAt 归一化为 ISO，非法/空值不落该字段", async () => {
    findMany.mockResolvedValue([]);
    create.mockResolvedValue(dbRow());
    await ingestDigests({
      date: "2026-12-31",
      items: [
        {
          title: "消息时间来源",
          sourceUrls: [
            { url: "https://a.com/1", title: "A", publishedAt: "2026-12-31T10:30:00+08:00" },
            { url: "https://a.com/2", title: "B", publishedAt: "not-a-time" },
            { url: "https://a.com/3", title: "C", publishedAt: "" },
            { url: "https://a.com/4", title: "D", publishedAt: null },
          ],
        },
      ],
    });
    expect(storedUrls()).toEqual([
      { url: "https://a.com/1", title: "A", publishedAt: "2026-12-31T02:30:00.000Z" },
      { url: "https://a.com/2", title: "B" },
      { url: "https://a.com/3", title: "C" },
      { url: "https://a.com/4", title: "D" },
    ]);
  });

  it("读侧：来源 publishedAt 合法归一化，非法忽略；旧行无该字段不受影响", () => {
    expect(
      readUrls(
        JSON.stringify([
          { url: "https://a.com/1", title: "A", publishedAt: "2026-12-31T02:30:00.000Z" },
          { url: "https://a.com/2", title: "B", publishedAt: "bad" },
          { url: "https://a.com/3", title: "C" },
          "https://a.com/4",
        ]),
      ),
    ).toEqual([
      { url: "https://a.com/1", title: "A", publishedAt: "2026-12-31T02:30:00.000Z" },
      { url: "https://a.com/2", title: "B" },
      { url: "https://a.com/3", title: "C" },
      { url: "https://a.com/4", title: "" },
    ]);
  });

  it("写侧：item.publishedAt 带时区时间归一化为 UTC Date，非法/缺失写 null", async () => {
    findMany.mockResolvedValue([]);
    create.mockResolvedValue(dbRow());
    await ingestDigests({
      date: "2026-12-31",
      items: [
        { title: "有效时间", publishedAt: "2026-12-31T10:30:00+08:00" },
        { title: "非法时间", publishedAt: "2026-12-31 25:99" },
        { title: "无时间" },
      ],
    });
    expect(create.mock.calls[0][0].data.publishedAt).toEqual(
      new Date("2026-12-31T02:30:00.000Z"),
    );
    expect(create.mock.calls[1][0].data.publishedAt).toBeNull();
    expect(create.mock.calls[2][0].data.publishedAt).toBeNull();
  });

  it("读侧：DigestRow.publishedAt 从 Date 映射为 ISO，旧行缺失/null 保持 null", () => {
    const withTime = toDigestRow(
      dbRow({ publishedAt: new Date("2026-12-31T02:30:00.000Z") }) as Parameters<
        typeof toDigestRow
      >[0],
    );
    expect(withTime.publishedAt).toBe("2026-12-31T02:30:00.000Z");
    expect(
      toDigestRow(dbRow() as Parameters<typeof toDigestRow>[0]).publishedAt,
    ).toBeNull();
  });
});

// OPT-2 刀 1 的契约面：`newsSource` 单值 → `newsSources` 数组。
// 这一列仍是 `String?`（不动 schema、无 migration）⇒ 新行落 JSON 文本，
// 而**存量裸字符串行必须照样读得出来**（CR8-8 那条教训：只改写侧会留存量缺口）。
describe("newsSources（OPT-2：单值 → 数组，存量行不迁移）", () => {
  const written = () => create.mock.calls[0][0].data.newsSource as string | null;
  const rowOf = (raw: unknown) =>
    toDigestRow(dbRow({ newsSource: raw }) as Parameters<typeof toDigestRow>[0]).newsSources;

  it("ds POST 来的真数组 ⇒ 库里落 JSON 文本，读回来还是那两家", async () => {
    findMany.mockResolvedValue([]);
    create.mockResolvedValue(dbRow());
    await ingestDigests({
      date: "2026-09-25",
      newsSources: ["eastmoney-news", "cls"],
      items: [{ title: "甲事件" }],
    });
    expect(JSON.parse(String(written()))).toEqual(["eastmoney-news", "cls"]);
    expect(rowOf(written())).toEqual(["eastmoney-news", "cls"]);
  });

  it("🔁 存量裸字符串行（老契约）读成一条来源，不瞎", () => {
    expect(rowOf("cls")).toEqual(["cls"]);
    expect(rowOf("none")).toEqual(["none"]); // 旧的"全源失败"标记也是一个合法值
    expect(rowOf(String.raw`"eastmoney-news"`)).toEqual(["eastmoney-news"]); // 带引号的单值
  });

  it("空清单落 null 而不是『[]』（读侧不再分『没有源』与『源列表为空』）", async () => {
    findMany.mockResolvedValue([]);
    create.mockResolvedValue(dbRow());
    await ingestDigests({ date: "2026-09-25", newsSources: [], items: [{ title: "乙事件" }] });
    expect(written()).toBe(null);
    expect(rowOf(null)).toEqual([]);
  });

  it("同一家重复只记一次（写侧与读侧同一口径去重）", async () => {
    findMany.mockResolvedValue([]);
    create.mockResolvedValue(dbRow());
    await ingestDigests({
      date: "2026-09-25",
      newsSources: ["cls", "cls", "eastmoney-news"],
      items: [{ title: "丙事件" }],
    });
    expect(JSON.parse(String(written()))).toEqual(["cls", "eastmoney-news"]);
    expect(rowOf('["cls","cls"]')).toEqual(["cls"]);
  });

  it("被手改坏的 JSON 文本当『没有来源』，不抛也不把半截当来源名", () => {
    expect(rowOf("[oops")).toEqual([]);
    expect(rowOf("")).toEqual([]);
  });
});

// 热点基金化读侧：历史行的 relatedCodes 里可能仍存着股票（不迁移存量），
// 读侧必须清洗掉非基金与结构不完整的条目，只让基金穿透到界面。
describe("toDigestRow（读侧：只保留结构完整的基金，历史股票不穿透）", () => {
  const rowWith = (related: unknown) =>
    toDigestRow(
      dbRow({ relatedCodes: JSON.stringify(related) }) as Parameters<typeof toDigestRow>[0],
    );

  it("混合存量：股票/非基金/脏条目被剔除，基金去重保序且不查库", () => {
    const row = rowWith([
      null,
      { type: "stock", code: "600056", name: "中国医药", board: "创新药" },
      { type: "fund", code: "012737", name: "广发创新药ETF联接A", board: "创新药" },
      { type: "fund", code: "012737", name: "重复代码基金", board: "半导体" },
      { type: "fund", code: "019999", name: " 无板块基金 ", board: 123 },
      { type: "fund", code: 123, name: "代码非字符串", board: "创新药" },
      { type: "fund", code: "020000", name: "", board: "创新药" },
      { type: "fund", code: "020001", name: "无板块字段基金" },
      { type: "bond", code: "X1", name: "债券", board: "创新药" },
    ]);
    expect(row.related).toEqual([
      { type: "fund", code: "012737", name: "广发创新药ETF联接A", board: "创新药" },
      { type: "fund", code: "019999", name: "无板块基金", board: "" },
      { type: "fund", code: "020001", name: "无板块字段基金", board: "" },
    ]);
    expect(productFindMany).not.toHaveBeenCalled(); // 读侧纯读
    expect(findMany).not.toHaveBeenCalled();
  });

  it("脏 JSON / 非数组 JSON 仍回退空数组", () => {
    for (const raw of ["{not json", "{}", '"fund"', "null"]) {
      const row = toDigestRow(
        dbRow({ relatedCodes: raw }) as Parameters<typeof toDigestRow>[0],
      );
      expect(row.related).toEqual([]);
    }
  });
});

describe("backfillHotspotFundRelations（存量缺失基金关联行回填）", () => {
  const backfillRow = (over: Record<string, unknown> = {}) => ({
    id: "h1",
    title: "半导体走强",
    boardTags: JSON.stringify(["半导体"]),
    relatedCodes: null as string | null,
    ...over,
  });

  it("只扫描最近缺基金关联的行（≤200），只写 relatedCodes，不清空/不改其它字段", async () => {
    findMany.mockResolvedValue([backfillRow()]);
    update.mockResolvedValue({});
    mockFundsByName({
      半导体: [
        { code: "008888", name: "半导体ETF联接A", tags: ["指数型", "ETF联接"] },
        { code: "008887", name: "半导体QDII", tags: ["QDII-普通股票"] },
      ],
    });

    const res = await backfillHotspotFundRelations();

    expect(res).toEqual({ scanned: 1, updated: 1 });
    expect(findMany).toHaveBeenCalledTimes(1);
    expect(findMany).toHaveBeenCalledWith({
      where: {
        OR: [
          { relatedCodes: null },
          { NOT: { relatedCodes: { contains: '"type":"fund"' } } },
        ],
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 200,
      select: { id: true, title: true, boardTags: true, relatedCodes: true },
    });
    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith({
      where: { id: "h1" },
      data: {
        relatedCodes: JSON.stringify([
          { type: "fund", code: "008888", name: "半导体ETF联接A", board: "半导体" },
        ]),
      },
    });
    expect(create).not.toHaveBeenCalled();
  });

  it("存量股票关联被重算基金替换；boardTags 损坏时按空标签用标题兜底", async () => {
    findMany.mockResolvedValue([
      backfillRow({
        id: "h2",
        title: "人形机器人减速器受关注",
        boardTags: "{broken",
        relatedCodes: JSON.stringify([
          { type: "stock", code: "600056", name: "中国医药", board: "创新药" },
        ]),
      }),
    ]);
    update.mockResolvedValue({});
    mockFundsByName({ 机器人: [{ code: "R001", name: "机器人主题基金", tags: ["混合型"] }] });

    const res = await backfillHotspotFundRelations();
    expect(res).toEqual({ scanned: 1, updated: 1 });
    expect(update).toHaveBeenCalledWith({
      where: { id: "h2" },
      data: {
        relatedCodes: JSON.stringify([
          { type: "fund", code: "R001", name: "机器人主题基金", board: "机器人" },
        ]),
      },
    });
  });

  it("幂等：无命中 null 先补 \"[]\"，重算值相同不写库；二次运行 updated=0", async () => {
    type BRow = { id: string; title: string; boardTags: string; relatedCodes: string | null };
    let rows: BRow[] = [
      backfillRow({ id: "none1", title: "市场窄幅震荡", boardTags: "[]", relatedCodes: null }),
    ];
    findMany.mockImplementation(async (args: any) => {
      const pattern = args.where.OR[1].NOT.relatedCodes.contains as string;
      return rows
        .filter((r) => r.relatedCodes === null || !r.relatedCodes.includes(pattern))
        .slice(0, args.take)
        .map((r) => ({ ...r }));
    });
    update.mockImplementation(async (args: any) => {
      rows = rows.map((r) =>
        r.id === args.where.id ? { ...r, relatedCodes: args.data.relatedCodes } : r,
      );
      return {};
    });

    const first = await backfillHotspotFundRelations();
    expect(first).toEqual({ scanned: 1, updated: 1 });
    expect(update).toHaveBeenCalledTimes(1);
    expect(rows[0].relatedCodes).toBe("[]");

    const second = await backfillHotspotFundRelations();
    expect(second).toEqual({ scanned: 1, updated: 0 }); // "[]" 仍缺 fund → 会被扫到，但值未变不写
    expect(update).toHaveBeenCalledTimes(1);
  });

  it("已有基金关联的行不被选中/覆盖；无基金的股票旧行只改 relatedCodes", async () => {
    const existingFund = JSON.stringify([
      { type: "fund", code: "OLD001", name: "旧基金", board: "半导体" },
    ]);
    const rows = [
      backfillRow({ id: "has", title: "半导体走强", relatedCodes: existingFund }),
      backfillRow({
        id: "missing",
        title: "市场窄幅震荡",
        boardTags: "[]",
        relatedCodes: JSON.stringify([
          { type: "stock", code: "600056", name: "中国医药", board: "创新药" },
        ]),
      }),
    ];
    findMany.mockImplementation(async (args: any) => {
      const pattern = args.where.OR[1].NOT.relatedCodes.contains as string;
      return rows
        .filter((r) => r.relatedCodes === null || !r.relatedCodes.includes(pattern))
        .map((r) => ({ ...r }));
    });
    update.mockResolvedValue({});

    const res = await backfillHotspotFundRelations();
    expect(res).toEqual({ scanned: 1, updated: 1 });
    expect(update).toHaveBeenCalledTimes(1);
    expect(update.mock.calls[0][0]).toEqual({
      where: { id: "missing" },
      data: { relatedCodes: "[]" },
    });
    expect(update.mock.calls.some(([a]) => a.where.id === "has")).toBe(false);
  });

  it("多行共享查询缓存：同主题关键词跨行只查一次", async () => {
    findMany.mockResolvedValue([
      backfillRow({ id: "a", title: "港股科技走强", boardTags: JSON.stringify(["港股"]) }),
      backfillRow({ id: "b", title: "港股市场调整", boardTags: JSON.stringify(["港股"]) }),
    ]);
    update.mockResolvedValue({});
    mockFundsByName({ 港股: [{ code: "H001", name: "港股主题基金", tags: ["股票型"] }] });

    const res = await backfillHotspotFundRelations();
    expect(res).toEqual({ scanned: 2, updated: 2 });
    const names = productCalls().map((a) => a.where.name.contains as string);
    expect(names).toEqual(["港股", "恒生", "香港", "H股", "沪港深", "中概", "恒指"]);
    expect(new Set(names).size).toBe(names.length);
    expect(update).toHaveBeenCalledTimes(2);
  });

  it("没有待回填行时直接返回 {0,0}，不查询基金候选也不写库", async () => {
    findMany.mockResolvedValue([]);
    const res = await backfillHotspotFundRelations();
    expect(res).toEqual({ scanned: 0, updated: 0 });
    expect(productFindMany).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });
});
