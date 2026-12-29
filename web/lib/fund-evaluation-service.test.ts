import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  dsGet: vi.fn(),
  listFundPositions: vi.fn(),
  getInvestorProfile: vi.fn(),
  findUnique: vi.fn(),
  findMany: vi.fn(),
  findFirst: vi.fn(),
  upsert: vi.fn(),
}));

vi.mock("./prisma", () => ({
  prisma: {
    fundEvaluation: {
      findUnique: mocks.findUnique,
      findMany: mocks.findMany,
      findFirst: mocks.findFirst,
      upsert: mocks.upsert,
    },
  },
}));
vi.mock("./data-service", () => ({ dsGet: mocks.dsGet }));
vi.mock("./fund-positions", () => ({ listFundPositions: mocks.listFundPositions }));
vi.mock("./investor-profile", () => ({ getInvestorProfile: mocks.getInvestorProfile }));

import {
  FUND_SNAPSHOT_REUSE_MS,
  evaluateFund,
  fundInputHash,
  getFundEvaluationById,
  getLatestFundEvaluation,
  listFundEvaluations,
  persistFundDossier,
  viewSnapshot,
} from "./fund-evaluation";
import { FUND_METHODOLOGY_VERSION, type FundDossier, type FundWindow } from "./fund-facts";

const NOW = new Date("2026-12-29T10:00:00Z");

const win = (
  key: FundWindow["key"],
  total: number | null,
  dd: number | null = 15,
  spanDays = 365,
): FundWindow => ({
  key,
  label: key,
  startDate: "2025-12-29",
  endDate: "2026-12-29",
  spanDays,
  totalReturnPct: total,
  annualizedReturnPct: total,
  annualizedVolatilityPct: 12,
  maxDrawdownPct: dd,
  drawdownPeakDate: "2026-03-01",
  drawdownTroughDate: "2026-04-01",
  recoveryDate: null,
  recoveryDays: null,
  observations: 244,
});

function dossier(over: Partial<FundDossier> = {}): FundDossier {
  return {
    code: "110022",
    asOf: "2026-12-29",
    status: "ok",
    degraded: false,
    note: null,
    source: "akshare",
    identity: {
      fullName: "示例基金",
      name: "示例基金",
      type: "股票型",
      inceptionDate: "2010-08-20",
      sizeText: "101.09亿元",
      sizeAsOf: "2026-09-30",
      manager: "张三",
      company: "示例基金公司",
      custodian: "示例银行",
      benchmark: "示例指数*85%+债券*15%",
      trackingTarget: null,
      annualFees: { managementPct: 1.2, custodianPct: 0.2, salesServicePct: null },
      supported: true,
      unsupportedReason: null,
    },
    performance: {
      basis: "dividend_reinvested_nav_growth",
      startDate: "2010-08-20",
      endDate: "2026-12-29",
      observations: 3955,
      windows: [win("1y", 12.34), win("3y", 20), win("sinceInception", 300, 30, 5000)],
      dataGaps: [],
      peer: {
        group: "股票型",
        asOf: "2026-12-29",
        sampleSize: 1102,
        sampleSizes: { oneYear: 1080, threeYear: 900, sinceInception: 700 },
        percentiles: { oneYearPct: 88.9, threeYearPct: 60, sinceInceptionPct: null },
      },
    },
    disclosure: null,
    gaps: [],
    sources: ["ak.fund_overview_em", "ak.fund_open_fund_info_em", "ak.fund_open_fund_rank_em"],
    ...over,
  };
}

function investorProfile(over: Record<string, unknown> = {}) {
  return {
    id: "default",
    experienceLevel: "beginner",
    explanationStyle: "plain_language",
    responseVerbosity: "balanced",
    preferredLanguage: "zh-CN",
    explainJargon: true,
    showEvidence: true,
    showCounterEvidence: true,
    investmentHorizon: "long_term",
    riskTolerance: "balanced",
    maxDrawdownPct: 35,
    communicationPrefs: {},
    productRestrictions: [] as string[],
    version: 1,
    createdAt: null as string | null,
    updatedAt: null as string | null,
    ...over,
  };
}

