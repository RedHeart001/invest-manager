// 热点 → 基金研究线索（唯一规则源）：受控主题别名 → 基金名称关键词。
// 纯函数模块（不直接访问数据库）：查询与缓存由调用方注入，便于守护规则与共享查询。
// 口径：按基金名称关键词匹配，仅作研究线索，不代表成分、持仓或推荐。

export type HotspotFund = {
  type: "fund";
  code: string;
  name: string;
  board: string;
};

export type FundCandidate = {
  code: string;
  name: string;
  /** Product.tags（JSON 数组文本或数组），场外基金通常只含基金类型。 */
  tags?: unknown;
};

export type HotspotTopicRule = {
  /** 命中主题（写入 related[].board）。 */
  board: string;
  /** boardTags / 标题别名，任一命中即该主题命中。 */
  aliases: string[];
  /** 基金名称关键词；基金还须通过类型白名单。 */
  fundKeywords: string[];
};

export type FundCandidateLoader = (keyword: string) => Promise<FundCandidate[]>;

/** 规则顺序即优先级：命中顺序 → 主题内代码升序。 */
export const HOTSPOT_TOPIC_RULES: readonly HotspotTopicRule[] = [
  {
    board: "AI算力",
    aliases: [
      "AI", "人工智能", "大模型", "算力", "GPU", "数据要素", "AIGC", "生成式AI",
      "智算中心", "数据中心", "CPO", "液冷", "英伟达", "机器学习", "深度学习", "云计算", "大数据",
    ],
    fundKeywords: ["人工智能", "AI", "算力", "大数据", "云计算", "数据要素", "数字经济", "计算机", "软件"],
  },
  {
    board: "机器人",
    aliases: ["机器人", "人形机器人", "减速器", "具身智能", "工业自动化", "智能制造"],
    fundKeywords: ["机器人", "智能制造", "先进制造", "高端装备", "工业母机", "自动化"],
  },
  {
    board: "半导体",
    aliases: ["半导体", "芯片", "集成电路", "晶圆", "封测", "存储芯片", "第三代半导体"],
    fundKeywords: ["半导体", "芯片", "集成电路", "封测"],
  },
  {
    board: "创新药",
    aliases: ["创新药", "基因测序", "生物科技", "生物医药", "医药", "医疗", "基因", "CXO", "疫苗", "合成生物", "GLP-1"],
    fundKeywords: ["创新药", "生物医药", "医药", "医疗", "生物科技", "基因", "疫苗", "中药"],
  },
  {
    board: "新能源",
    aliases: ["新能源", "光伏", "储能", "锂电", "锂电池", "风电", "氢能", "充电桩", "碳中和", "绿色电力"],
    fundKeywords: ["新能源", "光伏", "储能", "电池", "锂电", "风电", "氢能", "碳中和", "环保"],
  },
  {
    board: "汽车",
    aliases: ["汽车", "无人驾驶", "特斯拉", "自动驾驶", "智能驾驶", "智能车", "新能源车", "车联网", "汽车零部件"],
    fundKeywords: ["汽车", "智能车", "无人驾驶", "自动驾驶", "特斯拉", "新能源车", "智能驾驶"],
  },
  {
    board: "通信",
    aliases: ["通信", "电信", "5G", "6G", "光通信", "光模块", "卫星通信", "卫星互联网", "通信设备", "运营商"],
    fundKeywords: ["通信", "5G", "电信", "通信设备", "移动互联"],
  },
  {
    board: "消费",
    aliases: ["消费", "白酒", "食品饮料", "家电", "家用电器", "零售", "免税", "社会服务"],
    fundKeywords: ["消费", "白酒", "食品饮料", "家电", "家用电器", "零售", "免税"],
  },
  {
    board: "传媒",
    aliases: ["传媒", "游戏", "影视", "动漫", "出版", "广告营销", "短剧", "院线", "文化传媒"],
    fundKeywords: ["传媒", "游戏", "影视", "动漫", "文化", "出版"],
  },
  {
    board: "黄金有色",
    aliases: ["黄金", "有色", "有色金属", "稀土", "贵金属", "小金属", "白银", "矿业", "工业金属", "能源金属", "铜", "铝"],
    fundKeywords: ["黄金", "有色", "稀土", "贵金属", "矿业", "白银", "金属"],
  },
  {
    board: "港股",
    aliases: ["港股", "恒生", "恒指", "香港", "H股", "港交所", "中概", "沪港深", "港股通", "南向资金", "恒生科技"],
    fundKeywords: ["港股", "恒生", "香港", "H股", "沪港深", "中概", "恒指"],
  },
];

const EXCLUDED_TAG_WORDS = ["货币", "qdii", "fof", "reit", "商品"];
const ACCEPTED_TAG_WORDS = ["股票型", "混合型", "指数型", "债券型", "etf联接"];

function parseTagList(raw: unknown): string[] {
  let value: unknown = raw;
  if (typeof raw === "string") {
    const s = raw.trim();
    if (!s) return [];
    try {
      value = JSON.parse(s);
    } catch {
      value = [s];
    }
  }
  if (!Array.isArray(value)) return [];
  return value
    .map((t) => (typeof t === "string" ? t : t == null ? "" : String(t)).trim())
    .filter(Boolean);
}

