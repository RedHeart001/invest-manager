// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const navState = vi.hoisted(() => ({ pathname: "/", search: null as URLSearchParams | null }));

vi.mock("next/navigation", () => ({
  usePathname: () => navState.pathname,
  useSearchParams: () => navState.search ?? new URLSearchParams(),
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children?: React.ReactNode }) => (
    <a href={href} {...rest}>{children}</a>
  ),
}));

import Nav from "./Nav";
import { resetPathTrace } from "@/lib/provenance";

function at(pathname: string, search = ""): string[] {
  navState.pathname = pathname;
  navState.search = new URLSearchParams(search);
  render(<Nav />);
  return screen
    .getAllByRole("link")
    .filter((a) => a.getAttribute("aria-current") === "page")
    .map((a) => (a.textContent ?? "").trim());
}

beforeEach(() => {
  sessionStorage.clear();
  resetPathTrace();
  navState.pathname = "/";
  navState.search = null;
});

afterEach(() => {
  cleanup();
});

describe("Nav 一级导航高亮", () => {
  it("首页只点亮基金工作台", () => {
    expect(at("/")).toEqual(["基金工作台"]);
  });

  it("/hotspots 只点亮近期热点，不误亮基金工作台，且链接指向 /hotspots", () => {
    expect(at("/hotspots")).toEqual(["近期热点"]);
    expect(screen.getByRole("link", { name: "近期热点" }).getAttribute("href")).toBe("/hotspots");
    expect(screen.getByRole("link", { name: "基金工作台" }).getAttribute("aria-current")).toBeNull();
    expect(screen.getByRole("link", { name: "个人档案" }).getAttribute("aria-current")).toBeNull();
  });

  it("/hotspots 子路径仍点亮近期热点", () => {
    expect(at("/hotspots/2026-11-13")).toEqual(["近期热点"]);
  });

  it("相似前缀 /hotspots-demo 不会误亮任何一级", () => {
    expect(at("/hotspots-demo")).toEqual([]);
  });

  it("基金详情 /funds/<code> 仍点亮基金工作台，不误亮近期热点", () => {
    expect(at("/funds/012737")).toEqual(["基金工作台"]);
  });

  it("其它一级页保持原有高亮", () => {
    expect(at("/search")).toEqual(["基金库"]);
    cleanup();
    resetPathTrace();
    expect(at("/chat")).toEqual(["智能助手"]);
    cleanup();
    resetPathTrace();
    expect(at("/settings/profile")).toEqual(["个人档案"]);
  });

  it("产品页仍按来路 ?from= 点亮，不被近期热点路由规则误亮", () => {
    expect(at("/product/fund/012737", "from=search")).toEqual(["基金库"]);
    cleanup();
    resetPathTrace();
    expect(at("/product/fund/012737", "from=news")).toEqual([]);
  });
});
