import { NextResponse } from "next/server";

import { prisma } from "@/lib/prisma";
import {
  DOMAIN_SLUGS,
  EVENT_SLUGS,
  NEWS_BUDGET,
  PRODUCT_TYPE_SLUGS,
  domainTagTree,
  seedNewsTags,
  tagsOfCategory,
} from "@/lib/news-tags";
import { logApiError } from "@/app/api/_lib/safe-error";

// R23 / B2：受控标签字典。首版不开放自由创建，前端只能从这里返回的 slug 里选。
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const count = await prisma.tag.count();
    if (count === 0) await seedNewsTags().catch(() => undefined);
    return NextResponse.json({
      domains: domainTagTree(),
      domainSlugs: DOMAIN_SLUGS,
      productTypes: tagsOfCategory("product_type").map((t) => ({
        slug: t.slug,
        name: t.name,
        supported: PRODUCT_TYPE_SLUGS.includes(t.slug as (typeof PRODUCT_TYPE_SLUGS)[number]),
      })),
      events: EVENT_SLUGS.map((slug) => {
        const t = tagsOfCategory("event").find((x) => x.slug === slug)!;
        return { slug: t.slug, name: t.name, aliases: t.aliases };
      }),
      budget: NEWS_BUDGET,
      coverage: {
        supported: ["A股股票", "场内ETF", "股票型基金", "混合型基金"],
        notSupported: ["债券基金", "加密资产", "港股", "美股"],
        note: "五个领域资讯共用一次采集；债券、加密、港股、美股首期不承诺完整覆盖。",
      },
      controlled: true,
    });
  } catch (e) {
    logApiError("news-tags", e);
    return NextResponse.json(
      { error: "标签字典不可用" },
      { status: 500 },
    );
  }
}
