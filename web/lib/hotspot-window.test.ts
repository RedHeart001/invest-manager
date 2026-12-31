import { describe, expect, it } from "vitest";

import type { DigestRow } from "./hotspots";
import {
  HOTSPOT_WINDOW_DAYS,
  compareHotspotMessageTime,
  groupHotspotRows,
  isHotspotInWindow,
  mergeHotspotRows,
  shiftIsoDate,
} from "./hotspot-window";

function row(id: string, date: string, over: Partial<DigestRow> = {}): DigestRow {
  return {
    id,
    date,
    title: `标题 ${id}`,
    summary: "",
    boardTags: [],
    sourceUrls: [],
    related: [],
    newsSources: [],
    engine: null,
    degraded: false,
    note: null,
    publishedAt: null,
    createdAt: `${date}T01:00:00.000Z`,
    ...over,
  };
}

describe("热点 7 天滚动窗口", () => {
  it("HOTSPOT_WINDOW_DAYS 为 7，自然日加减跨月/跨年正确，非法日期原样返回", () => {
    expect(HOTSPOT_WINDOW_DAYS).toBe(7);
    expect(shiftIsoDate("2026-03-01", -1)).toBe("2026-02-28");
    expect(shiftIsoDate("2027-01-01", -1)).toBe("2026-12-31");
    expect(shiftIsoDate("2026-12-31", 1)).toBe("2027-01-01");
    expect(shiftIsoDate("bad", -1)).toBe("bad");
  });

  it("窗口含首尾：今天与前 6 天在内，第 7 天前与未来排除", () => {
    const today = "2026-12-31";
    expect(isHotspotInWindow(today, today)).toBe(true);
    expect(isHotspotInWindow("2026-12-25", today)).toBe(true);
    expect(isHotspotInWindow("2026-12-24", today)).toBe(false);
    expect(isHotspotInWindow("2027-01-01", today)).toBe(false);
    expect(isHotspotInWindow("not-a-date", today)).toBe(false);
    expect(isHotspotInWindow(today, "bad")).toBe(false);
    expect(isHotspotInWindow(today, today, 1)).toBe(true);
    expect(isHotspotInWindow("2026-12-25", today, 1)).toBe(false);
  });

  it("消息时间倒序：缺失/无效排后，同消息时间再按汇总时间与 id 倒序", () => {
    const rows = [
      row("missing-b", "2026-12-31"),
      row("invalid", "2026-12-31", { publishedAt: "bad-time" }),
      row("old", "2026-12-31", { publishedAt: "2026-12-31T01:00:00.000Z" }),
      row("new", "2026-12-31", { publishedAt: "2026-12-31T03:00:00.000Z" }),
      row("missing-a", "2026-12-31", { createdAt: "2026-12-31T05:00:00.000Z" }),
    ];
    expect([...rows].sort(compareHotspotMessageTime).map((r) => r.id)).toEqual([
      "new",
      "old",
      "missing-a",
      "missing-b",
      "invalid",
    ]);
  });

  it("merge 按 id 覆盖合并、只保留窗口内日期、按日期倒序并在组内按消息时间倒序", () => {
    const today = "2026-12-31";
    const prev = [
      row("id1", "2026-12-25", { title: "旧标题", publishedAt: "2026-12-25T01:00:00.000Z" }),
      row("expired", "2026-12-24"),
      row("future", "2027-01-01"),
    ];
    const incoming = [
      row("id1", "2026-12-25", { title: "新标题", publishedAt: "2026-12-25T02:00:00.000Z" }),
      row("id4", today, { publishedAt: "2026-12-31T03:00:00.000Z" }),
      row("id5", today, { createdAt: "2026-12-31T05:00:00.000Z" }),
      row("expired2", "2026-12-24"),
      row("future2", "2027-01-02"),
    ];
    const merged = mergeHotspotRows(prev, incoming, { today });
    expect(merged.map((r) => r.id)).toEqual(["id4", "id5", "id1"]);
    expect(merged.find((r) => r.id === "id1")?.title).toBe("新标题");
    expect(mergeHotspotRows(prev, incoming, { today, days: 1 }).map((r) => r.id)).toEqual([
      "id4",
      "id5",
    ]);
  });

  it("group 按日期倒序分组，组内按消息时间倒序", () => {
    const rows = [
      row("y-old", "2026-12-30", { publishedAt: "2026-12-30T01:00:00.000Z" }),
      row("t-missing", "2026-12-31"),
      row("t-new", "2026-12-31", { publishedAt: "2026-12-31T04:00:00.000Z" }),
      row("t-old", "2026-12-31", { publishedAt: "2026-12-31T02:00:00.000Z" }),
    ];
    const groups = groupHotspotRows(rows);
    expect(groups.map((g) => g.date)).toEqual(["2026-12-31", "2026-12-30"]);
    expect(groups[0].rows.map((r) => r.id)).toEqual(["t-new", "t-old", "t-missing"]);
    expect(groups[1].rows.map((r) => r.id)).toEqual(["y-old"]);
  });
});