/** 仅接受基金类型白名单：股票型/混合型/指数型(含 ETF 联接)/债券型；排除货币/QDII/FOF/REITs/商品。 */
export function isEligibleFundTags(raw: unknown): boolean {
  const tags = parseTagList(raw);
  if (tags.length === 0) return false;
  const text = tags.join(" ").toLowerCase();
  if (EXCLUDED_TAG_WORDS.some((w) => text.includes(w))) return false;
  return ACCEPTED_TAG_WORDS.some((w) => text.includes(w));
}

/** 大小写不敏感的子串匹配；ASCII 字母数字边界的别名（AI/GPU/5G/H股）要求边界外不是 ASCII 字母数字。 */
function includesKeyword(text: string, keyword: string): boolean {
  const hay = text.toLowerCase();
  const needle = keyword.trim().toLowerCase();
  if (!needle) return false;
  const isAsciiAlnum = (ch: string) => /[a-z0-9]/.test(ch);
  const checkLeft = isAsciiAlnum(needle[0]);
  const checkRight = isAsciiAlnum(needle[needle.length - 1]);
  let from = 0;
  while (from <= hay.length - needle.length) {
    const idx = hay.indexOf(needle, from);
    if (idx < 0) return false;
    const before = idx > 0 ? hay[idx - 1] : "";
    const after = idx + needle.length < hay.length ? hay[idx + needle.length] : "";
    const leftOk = !checkLeft || !before || !isAsciiAlnum(before);
    const rightOk = !checkRight || !after || !isAsciiAlnum(after);
    if (leftOk && rightOk) return true;
    from = idx + 1;
  }
  return false;
}

function ruleMatches(rule: HotspotTopicRule, text: string): boolean {
  return rule.aliases.some((alias) => includesKeyword(text, alias));
}

/** 先匹配 boardTags；只有全部未命中时才用 title 兜底（不逐 tag 混合回退）。 */
export function matchedTopicRules(
  boardTags: readonly string[] | null | undefined,
  title: string | null | undefined,
): HotspotTopicRule[] {
  const tags = (boardTags ?? []).map((t) => String(t ?? "").trim()).filter(Boolean);
  if (tags.length > 0) {
    const tagText = tags.join("\n");
    const byTags = HOTSPOT_TOPIC_RULES.filter((rule) => ruleMatches(rule, tagText));
    if (byTags.length > 0) return byTags;
  }
  const titleText = String(title ?? "").trim();
  if (!titleText) return [];
  return HOTSPOT_TOPIC_RULES.filter((rule) => ruleMatches(rule, titleText));
}

export type HotspotTopicInput = {
  boardTags?: readonly string[] | null;
  title?: string | null;
};

export const MAX_FUNDS_PER_TOPIC = 3;
export const MAX_FUNDS_PER_CARD = 8;

/** 按命中规则顺序生成基金关联：每主题 ≤3 只，同卡去重 ≤8 只，主题内代码升序。 */
export async function relatedFundsFor(
  input: HotspotTopicInput,
  loadCandidates: FundCandidateLoader,
): Promise<HotspotFund[]> {
  const rules = matchedTopicRules(input.boardTags, input.title);
  const out: HotspotFund[] = [];
  const seen = new Set<string>();

  for (const rule of rules) {
    if (out.length >= MAX_FUNDS_PER_CARD) break;
    const pool = new Map<string, FundCandidate>();
    for (const keyword of rule.fundKeywords) {
      const candidates = (await loadCandidates(keyword)) ?? [];
      for (const c of candidates) {
        if (!c || typeof c.code !== "string" || typeof c.name !== "string") continue;
        const code = c.code.trim();
        const name = c.name.trim();
        if (!code || !name) continue;
        if (!isEligibleFundTags(c.tags)) continue;
        if (!includesKeyword(name, keyword)) continue;
        if (!pool.has(code)) pool.set(code, { code, name, tags: c.tags });
      }
    }
    const sorted = [...pool.values()].sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0));
    let taken = 0;
    for (const c of sorted) {
      if (taken >= MAX_FUNDS_PER_TOPIC || out.length >= MAX_FUNDS_PER_CARD) break;
      if (seen.has(c.code)) continue;
      seen.add(c.code);
      out.push({ type: "fund", code: c.code, name: c.name, board: rule.board });
      taken += 1;
    }
  }
  return out;
}

/** 读侧清洗历史 relatedCodes：只保留结构完整的基金、同代码去重、保持原顺序。 */
export function cleanHotspotRelated(raw: unknown): HotspotFund[] {
  if (!Array.isArray(raw)) return [];
  const out: HotspotFund[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const r = item as { type?: unknown; code?: unknown; name?: unknown; board?: unknown };
    if (r.type !== "fund") continue;
    const code = typeof r.code === "string" ? r.code.trim() : "";
    const name = typeof r.name === "string" ? r.name.trim() : "";
    if (!code || !name || seen.has(code)) continue;
    seen.add(code);
    out.push({
      type: "fund",
      code,
      name,
      board: typeof r.board === "string" ? r.board.trim() : "",
    });
  }
  return out;
}
