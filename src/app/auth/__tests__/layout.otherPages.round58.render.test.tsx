// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

/** Supervisor round 58: /set-password and /redeem show the outage line too, with their content below the notice bar. */
vi.mock("@/components/system/TopNotices", () => ({ TopNotices: () => <div>top notices</div> }));
afterEach(() => cleanup());

describe("set-password and redeem layouts", () => {
  for (const [name, load] of [
    ["set-password", () => import("../../set-password/layout")],
    ["redeem", () => import("../../redeem/layout")],
  ] as const) {
    it(`${name} mounts the notices and pads the page by the bar's height`, async () => {
      const { default: Layout } = await load();
      render(<Layout><p>the form</p></Layout>);
      expect(screen.getByText("top notices")).toBeTruthy();
      expect(screen.getByText("the form").parentElement?.className).toContain("pt-[var(--top-notices-h,0px)]");
    });
  }
});
