// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

/** Review round 57: forgot and reset password show the outage line, with their content below the notice bar. */
vi.mock("@/components/system/TopNotices", () => ({ TopNotices: () => <div>top notices</div> }));
afterEach(() => cleanup());

describe("auth layout", () => {
  it("mounts the notices and pads the page by the bar's height", async () => {
    const { default: AuthLayout } = await import("../layout");
    render(<AuthLayout><p>reset form</p></AuthLayout>);
    expect(screen.getByText("top notices")).toBeTruthy();
    expect(screen.getByText("reset form").parentElement?.className).toContain("pt-[var(--top-notices-h,0px)]");
  });
});
