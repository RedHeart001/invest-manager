import { describe, expect, it } from "vitest";

import {
  DOMAIN_SLUGS,
  childrenOf,
  classifyNews,
  descendantSlugs,
  domainTagTree,
  matchesSubscription,
  seedIntegrity,
  tagMatches,
  validateSubscriptionTags,
} from "./news-tags";

describe("R23 / B2 受控标签字典", () => {
  it("五个领域一次性接入，父子关系与别名完整", () => {
    expect(seedIntegrity()).toEqual({ ok: true });
    expect(DOMAIN_SLUGS).toEqual(["semiconductor", "gold", "ai", "rare_metals", "dividend"]);
    const tree = domainTagTree();
    expect(tree.map((t) => t.slug)).toEqual([...DOMAIN_SLUGS]);
    for (const d of tree) expect(d.children.length).toBeGreaterThan(0);
    expect(descendantSlugs("rare_metals")).toContain("rare_earth");
  });

  it("五个领域都能被明确规则稳定命中", () => {
    const cases: [string, string][] = [
      ["晶圆代工涨价，半导体设备订单回暖", "semiconductor"],
      ["现货黄金价格创新高，央行购金持续", "gold"],
      ["大模型与算力资本开支超预期", "ai"],
      ["稀土出口管制升级，氧化镨钕涨价", "rare_earth"],
      ["红利低波基金再获资金净流入", "dividend"],
    ];
    for (const [title, slug] of cases) {
      const r = classifyNews({ title, summary: "" });
      expect(r.tags.map((t) => t.slug)).toContain(slug);
    }
  });

  it("「算力」只归 AI，不因提到芯片就自动归半导体", () => {
    const r = classifyNews({ title: "算力需求爆发，GPU 采购增加", summary: "" });
    const slugs = r.tags.map((t) => t.slug);
    expect(slugs).toContain("compute");
    expect(slugs).not.toContain("semiconductor");
  });

  it("模糊语义只产生候选，不直接落标签", () => {
    const r = classifyNews({ title: "贵金属价格普涨，公司公告分红", summary: "" });
    expect(r.tags.map((t) => t.slug)).not.toContain("gold");
    expect(r.candidates.map((c) => c.slug)).toContain("gold");
    expect(r.candidates.map((c) => c.slug)).toContain("dividend");
    expect(new Set(r.candidates.map((c) => c.method))).toEqual(new Set(["rule-candidate"]));
  });

  it("父级可汇总子级，但子级不得反向冒充父级", () => {
    expect(tagMatches("rare_metals", "rare_earth")).toBe(true);
    expect(tagMatches("rare_earth", "rare_metals")).toBe(false);
    expect(matchesSubscription(["semiconductor"], ["foundry"])).toBe(true);
    expect(matchesSubscription(["foundry"], ["semiconductor"])).toBe(false);
  });

  it("同类别 OR、跨类别 AND；产品类型不参与标题匹配", () => {
    expect(matchesSubscription(["gold", "ai"], ["ai"])).toBe(true);
    expect(matchesSubscription(["ai", "supply_demand"], ["ai"])).toBe(false);
    expect(matchesSubscription(["ai", "supply_demand"], ["ai", "supply_demand"])).toBe(true);
    expect(matchesSubscription(["etf"], ["ai"])).toBe(false);
  });

  it("订阅标签白名单拒绝自由创建与首期不承诺的资产", () => {
    expect(validateSubscriptionTags(["semiconductor", "etf"]).ok).toBe(true);
    expect(validateSubscriptionTags(["my-own-tag"]).ok).toBe(false);
    expect(validateSubscriptionTags(["bond_fund"]).ok).toBe(false);
    expect(validateSubscriptionTags(["crypto"]).ok).toBe(false);
    expect(validateSubscriptionTags([]).ok).toBe(false);
    expect(validateSubscriptionTags("semiconductor").ok).toBe(false);
  });

  it("只选产品类型的组合在校验层被拒绝，加一个领域即通过", () => {
    const only = validateSubscriptionTags(["etf", "a_stock"]);
    expect(only.ok).toBe(false);
    expect(only.error).toContain("覆盖声明");
    expect(validateSubscriptionTags(["etf"]).ok).toBe(false);
    expect(validateSubscriptionTags(["etf", "supply_demand"]).ok).toBe(true);
    expect(validateSubscriptionTags(["etf", "gold"]).ok).toBe(true);
  });

  it("子标签列表不重复，且都指向已登记的父级", () => {
    for (const parent of DOMAIN_SLUGS) {
      const children = childrenOf(parent);
      expect(new Set(children).size).toBe(children.length);
      expect(children.length).toBeGreaterThan(0);
    }
  });
});
