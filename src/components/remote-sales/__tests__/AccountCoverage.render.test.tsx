// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { AccountCoverage } from "../AccountCoverage";

/** C-DASH-15: each share is shown with its count; a capped list says "first"; nothing on screen shows nothing. */
afterEach(cleanup);
const a = (over: Partial<{ openDeals: number; wonDeals: number; contacts: number; lastCallAt: string | null }> = {}) => ({ openDeals: 0, wonDeals: 0, contacts: 0, lastCallAt: null, ...over });

describe("AccountCoverage", () => {
  it("shows each share as N of total and a percent", () => {
    render(<AccountCoverage rows={[a({ openDeals: 1, contacts: 2 }), a({ wonDeals: 1 })]} capped />);
    expect(screen.getByText("Coverage of the first 2 accounts shown")).toBeTruthy();
    expect(screen.getByText("With an open deal").parentElement!.textContent).toContain("1 of 2 · 50%");
    expect(screen.getByText("Contacted in the last 90 days").parentElement!.textContent).toContain("0 of 2 · 0%");
  });
  it("renders nothing for no accounts", () => {
    const { container } = render(<AccountCoverage rows={[]} />);
    expect(container.textContent).toBe("");
  });
});