function position(over: Record<string, unknown> = {}) {
  return {
    id: "pos-1",
    code: "000001",
    shares: 1000,
    avgCost: 2,
    confirmedAt: "2026-12-01T00:00:00.000Z",
    note: null as string | null,
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...over,
  };
}

type ViewRow = Parameters<typeof viewSnapshot>[0];

function snapshotRow(over: Partial<ViewRow> = {}): ViewRow {
  const facts = dossier();
  return {
    id: "snap-existing",
    code: "110022",
    methodologyVersion: FUND_METHODOLOGY_VERSION,
    inputHash: fundInputHash(facts),
    status: "ok",
    asOf: "2026-12-29",
    factsJson: JSON.stringify(facts),
    createdAt: new Date("2026-12-29T07:00:00Z"),
    verifiedAt: new Date("2026-12-29T08:00:00Z"),
    ...over,
  };
}

beforeEach(() => {
  mocks.dsGet.mockReset().mockResolvedValue(dossier());
  mocks.listFundPositions.mockReset().mockResolvedValue([position()]);
  mocks.getInvestorProfile.mockReset().mockResolvedValue(investorProfile());
  mocks.findUnique.mockReset().mockResolvedValue(null);
  mocks.findMany.mockReset().mockResolvedValue([]);
  mocks.findFirst.mockReset().mockResolvedValue(null);
  mocks.upsert.mockReset().mockImplementation(async (args: { create: Record<string, unknown> }) => ({
    id: "snap-new",
    ...args.create,
  }));
});

