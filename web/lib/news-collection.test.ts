import { describe, expect, it } from "vitest";

import {
  COLLECTION_TASK_PREFIX,
  collectionTaskKey,
  floorHalfHour,
  normalizeSourceFailures,
  parseCollection,
} from "./news-collection";

describe("R23 批2：采集账形状工具", () => {
  it("taskKey 由 windowEnd 派生，前缀固定", () => {
    expect(COLLECTION_TASK_PREFIX).toBe("news-collect:");
    expect(collectionTaskKey(new Date("2026-12-11T08:30:00.000Z"))).toBe(
      "news-collect:2026-12-11T08:30:00.000Z",
    );
  });

  it("floorHalfHour 向下取整到 30 分钟且归零秒／毫秒", () => {
    expect(floorHalfHour(new Date("2026-12-11T08:47:33.421Z")).toISOString()).toBe(
      "2026-12-11T08:30:00.000Z",
    );
    expect(floorHalfHour(new Date("2026-12-11T08:29:59.999Z")).toISOString()).toBe(
      "2026-12-11T08:00:00.000Z",
    );
    // 已经在边界上不动（幂等）
    expect(floorHalfHour(new Date("2026-12-11T08:30:00.000Z")).toISOString()).toBe(
      "2026-12-11T08:30:00.000Z",
    );
  });

  it("normalizeSourceFailures：丢空 source、非对象、封顶条数", () => {
    expect(normalizeSourceFailures(undefined)).toEqual([]);
    expect(normalizeSourceFailures("not-array")).toEqual([]);
    expect(normalizeSourceFailures([null, 1, "x", { reason: "没有源" }])).toEqual([]);
    expect(
      normalizeSourceFailures([{ source: "cls", reason: "timeout" }], 1),
    ).toEqual([{ source: "cls", reason: "timeout" }]);
    expect(
      normalizeSourceFailures(Array.from({ length: 5 }, (_, i) => ({ source: `s${i}`, reason: "x" })), 2),
    ).toHaveLength(2);
  });

  it("parseCollection：计数取整、缺字段按 0 补、非对象 JSON 退化为 null", () => {
    const base = {
      taskKey: "news-collect:2026-12-11T08:30:00.000Z",
      startedAt: new Date("2026-12-11T08:30:02.000Z"),
      finishedAt: null,
      countsJson: JSON.stringify({ rounds: 2.7, totalInserted: -3, byDomain: { gold: "2" } }),
    };
    const c = parseCollection(base)!;
    expect(c.rounds).toBe(2);
    // 负数不是合理的计数：按 0 处理，不把 -3 传到屏上。
    expect(c.totalInserted).toBe(0);
    expect(c.byDomain).toEqual({ gold: 2 });
    expect(c.sourceFailures).toEqual([]);
    // 缺 startedAtSource ⇒ 按最保守的「不知道」处理。
    expect(c.startedAtUnknown).toBe(true);
    expect(c.finishedAt).toBeNull();

    expect(parseCollection({ ...base, countsJson: "[1,2]" })).toBeNull();
    expect(parseCollection({ ...base, countsJson: "null" })).toBeNull();
    expect(parseCollection(null)).toBeNull();
  });

  it("parseCollection：countsJson 为空串时按空白账处理（不返回 null）", () => {
    const c = parseCollection({
      taskKey: "k",
      startedAt: new Date("2026-12-11T08:30:02.000Z"),
      finishedAt: new Date("2026-12-11T08:33:10.000Z"),
      countsJson: null,
    })!;
    expect(c.rounds).toBe(0);
    expect(c.totalInserted).toBe(0);
    expect(c.startedAtUnknown).toBe(true);
  });
});
