// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

/** Review round 56: the sign-in page shows the outage line, and its content starts below the notice bar. */
vi.mock("@/components/system/TopNotices", () => ({ TopNotices: () => <div>top notices</div> }));
afterEach(() => cleanup());

describe("login layout", () => {
  it("mounts the notices and pads the page by the bar's height", async () => {
    const { default: LoginLayout } = await import("../layout");
    render(<LoginLayout><p>sign in form</p></LoginLayout>);
    expect(screen.getByText("top notices")).toBeTruthy();
    expect(screen.getByText("sign in form").parentElement?.className).toContain("pt-[var(--top-notices-h,0px)]");
  });
});
