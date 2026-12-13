// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { ChurnReasons } from "../ChurnReasons";

/** Why customers churned on the accounts list (C-CS-11). */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const serve = (body: unknown, status = 200) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));

describe("ChurnReasons", () => {
  it("hidden until a customer has churned", async () => {
    serve({ churned: 0, withBrief: 0, noBrief: 0, kinds: [], showShares: false });
    const { container } = render(<ChurnReasons />);
    await new Promise((r) => setTimeout(r, 0));
    expect(container.textContent).toBe("");
  });
  it("counts per customer, shares from enough, and the ones with no brief said apart", async () => {
    serve({ churned: 7, withBrief: 5, noBrief: 2, kinds: [{ kind: "budget", accounts: 3 }, { kind: "competitor", accounts: 1 }], showShares: true });
    render(<ChurnReasons />);
    expect(await screen.findByText("3 of 5 (60%)")).toBeTruthy();
    expect(screen.getByText("Budget")).toBeTruthy();
    expect(screen.getByText(/2 had no brief before churning that you can read/)).toBeTruthy();
  });
  it("below 5 with a brief: counts only; none with a brief: says so", async () => {
    serve({ churned: 2, withBrief: 2, noBrief: 0, kinds: [{ kind: "timing", accounts: 2 }], showShares: false });
    render(<ChurnReasons />);
    expect(await screen.findByText("2 of 2")).toBeTruthy();
    expect(screen.getByText(/Shares show from 5/)).toBeTruthy();
    cleanup();
    serve({ churned: 2, withBrief: 0, noBrief: 2, kinds: [], showShares: false });
    render(<ChurnReasons />);
    expect(await screen.findByText(/nothing to count yet/)).toBeTruthy();
  });
});
