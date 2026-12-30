import { describe, expect, it } from "vitest";
import type { FundEvaluationSummary } from "./fund-evaluation";
import { groupEvaluations } from "./fund-evaluation-groups";

const row = (id: string, code: string, verifiedAt: string, createdAt = verifiedAt): FundEvaluationSummary => ({
  id, code, methodologyVersion: "fund-facts-v1", inputHash: "h", status: "ok", asOf: "2026-12-28", createdAt, verifiedAt,
});

describe("groupEvaluations", () => {
  it("按基金归并，最新核验在前，其余按核验时间倒序进历史", () => {
    const groups = groupEvaluations([
      row("a2", "110022", "2026-12-29T10:00:00Z"),
      row("b1", "000001", "2026-12-29T12:00:00Z"),
      row("a1", "110022", "2026-12-28T10:00:00Z"),
      row("a0", "110022", "2026-12-27T10:00:00Z"),
    ]);
    expect(groups.map((g) => g.code)).toEqual(["000001", "110022"]);
    expect(groups[1].latest.id).toBe("a2");
    expect(groups[1].history.map((h) => h.id)).toEqual(["a1", "a0"]);
    expect(groups[0].history).toEqual([]);
  });

  it("核验时间相同时用生成时间倒序，空值按最旧处理，同时间按代码稳定排序", () => {
    const groups = groupEvaluations([
      row("old", "110022", "2026-12-29T10:00:00Z", "2026-12-20T00:00:00Z"),
      row("new", "110022", "2026-12-29T10:00:00Z", "2026-12-21T00:00:00Z"),
      row("bad", "000002", ""),
      row("none", "000001", ""),
    ]);
    expect(groups[0].latest.id).toBe("new");
    expect(groups[0].history.map((h) => h.id)).toEqual(["old"]);
    expect(groups.slice(1).map((g) => g.code)).toEqual(["000001", "000002"]);
  });
});
