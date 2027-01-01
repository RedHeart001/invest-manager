import { describe, expect, it } from "vitest";

// CR-08：写接口 Origin/Referer 校验（防浏览器跨站简单表单触发）
import { checkRequestOrigin } from "./request-origin";

/** 构造最小可用的 NextRequest 替身（只需 headers 与 nextUrl.origin） */
function req(opts: { origin?: string; referer?: string; self?: string; host?: string }) {
  const headers = new Headers();
  if (opts.origin !== undefined) headers.set("origin", opts.origin);
  if (opts.referer !== undefined) headers.set("referer", opts.referer);
  if (opts.host) headers.set("host", opts.host);
  return {
    headers,
    nextUrl: { origin: opts.self ?? "http://localhost:3000" },
  } as unknown as Parameters<typeof checkRequestOrigin>[0];
}

describe("checkRequestOrigin（CR-08）", () => {
  it("同源 Origin → 放行", () => {
    expect(checkRequestOrigin(req({ origin: "http://localhost:3000" }))).toBeNull();
  });

  it("跨站 Origin → 拒绝", () => {
    const r = checkRequestOrigin(req({ origin: "http://evil.example.com" }));
    expect(r).toMatch(/cross-site/);
  });

  it("无 Origin/Referer（curl/测试/同源 fetch）→ 放行", () => {
    expect(checkRequestOrigin(req({}))).toBeNull();
  });

  it("Origin 缺失但有同源 Referer → 放行", () => {
    expect(
      checkRequestOrigin(req({ referer: "http://localhost:3000/search" })),
    ).toBeNull();
  });

  it("Origin 缺失但跨站 Referer → 拒绝", () => {
    const r = checkRequestOrigin(req({ referer: "http://evil.example.com/page" }));
    expect(r).toMatch(/cross-site/);
  });

  it("Origin 优先于 Referer（Origin 跨站即拒，即使 Referer 同源）", () => {
    const r = checkRequestOrigin(
      req({ origin: "http://evil.example.com", referer: "http://localhost:3000/x" }),
    );
    expect(r).toMatch(/cross-site/);
  });

  it("端口不同视为不同站 → 拒绝", () => {
    const r = checkRequestOrigin(req({ origin: "http://localhost:4000" }));
    expect(r).toMatch(/cross-site/);
  });

  it("Docker 回环非默认端口：Origin 等于实际 Host 即放行，即使 nextUrl 是容器内地址", () => {
    expect(checkRequestOrigin(req({
      origin: "http://127.0.0.1:33024",
      host: "127.0.0.1:33024",
      self: "http://localhost:3000",
    }))).toBeNull();
  });

  it("实际 Host 不同仍拒绝跨站，不用 nextUrl 的容器内地址误放行", () => {
    expect(checkRequestOrigin(req({
      origin: "http://localhost:3000",
      host: "127.0.0.1:33024",
      self: "http://localhost:3000",
    }))).toMatch(/cross-site/);
  });

  it("存在但非法的 Origin（不可解析）→ 拒绝，不回退到 Referer", () => {
    expect(checkRequestOrigin(req({ origin: "not-a-url" }))).toMatch(/cross-site/);
    expect(
      checkRequestOrigin(req({ origin: "not-a-url", referer: "http://localhost:3000/x" })),
    ).toMatch(/cross-site/);
  });

  it("Origin: null（沙箱/隐私上下文）→ 拒绝", () => {
    expect(checkRequestOrigin(req({ origin: "null" }))).toMatch(/cross-site/);
    expect(checkRequestOrigin(req({ origin: "NULL" }))).toMatch(/cross-site/);
  });

  it("空 Origin、带空白/逗号的多值 Origin → 拒绝", () => {
    expect(checkRequestOrigin(req({ origin: "" }))).toMatch(/cross-site/);
    expect(
      checkRequestOrigin(req({ origin: "http://localhost:3000 http://evil.example" })),
    ).toMatch(/cross-site/);
    expect(
      checkRequestOrigin(req({ origin: "http://localhost:3000,http://evil.example" })),
    ).toMatch(/cross-site/);
    expect(checkRequestOrigin(req({ origin: "http://localhost:3000 /evil" }))).toMatch(/cross-site/);
  });

  it("非 http(s)、带凭据或带路径/查询/片段的 Origin → 拒绝", () => {
    expect(checkRequestOrigin(req({ origin: "ftp://localhost:3000" }))).toMatch(/cross-site/);
    expect(checkRequestOrigin(req({ origin: "http://user@localhost:3000" }))).toMatch(/cross-site/);
    expect(checkRequestOrigin(req({ origin: "http://localhost:3000/path" }))).toMatch(/cross-site/);
    expect(checkRequestOrigin(req({ origin: "http://localhost:3000/?x=1" }))).toMatch(/cross-site/);
    expect(checkRequestOrigin(req({ origin: "http://localhost:3000/#x" }))).toMatch(/cross-site/);
  });

  it("Referer 存在但非法（不可解析/非 http(s)/带凭据/多值）→ 拒绝", () => {
    expect(checkRequestOrigin(req({ referer: "not-a-url" }))).toMatch(/cross-site/);
    expect(checkRequestOrigin(req({ referer: "ftp://localhost:3000/x" }))).toMatch(/cross-site/);
    expect(checkRequestOrigin(req({ referer: "http://user@localhost:3000/x" }))).toMatch(/cross-site/);
    expect(
      checkRequestOrigin(req({ referer: "http://localhost:3000/x http://evil.example" })),
    ).toMatch(/cross-site/);
    expect(checkRequestOrigin(req({ referer: "" }))).toMatch(/cross-site/);
  });

});
