// 写接口 CSRF 防护：Origin/Referer 校验（CR-08，本轮 code review）
//
// 背景：/api/sync、/api/market/refresh、/api/hotspots/run 均为无请求体的 POST，
// 可被第三方页面的**简单表单**（`<form action="http://localhost:3000/api/sync"
// method="post" enctype="text/plain">`）跨站触发——浏览器对简单请求不发预检，
// 服务端此前也不校验来源 → 全量同步 / 热点 pipeline 被任意网站或爬虫触发。
//
// 对策（轻量，不改前端调用点）：校验 Origin（缺失时回退 Referer）的 host
// 是否属于"本站"。规则：
//   - 无 Origin 且无 Referer：放行（同源 fetch 可能不带 Origin；非浏览器客户端
//     如 curl/测试脚本也属此类——它们已是可信的本地操作方，本防护只针对**浏览器跨站**）
//   - 有来源：其 host 必须等于请求 Host（同站）或 env `ALLOWED_ORIGINS` 白名单
//
// 说明：这是 CSRF 层面的纵深防御，不等同于身份鉴权（G7 的完整方案另议）。

import type { NextRequest } from "next/server";

function hostOf(value: string | null): string | null {
  if (!value) return null;
  try {
    return new URL(value).host.toLowerCase() || null;
  } catch {
    return null;
  }
}

/**
 * 严格解析来源头的 host。存在但非法时返回 null（调用方必须拒绝，不得当作“无来源”放行）。
 * originOnly=true 时要求是序列化后的纯粹 Origin（无路径/查询/片段/凭据）。
 */
function parseSourceHost(value: string, originOnly: boolean): string | null {
  if (!value || value !== value.trim()) return null;
  // 多值头（逗号）或空白字符不是合法的单一来源，避免被 URL 解析器截断或归一化后误放行
  if (/[\s,]/.test(value)) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  if (originOnly && (url.pathname !== "/" || url.search || url.hash)) return null;
  return url.host.toLowerCase() || null;
}

/** 解析允许的额外来源 host（逗号分隔），如 "192.168.1.10:3000,example.com" */
function allowedHosts(): Set<string> {
  const raw = process.env.ALLOWED_ORIGINS ?? "";
  return new Set(
    raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => (hostOf(s.includes("://") ? s : `http://${s}`) ?? s).toLowerCase()),
  );
}

/**
 * 校验请求来源是否可信（防浏览器跨站简单请求）。
 * 返回 null = 放行；返回字符串 = 拒绝原因。
 */
export function checkRequestOrigin(req: NextRequest): string | null {
  // Next standalone 在容器内可能把 nextUrl.origin 固定为 localhost:3000，
  // 而浏览器实际经回环映射端口访问。以请求 Host 为同源基准；不得改信可伪造的 X-Forwarded-Host。
  const selfHost = (req.headers.get("host") ?? hostOf(req.nextUrl.origin))?.toLowerCase() ?? null;
  const isTrusted = (host: string) => (!!selfHost && host === selfHost) || allowedHosts().has(host);

  // Origin 存在时以它为准；存在但非法同样拒绝，且不回退到 Referer。
  const rawOrigin = req.headers.get("origin");
  if (rawOrigin !== null) {
    const sourceHost = parseSourceHost(rawOrigin, true);
    if (!sourceHost) return "cross-site request blocked (invalid origin)";
    if (isTrusted(sourceHost)) return null;
    return `cross-site request blocked (origin=${sourceHost})`;
  }

  // Origin 缺失时回退到 Referer；存在但非法同样拒绝。
  const rawReferer = req.headers.get("referer");
  if (rawReferer !== null) {
    const sourceHost = parseSourceHost(rawReferer, false);
    if (!sourceHost) return "cross-site request blocked (invalid referer)";
    if (isTrusted(sourceHost)) return null;
    return `cross-site request blocked (origin=${sourceHost})`;
  }

  // 无来源（curl/测试/部分同源请求）：放行
  return null;
}
