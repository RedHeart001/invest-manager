// @vitest-environment jsdom

// WP4：根路由 loading 必须真实渲染骨架，首页首屏不再空白等待。

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import Loading from "./loading";

afterEach(cleanup);

describe("根路由 loading（WP4）", () => {
  it("渲染可感知的首页骨架", () => {
    render(<Loading />);
    const main = screen.getByLabelText("页面加载中");
    expect(main.getAttribute("aria-busy")).toBe("true");
    expect(main.querySelectorAll(".animate-pulse").length).toBeGreaterThan(0);
  });
});
