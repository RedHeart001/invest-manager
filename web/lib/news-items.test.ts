// R24 / 批1：共用视图映射——简报证据链与最新资讯流**必须同源**。
import { describe, expect, it } from "vitest";

import { eventView } from "./news-items";

const row = (over: Record<string, unknown> = {}) => ({
  id: "n1",
  title: "标题",
  summary: "摘录",
  source: "cls",
  canonicalUrl: "https://canonical.example/a",
  publishedAt: new Date("2026-12-11T08:30:00Z"),
  lastSeenAt: new Date("2026-12-11T09:00:00Z"),
  observations: [],
  tags: [],
  ...over,
});

describe("eventView：url 回退链 originalUrl → canonicalUrl → null", () => {
  it("有 originalUrl 时优先用它", () => {
    const v = eventView(
      row({ observations: [{ source: "cls", originalUrl: "https://original.example/x" }] }),
    );
    expect(v.sources).toEqual([{ source: "cls", url: "https://original.example/x" }]);
  });

  it("originalUrl 为空时退到 canonicalUrl", () => {
    const v = eventView(row({ observations: [{ source: "cls", originalUrl: null }] }));
    expect(v.sources[0].url).toBe("https://canonical.example/a");
  });

  it("两者都空时为 null（不编一个链接出来）", () => {
    const v = eventView(
      row({ canonicalUrl: null, observations: [{ source: "cls", originalUrl: null }] }),
    );
    expect(v.sources[0].url).toBeNull();
  });
});

describe("eventView：时间与空值", () => {
  it("publishedAt 为 null 时原样透出 null，不拿 fetchedAt 冒充", () => {
    const v = eventView(row({ publishedAt: null }));
    expect(v.publishedAt).toBeNull();
  });

  it("publishedAt 有值时转 ISO 字符串", () => {
    expect(eventView(row()).publishedAt).toBe("2026-12-11T08:30:00.000Z");
  });
});

describe("eventView：tags 与多来源", () => {
  it("tags 映射成 {slug,name,category}", () => {
    const v = eventView(
      row({
        tags: [
          { tag: { slug: "semiconductor", name: "半导体", category: "domain" } },
          { tag: { slug: "etf", name: "场内ETF", category: "product_type" } },
        ],
      }),
    );
    expect(v.tags).toEqual([
      { slug: "semiconductor", name: "半导体", category: "domain" },
      { slug: "etf", name: "场内ETF", category: "product_type" },
    ]);
  });

  it("多来源全部保留，不隐藏", () => {
    const v = eventView(
      row({
        observations: [
          { source: "cls", originalUrl: "https://a" },
          { source: "tavily", originalUrl: "https://b" },
        ],
      }),
    );
    expect(v.sources.map((s) => s.source)).toEqual(["cls", "tavily"]);
  });

  it("observations／tags 缺失时退化为空数组，不炸", () => {
    const v = eventView({
      id: "n2",
      title: "t",
      summary: "s",
      source: "cls",
      lastSeenAt: new Date("2026-12-11T09:00:00Z"),
    });
    expect(v.sources).toEqual([]);
    expect(v.tags).toEqual([]);
    expect(v.publishedAt).toBeNull();
  });
});
