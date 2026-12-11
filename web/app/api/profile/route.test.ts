// R22 / A6：档案 API——白名单、显式生效、待确认审批、来源守卫与恢复默认。
import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;

const state: { profile: Row | null; changes: Row[] } = { profile: null, changes: [] };

const upsert = vi.fn(async ({ create }: { create: Row }) => {
  if (!state.profile) {
    state.profile = {
      ...create,
      version: 1,
      createdAt: new Date("2026-12-11T00:00:00Z"),
      updatedAt: new Date("2026-12-11T00:00:00Z"),
    };
  }
  return state.profile;
});
const update = vi.fn(async ({ data }: { data: Row }) => {
  if (!state.profile) throw new Error("missing");
  const row = { ...state.profile };
  for (const [k, v] of Object.entries(data)) {
    if (k === "version" && v && typeof v === "object" && "increment" in (v as object)) {
      row.version = Number(row.version ?? 1) + Number((v as { increment: number }).increment);
    } else {
      row[k] = v;
    }
  }
  row.updatedAt = new Date();
  state.profile = row;
  return row;
});
const findMany = vi.fn(async () => state.changes);
const changeCreate = vi.fn(async ({ data }: { data: Row }) => {
  const row = { id: `c${state.changes.length + 1}`, createdAt: new Date(), ...data };
  state.changes.push(row);
  return row;
});
const changeFindUnique = vi.fn(async ({ where }: { where: { id: string } }) =>
  state.changes.find((c) => c.id === where.id) ?? null,
);
const changeUpdate = vi.fn(async ({ where, data }: { where: { id: string }; data: Row }) => {
  const row = state.changes.find((c) => c.id === where.id);
  if (!row) throw new Error("missing");
  Object.assign(row, data);
  return row;
});

vi.mock("@/lib/prisma", () => ({
  prisma: {
    userProfile: {
      upsert: (...a: unknown[]) => upsert(...(a as [{ create: Row }])),
      update: (...a: unknown[]) => update(...(a as [{ data: Row }])),
    },
    profileChange: {
      findMany: (...a: unknown[]) => findMany(...(a as [])),
      create: (...a: unknown[]) => changeCreate(...(a as [{ data: Row }])),
      findUnique: (...a: unknown[]) => changeFindUnique(...(a as [{ where: { id: string } }])),
      update: (...a: unknown[]) => changeUpdate(...(a as [{ where: { id: string }; data: Row }])),
    },
  },
}));

import { DELETE, GET, PUT } from "./route";

function req(body: unknown, headers: Record<string, string> = {}) {
  return {
    json: async () => body,
    headers: new Headers(headers),
    nextUrl: { origin: "http://localhost:3000", searchParams: new URLSearchParams() },
  } as unknown as Parameters<typeof PUT>[0];
}

beforeEach(() => {
  state.profile = null;
  state.changes = [];
  upsert.mockClear();
  update.mockClear();
  findMany.mockClear();
  changeCreate.mockClear();
  changeFindUnique.mockClear();
  changeUpdate.mockClear();
});

describe("GET", () => {
  it("空库返回新手默认值、空历史与空待确认", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      profile: { experienceLevel: string; riskTolerance: string | null };
      changes: unknown[];
      pending: unknown[];
    };
    expect(body.profile.experienceLevel).toBe("beginner");
    expect(body.profile.riskTolerance).toBeNull();
    expect(body.changes).toEqual([]);
    expect(body.pending).toEqual([]);
  });
});