describe("evaluateFund 的复用门禁", () => {
  it("没有快照 ⇒ 以 180s 预算取数并生成新快照", async () => {
    mocks.upsert.mockImplementationOnce(async (args: { create: Record<string, unknown> }) => ({
      id: "snap-new",
      ...args.create,
    }));

    const result = await evaluateFund("110022", { now: NOW });

    expect(result).toEqual({ snapshotId: "snap-new", reused: false, outcome: "created" });
    expect(mocks.findFirst).toHaveBeenCalledWith({
      where: { code: "110022" },
      orderBy: [{ verifiedAt: "desc" }, { createdAt: "desc" }],
    });
    expect(mocks.dsGet).toHaveBeenCalledTimes(1);
    expect(mocks.dsGet).toHaveBeenCalledWith("/fund/dossier", { code: "110022" }, 180_000);
    expect(mocks.upsert).toHaveBeenCalledTimes(1);
  });

  it("当前方法版本、status=ok、核验未满 6h、asOf 未过期 ⇒ reused 且不取数", async () => {
    mocks.findFirst.mockResolvedValueOnce(snapshotRow());

    const result = await evaluateFund("110022", { now: NOW });

    expect(result).toEqual({ snapshotId: "snap-existing", reused: true, outcome: "reused" });
    expect(mocks.dsGet).not.toHaveBeenCalled();
    expect(mocks.findUnique).not.toHaveBeenCalled();
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("verifiedAt 恰好 6 小时前 ⇒ 不复用，必须重新取数", async () => {
    mocks.findFirst.mockResolvedValueOnce(
      snapshotRow({ verifiedAt: new Date(NOW.getTime() - FUND_SNAPSHOT_REUSE_MS) }),
    );

    const result = await evaluateFund("110022", { now: NOW });

    expect(result).toEqual({ snapshotId: "snap-new", reused: false, outcome: "created" });
    expect(mocks.dsGet).toHaveBeenCalledTimes(1);
  });

  it("verifiedAt 在 6 小时窗口内（差 1ms 到边界）⇒ 仍可复用", async () => {
    mocks.findFirst.mockResolvedValueOnce(
      snapshotRow({ verifiedAt: new Date(NOW.getTime() - FUND_SNAPSHOT_REUSE_MS + 1) }),
    );

    const result = await evaluateFund("110022", { now: NOW });

    expect(result).toEqual({ snapshotId: "snap-existing", reused: true, outcome: "reused" });
    expect(mocks.dsGet).not.toHaveBeenCalled();
  });

  it("asOf 恰好 10 天（时效阈值边界）⇒ 仍可复用", async () => {
    mocks.findFirst.mockResolvedValueOnce(snapshotRow({ asOf: "2026-12-19" }));

    const result = await evaluateFund("110022", { now: NOW });

    expect(result).toEqual({ snapshotId: "snap-existing", reused: true, outcome: "reused" });
    expect(mocks.dsGet).not.toHaveBeenCalled();
  });

  const gateCases: [string, Partial<ViewRow>][] = [
    ["旧方法版本", { methodologyVersion: "fund-facts-v0" }],
    ["status=partial", { status: "partial" }],
    ["status=insufficient", { status: "insufficient" }],
    ["verifiedAt 超过 6 小时 1ms", { verifiedAt: new Date(NOW.getTime() - FUND_SNAPSHOT_REUSE_MS - 1) }],
    ["verifiedAt 晚于 now（时钟异常）", { verifiedAt: new Date(NOW.getTime() + 1) }],
    ["asOf 过期（11 天前）", { asOf: "2026-12-18" }],
    ["asOf 晚于当前日期", { asOf: "2026-12-30" }],
    ["asOf 缺失", { asOf: null }],
    ["asOf 无效", { asOf: "2026-99-99" }],
  ];

  it.each(gateCases)("%s ⇒ 必须取数，且不复用旧快照结果", async (_label, patch) => {
    mocks.findFirst.mockResolvedValueOnce(snapshotRow(patch));

    const result = await evaluateFund("110022", { now: NOW });

    expect(result).toEqual({ snapshotId: "snap-new", reused: false, outcome: "created" });
    expect(mocks.findFirst).toHaveBeenCalledTimes(1);
    expect(mocks.dsGet).toHaveBeenCalledTimes(1);
    expect(mocks.dsGet).toHaveBeenCalledWith("/fund/dossier", { code: "110022" }, 180_000);
    expect(mocks.upsert).toHaveBeenCalledTimes(1);
  });

  it("refresh=true ⇒ 跳过复用检查，即使快照完全可用也重新取数；同事实确认返回 verified", async () => {
    const existing = snapshotRow();
    mocks.findFirst.mockResolvedValueOnce(existing);
    mocks.findUnique.mockResolvedValueOnce(existing);
    mocks.upsert.mockImplementationOnce(async (args: { update: Record<string, unknown> }) => ({
      ...existing,
      ...args.update,
    }));

    const result = await evaluateFund("110022", { refresh: true, now: NOW });

    expect(result).toEqual({ snapshotId: "snap-existing", reused: false, outcome: "verified" });
    expect(mocks.findFirst).not.toHaveBeenCalled();
    expect(mocks.dsGet).toHaveBeenCalledTimes(1);
    expect(mocks.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ update: { verifiedAt: NOW } }),
    );
  });

  it("取数失败（Error）⇒ 错误消息以「基金事实取数失败」开头且不落库", async () => {
    mocks.dsGet.mockRejectedValueOnce(new Error("data-service timeout after 180000ms"));

    await expect(evaluateFund("110022", { now: NOW })).rejects.toThrow(
      /^基金事实取数失败：data-service timeout after 180000ms$/,
    );
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("取数失败（非 Error）⇒ 同样包装前缀", async () => {
    mocks.dsGet.mockRejectedValueOnce("connection reset");

    await expect(evaluateFund("110022", { now: NOW })).rejects.toThrow(
      /^基金事实取数失败：connection reset$/,
    );
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("非法基金代码 ⇒ 不查快照也不取数", async () => {
    await expect(evaluateFund("12345", { now: NOW })).rejects.toThrow("基金代码必须是 6 位数字");
    expect(mocks.findFirst).not.toHaveBeenCalled();
    expect(mocks.dsGet).not.toHaveBeenCalled();
  });
});

describe("persistFundDossier 的首次落库与同事实确认", () => {
  it("首次落库：create 写入 createdAt/verifiedAt=now，outcome=created", async () => {
    const facts = dossier();
    const inputHash = fundInputHash(facts);
    const where = {
      code_methodologyVersion_inputHash: {
        code: "110022",
        methodologyVersion: FUND_METHODOLOGY_VERSION,
        inputHash,
      },
    };

    const result = await persistFundDossier(facts, "110022", NOW);

    expect(result.outcome).toBe("created");
    expect(result.dossier).toEqual(facts);
    expect(result.assessment.status).toBe("ok");
    expect(result.row).toMatchObject({ id: "snap-new", createdAt: NOW, verifiedAt: NOW });
    expect(mocks.findUnique).toHaveBeenCalledWith({ where });
    expect(mocks.upsert).toHaveBeenCalledWith({
      where,
      create: {
        code: "110022",
        methodologyVersion: FUND_METHODOLOGY_VERSION,
        inputHash,
        status: "ok",
        asOf: "2026-12-29",
        factsJson: JSON.stringify(facts),
        createdAt: NOW,
        verifiedAt: NOW,
      },
      update: { verifiedAt: NOW },
    });
  });

  it("相同 code/methodologyVersion/facts hash 已存在 ⇒ 只更新 verifiedAt，保留 createdAt 与事实", async () => {
    const facts = dossier();
    const createdAt = new Date("2026-12-20T00:00:00.000Z");
    const oldVerifiedAt = new Date("2026-12-28T00:00:00.000Z");
    const firstFactsJson = JSON.stringify(facts);
    const existing = {
      id: "snap-existing",
      code: "110022",
      methodologyVersion: FUND_METHODOLOGY_VERSION,
      inputHash: fundInputHash(facts),
      status: "ok",
      asOf: "2026-12-29",
      factsJson: firstFactsJson,
      createdAt,
      verifiedAt: oldVerifiedAt,
    };
    const verifiedNow = new Date("2026-12-29T12:00:00.000Z");
    mocks.findUnique.mockResolvedValueOnce(existing);
    mocks.upsert.mockImplementationOnce(async (args: { update: Record<string, unknown> }) => ({
      ...existing,
      ...args.update,
    }));

    const result = await persistFundDossier(facts, "110022", verifiedNow);

    expect(result.outcome).toBe("verified");
    expect(mocks.findUnique).toHaveBeenCalledTimes(1);
    expect(mocks.upsert).toHaveBeenCalledTimes(1);
    const upsertArg = mocks.upsert.mock.calls[0][0] as { update: Record<string, unknown> };
    expect(upsertArg.update).toEqual({ verifiedAt: verifiedNow });
    expect(Object.keys(upsertArg.update)).toEqual(["verifiedAt"]);
    expect(result.row.id).toBe("snap-existing");
    expect(result.row.createdAt).toBe(createdAt);
    expect(result.row.factsJson).toBe(firstFactsJson);
    expect(result.row.verifiedAt).toBe(verifiedNow);
  });

  it("相同 code/methodologyVersion 但 facts hash 不同 ⇒ 以新 hash create 新快照，outcome=created", async () => {
    const oldFacts = dossier();
    const changedFacts = dossier({ note: "上游补充事实后重新核验" });
    const oldHash = fundInputHash(oldFacts);
    const newHash = fundInputHash(changedFacts);
    expect(newHash).not.toBe(oldHash);
    const existing = {
      id: "snap-old",
      code: "110022",
      methodologyVersion: FUND_METHODOLOGY_VERSION,
      inputHash: oldHash,
      status: "ok",
      asOf: "2026-12-29",
      factsJson: JSON.stringify(oldFacts),
      createdAt: new Date("2026-12-20T00:00:00.000Z"),
      verifiedAt: new Date("2026-12-28T00:00:00.000Z"),
    };
    mocks.findUnique.mockImplementationOnce(
      async (args: { where: { code_methodologyVersion_inputHash: { inputHash: string } } }) =>
        args.where.code_methodologyVersion_inputHash.inputHash === oldHash ? existing : null,
    );
    mocks.upsert.mockImplementationOnce(async (args: { create: Record<string, unknown> }) => ({
      id: "snap-new-hash",
      ...args.create,
    }));

    const result = await persistFundDossier(changedFacts, "110022", NOW);

    expect(result.outcome).toBe("created");
    expect(result.row.id).toBe("snap-new-hash");
    const upsertArg = mocks.upsert.mock.calls[0][0] as {
      where: { code_methodologyVersion_inputHash: { inputHash: string } };
      create: Record<string, unknown>;
      update: Record<string, unknown>;
    };
    expect(upsertArg.where.code_methodologyVersion_inputHash.inputHash).toBe(newHash);
    expect(upsertArg.create.factsJson).toBe(JSON.stringify(changedFacts));
    expect(upsertArg.create.createdAt).toBe(NOW);
    expect(upsertArg.update).toEqual({ verifiedAt: NOW });
  });

  it("非法事实在落库前抛校验错误，且不访问数据库", async () => {
    await expect(
      persistFundDossier({ ...dossier(), code: "000000" }, "110022", NOW),
    ).rejects.toThrow("基金事实响应的代码与请求不一致");
    expect(mocks.findUnique).not.toHaveBeenCalled();
    expect(mocks.upsert).not.toHaveBeenCalled();
  });
});

describe("viewSnapshot 的重算与输出", () => {
  it("输出 verifiedAt，并按当前档案与持仓重算适配结果", async () => {
    const row = snapshotRow();

    const view = await viewSnapshot(row, NOW);

    expect(view.id).toBe("snap-existing");
    expect(view.code).toBe("110022");
    expect(view.createdAt).toBe("2026-12-29T07:00:00.000Z");
    expect(view.verifiedAt).toBe("2026-12-29T08:00:00.000Z");
    expect(view.dossier).toEqual(dossier());
    expect(view.assessment.status).toBe("ok");
    expect(view.suitability.status).toBe("can_discuss_conditions");
    expect(view.conditions).toEqual({
      investmentHorizon: "long_term",
      riskTolerance: "balanced",
      maxDrawdownPct: 35,
      productRestrictions: [],
      profileDegraded: false,
      positionsRecorded: 1,
    });
  });

  it("同一快照在档案/持仓改变后重算适配，不改写历史事实或时间", async () => {
    const row = snapshotRow();
    const originalFactsJson = row.factsJson;

    mocks.getInvestorProfile.mockResolvedValueOnce(
      investorProfile({ riskTolerance: "conservative" }),
    );
    const before = await viewSnapshot(row, NOW);
    expect(before.suitability.status).toBe("not_suitable");
    expect(
      before.suitability.reasons.some(
        (r: { code: string; severity: string }) => r.code === "risk" && r.severity === "blocker",
      ),
    ).toBe(true);
    expect(before.conditions.profileDegraded).toBe(false);

    mocks.getInvestorProfile.mockResolvedValueOnce(investorProfile());
    mocks.listFundPositions.mockResolvedValueOnce([
      position(),
      position({ id: "pos-2", code: "000002", shares: 500, avgCost: 3 }),
    ]);
    const after = await viewSnapshot(row, NOW);

    expect(after.suitability.status).toBe("can_discuss_conditions");
    expect(after.assessment.status).toBe("ok");
    expect(after.conditions.positionsRecorded).toBe(2);
    expect(after.verifiedAt).toBe(before.verifiedAt);
    expect(after.createdAt).toBe(before.createdAt);
    expect(after.dossier).toEqual(before.dossier);
    expect(row.factsJson).toBe(originalFactsJson);
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("档案读取降级时即使字段齐全也不能给 can_discuss_conditions", async () => {
    mocks.getInvestorProfile.mockResolvedValueOnce(investorProfile({ degraded: true }));

    const view = await viewSnapshot(snapshotRow(), NOW);

    expect(view.suitability.status).toBe("needs_information");
    expect(view.suitability.status).not.toBe("can_discuss_conditions");
    expect(view.suitability.missing).toContain("profile");
    expect(view.conditions.profileDegraded).toBe(true);
    expect(
      view.suitability.reasons.some(
        (r: { code: string; severity: string }) => r.code === "profile" && r.severity === "blocker",
      ),
    ).toBe(true);
  });

  const invalidFactsCases: [string, string, RegExp][] = [
    ["代码不一致", JSON.stringify({ ...dossier(), code: "000000" }), /基金事实响应的代码与请求不一致/],
    ["状态无法识别", JSON.stringify({ ...dossier(), status: "broken" }), /基金事实响应状态无法识别/],
  ];

  it.each(invalidFactsCases)("响应事实非法（%s）⇒ 抛校验错误且不读取档案/持仓", async (_label, factsJson, error) => {
    await expect(viewSnapshot(snapshotRow({ factsJson }), NOW)).rejects.toThrow(error);
    expect(mocks.getInvestorProfile).not.toHaveBeenCalled();
    expect(mocks.listFundPositions).not.toHaveBeenCalled();
  });

  it("事实 JSON 无法解析 ⇒ 抛错而不伪造评价", async () => {
    await expect(viewSnapshot(snapshotRow({ factsJson: "{not-json" }), NOW)).rejects.toThrow();
    expect(mocks.getInvestorProfile).not.toHaveBeenCalled();
    expect(mocks.listFundPositions).not.toHaveBeenCalled();
  });
});

describe("评估快照查询", () => {
  it("getLatestFundEvaluation 按 code 查询，并按 verifiedAt、createdAt 倒序取最新", async () => {
    const row = snapshotRow();
    mocks.findFirst.mockResolvedValueOnce(row);

    const result = await getLatestFundEvaluation("110022");

    expect(result).toBe(row);
    expect(mocks.findFirst).toHaveBeenCalledWith({
      where: { code: "110022" },
      orderBy: [{ verifiedAt: "desc" }, { createdAt: "desc" }],
    });
  });

  it("getFundEvaluationById 缺失返回 null，存在时返回 viewSnapshot 结果", async () => {
    mocks.findUnique.mockResolvedValueOnce(null);
    await expect(getFundEvaluationById("snap-missing", NOW)).resolves.toBeNull();

    mocks.findUnique.mockResolvedValueOnce(snapshotRow());
    const view = await getFundEvaluationById("snap-existing", NOW);
    expect(view?.verifiedAt).toBe("2026-12-29T08:00:00.000Z");
    expect(mocks.findUnique).toHaveBeenLastCalledWith({ where: { id: "snap-existing" } });
  });

  it("listFundEvaluations 使用 verifiedAt 倒序、select 明确字段并把日期映射为 ISO", async () => {
    const rows = [
      {
        id: "snap-new",
        code: "110022",
        methodologyVersion: FUND_METHODOLOGY_VERSION,
        inputHash: "hash-new",
        status: "ok",
        asOf: "2026-12-29",
        createdAt: new Date("2026-12-21T01:02:03.000Z"),
        verifiedAt: new Date("2026-12-29T09:08:07.000Z"),
      },
      {
        id: "snap-old",
        code: "110022",
        methodologyVersion: FUND_METHODOLOGY_VERSION,
        inputHash: "hash-old",
        status: "partial",
        asOf: null,
        createdAt: new Date("2026-12-20T01:02:03.000Z"),
        verifiedAt: new Date("2026-12-28T09:08:07.000Z"),
      },
    ];
    mocks.findMany.mockResolvedValueOnce(rows);

    const list = await listFundEvaluations({ code: "110022", limit: 5 });

    expect(mocks.findMany).toHaveBeenCalledWith({
      where: { code: "110022" },
      orderBy: [{ verifiedAt: "desc" }, { createdAt: "desc" }],
      take: 5,
      select: {
        id: true,
        code: true,
        methodologyVersion: true,
        inputHash: true,
        status: true,
        asOf: true,
        createdAt: true,
        verifiedAt: true,
      },
    });
    expect(list).toEqual([
      {
        id: "snap-new",
        code: "110022",
        methodologyVersion: FUND_METHODOLOGY_VERSION,
        inputHash: "hash-new",
        status: "ok",
        asOf: "2026-12-29",
        createdAt: "2026-12-21T01:02:03.000Z",
        verifiedAt: "2026-12-29T09:08:07.000Z",
      },
      {
        id: "snap-old",
        code: "110022",
        methodologyVersion: FUND_METHODOLOGY_VERSION,
        inputHash: "hash-old",
        status: "partial",
        asOf: null,
        createdAt: "2026-12-20T01:02:03.000Z",
        verifiedAt: "2026-12-28T09:08:07.000Z",
      },
    ]);
  });
});
