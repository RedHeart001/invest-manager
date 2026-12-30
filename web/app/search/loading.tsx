import { ResultListSkeleton, Skeleton } from "@/app/components/Skeleton";

export default function Loading() {
  // CR8-5：与 search/page.tsx 成对删面包屑（只改 page 不改 loading，导航期间会闪一下）
  return (
    <main className="ui-page">
      <p className="text-xs font-semibold tracking-[0.16em] text-brand">基金库</p>
      <h1 className="ui-title mt-1">搜索基金</h1>
      <p className="ui-subtitle">
        搜索基金名称、代码、拼音、首字母或标签；留空浏览全部基金，支持按涨幅 / 名称 / 代码排序
      </p>

      <div className="mt-6 space-y-3">
        <Skeleton className="h-11 w-full rounded-lg" />
        <div className="pt-2">
          <ResultListSkeleton rows={5} />
        </div>
      </div>
    </main>
  );
}
