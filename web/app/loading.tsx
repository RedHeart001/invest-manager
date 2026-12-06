import { Skeleton } from "./components/Skeleton";

// 根路由加载骨架（R5）：首页强制动态、首屏等数据库，不能空白等待。
// 下级 search / product / watchlist 的 loading.tsx 仍按各自路由优先生效。
export default function Loading() {
  return (
    <main className="mx-auto max-w-3xl px-6 py-8" aria-busy="true" aria-label="页面加载中">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <Skeleton className="h-8 w-32" />
        <Skeleton className="h-4 w-24" />
      </div>
      <Skeleton className="mt-3 h-4 w-2/3" />

      <div className="mt-6 space-y-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="rounded-xl border border-zinc-200 bg-white p-5">
            <Skeleton className="h-5 w-3/4" />
            <Skeleton className="mt-3 h-3 w-full" />
            <Skeleton className="mt-2 h-3 w-5/6" />
            <div className="mt-4 flex flex-wrap gap-2">
              <Skeleton className="h-5 w-16 rounded-full" />
              <Skeleton className="h-5 w-16 rounded-full" />
              <Skeleton className="h-5 w-20 rounded-full" />
            </div>
          </div>
        ))}
      </div>
    </main>
  );
}
