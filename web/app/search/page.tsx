import { Suspense } from "react";

import SearchClient from "./search-client";

// 根布局 Nav 依赖 useSearchParams；静态预渲染会在 Suspense 边界触发 CSR bailout，
// 使 /search 的 SSR HTML 整段丢失导航。与其他一级页一致，请求时渲染。
export const dynamic = "force-dynamic";

export default function SearchPage() {
  return (
    <main className="ui-page">
      {/* CR8-5：删面包屑——中间那级「搜索」是硬编码的谎报，一级入口本就由顶部导航承担。
          与 search/loading.tsx 成对改，否则导航期间面包屑会闪一下。 */}
      <p className="text-xs font-semibold tracking-[0.16em] text-brand">基金库</p>
      <h1 className="ui-title mt-1">搜索基金</h1>
      <p className="ui-subtitle">
        搜索基金名称、代码、拼音、首字母或标签；留空浏览全部基金，支持按涨幅 / 名称 / 代码排序
      </p>
      <div className="mt-6">
        <Suspense fallback={<p className="text-sm text-muted/80">加载中…</p>}>
          <SearchClient />
        </Suspense>
      </div>
      <p className="mt-10 text-xs text-muted/80">
        行情数据来自免费源，可能有延迟，仅供参考，不构成投资建议。
      </p>
    </main>
  );
}
