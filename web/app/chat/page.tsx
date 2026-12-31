import ChatUI from "./ChatUI";

// 智能助手（PLAN M4：统一会话入口 /chat，流式输出 + function calling）
export const dynamic = "force-dynamic";

export default async function ChatPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // R19（2026-11-02）：热点「去分析」入口带 ?prompt= 进来时只预填输入框、不自动发送
  const params = await searchParams;
  const raw = params.prompt;
  const prompt = typeof raw === "string" ? raw : (raw?.[0] ?? "");
  return (
    <main className="mx-auto flex min-h-0 w-full max-w-[1680px] flex-1 flex-col px-3 py-3 sm:px-5 sm:py-4">
      <div className="shrink-0">
        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
          <p className="text-[11px] font-semibold tracking-[0.16em] text-brand">我的基金</p>
          <h1 className="text-lg font-bold tracking-tight text-ink sm:text-xl">智能助手</h1>
        </div>
        <p className="mt-0.5 text-xs leading-5 text-muted">
          查基金数据、重仓与热点线索（L1 工具）；回答基于真实数据，不构成投资建议
        </p>
      </div>

      <div className="mt-3 flex min-h-0 flex-1 flex-col">
        <ChatUI initialInput={prompt || undefined} />
      </div>

      <p className="mt-2 shrink-0 text-[11px] leading-5 text-muted/80">
        助手回复由 AI 生成，行情数据来自外部数据源（可能延迟）；内容仅供参考，不构成投资建议。
      </p>
    </main>
  );
}
