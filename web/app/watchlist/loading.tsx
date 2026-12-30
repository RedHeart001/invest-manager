import { Skeleton } from "@/app/components/Skeleton";

// 自选基金路由级骨架屏：标题先说清楚在看什么，条目用骨架占位。
export default function Loading() {
  return (
    <main className="ui-page py-6 sm:py-8">
      <div className="mb-5">
        <p className="text-xs font-semibold tracking-[0.16em] text-brand">我的基金</p>
        <h1 className="ui-title mt-1">自选基金</h1>
        <p className="ui-subtitle">正在读取关注和手动持仓，合并后会按基金逐只展示。</p>
      </div>
      <div className="space-y-3">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="ui-card flex items-center justify-between gap-4 p-4 sm:p-5">
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-3 w-28" />
            </div>
            <div className="space-y-2 text-right">
              <Skeleton className="ml-auto h-4 w-20" />
              <Skeleton className="ml-auto h-3 w-14" />
            </div>
          </div>
        ))}
      </div>
    </main>
  );
}
