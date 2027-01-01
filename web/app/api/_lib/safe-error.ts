/**
 * API 路由的统一错误日志：只写入服务端日志，且先清洗凭据/URL 用户信息等敏感片段。
 * 对外响应一律使用固定文案（在各 route 中显式给出），不得回显 Error.message。
 */
export function redactForLog(input: string): string {
  let out = input;
  const llmKey = process.env.LLM_API_KEY;
  if (llmKey) out = out.split(llmKey).join("[REDACTED]");
  out = out
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [REDACTED]")
    .replace(/sk-[A-Za-z0-9_-]{4,}/g, "sk-[REDACTED]")
    .replace(/\b(https?:\/\/)[^/\s:@]+:[^/\s@]+@/gi, "$1[REDACTED]@")
    .replace(/\b(api[_-]?key|apikey|access[_-]?token|token|authorization)\s*[:=]\s*["']?[^\s"'&,}]+/gi, "$1=[REDACTED]");
  return out.length > 500 ? `${out.slice(0, 500)}…` : out;
}

export function logApiError(tag: string, e: unknown): void {
  const detail = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
  console.error(`[${tag}] ${redactForLog(detail)}`);
}