describe("PUT", () => {
  it("白名单字段直接生效并写 applied 审计", async () => {
    const res = await PUT(req({ updates: [{ field: "explanationStyle", value: "professional" }] }));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { profile: { explanationStyle: string }; applied: string[] };
    expect(body.profile.explanationStyle).toBe("professional");
    expect(body.applied).toEqual(["explanationStyle"]);
    expect(state.changes.at(-1)?.status).toBe("applied");
    expect(state.changes.at(-1)?.source).toBe("web");
  });

  it("未知字段 400，档案不被修改", async () => {
    const res = await PUT(req({ updates: [{ field: "isAdmin", value: true }] }));
    expect(res.status).toBe(400);
    expect(state.changes).toHaveLength(0);
    expect(update).not.toHaveBeenCalled();
  });

  it("非法枚举 400，且不写审计", async () => {
    const res = await PUT(req({ updates: [{ field: "riskTolerance", value: "all-in" }] }));
    expect(res.status).toBe(400);
    expect(state.changes).toHaveLength(0);
  });

  it("跨站 Origin 403 且不解析 body", async () => {
    let parsed = 0;
    const cross = {
      json: async () => {
        parsed += 1;
        return { updates: [] };
      },
      headers: new Headers({ origin: "http://evil.example" }),
      nextUrl: { origin: "http://localhost:3000", searchParams: new URLSearchParams() },
    } as unknown as Parameters<typeof PUT>[0];
    const res = await PUT(cross);
    expect(res.status).toBe(403);
    expect(parsed).toBe(0);
  });

  it("确认模型建议 → 生效并把 pending 置为 applied", async () => {
    state.profile = {
      id: "default",
      experienceLevel: "beginner",
      explanationStyle: "plain_language",
      responseVerbosity: "balanced",
      preferredLanguage: "zh-CN",
      explainJargon: true,
      showEvidence: true,
      showCounterEvidence: true,
      investmentHorizon: null,
      riskTolerance: null,
      maxDrawdownPct: null,
      communicationPrefsJson: "{}",
      productRestrictionsJson: "[]",
      version: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    state.changes.push({
      id: "p1",
      profileId: "default",
      field: "investmentHorizon",
      oldValue: "null",
      newValue: '"long_term"',
      source: "model",
      status: "pending",
      createdAt: new Date(),
    });
    const res = await PUT(req({ applyPendingId: "p1" }));
    expect(res.status).toBe(200);
    expect((state.profile as { investmentHorizon: string }).investmentHorizon).toBe("long_term");
    expect(state.changes[0].status).toBe("applied");
  });

  it("拒绝模型建议 → 只置 rejected，不改档案", async () => {
    state.profile = {
      id: "default",
      experienceLevel: "beginner",
      explanationStyle: "plain_language",
      responseVerbosity: "balanced",
      preferredLanguage: "zh-CN",
      explainJargon: true,
      showEvidence: true,
      showCounterEvidence: true,
      investmentHorizon: null,
      riskTolerance: null,
      maxDrawdownPct: null,
      communicationPrefsJson: "{}",
      productRestrictionsJson: "[]",
      version: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    state.changes.push({
      id: "p2",
      profileId: "default",
      field: "riskTolerance",
      oldValue: "null",
      newValue: '"aggressive"',
      source: "model",
      status: "pending",
      createdAt: new Date(),
    });
    const res = await PUT(req({ rejectPendingId: "p2" }));
    expect(res.status).toBe(200);
    expect(state.changes[0].status).toBe("rejected");
    expect((state.profile as { riskTolerance: string | null }).riskTolerance).toBeNull();
    expect(update).not.toHaveBeenCalled();
  });

  it("非法 JSON 400", async () => {
    const bad = {
      json: async () => {
        throw new Error("bad");
      },
      headers: new Headers(),
      nextUrl: { origin: "http://localhost:3000", searchParams: new URLSearchParams() },
    } as unknown as Parameters<typeof PUT>[0];
    const res = await PUT(bad);
    expect(res.status).toBe(400);
  });
});

describe("DELETE", () => {
  it("恢复新手默认值并保留修改历史", async () => {
    await PUT(req({ updates: [{ field: "riskTolerance", value: "aggressive" }] }));
    const res = await DELETE(req({}));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { profile: { riskTolerance: string | null } };
    expect(body.profile.riskTolerance).toBeNull();
    expect(state.changes.some((c) => c.field === "riskTolerance" && c.status === "applied")).toBe(true);
  });

  it("跨站 Origin 403", async () => {
    const res = await DELETE(req({}, { origin: "http://evil.example" }));
    expect(res.status).toBe(403);
  });
});
