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
    <main className="ui-page">
      <p className="text-xs font-semibold tracking-[0.16em] text-brand">我的基金</p>
      <h1 className="ui-title mt-1">智能助手</h1>
      <p className="ui-subtitle">
        查基金数据、重仓与热点线索（L1 工具）；回答基于真实数据，不构成投资建议
      </p>

      <div className="mt-5 sm:mt-6">
        <ChatUI initialInput={prompt || undefined} />
      </div>

      <p className="mt-6 text-xs text-muted/80">
        助手回复由 AI 生成，行情数据来自外部数据源（可能延迟）；内容仅供参考，不构成投资建议。
      </p>
    </main>
  );
}
