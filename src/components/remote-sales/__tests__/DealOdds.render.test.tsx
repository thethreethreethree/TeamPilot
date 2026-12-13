// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { DealOdds, resetDealOddsCache } from "../DealOdds";

/** How deals like this end (0480; C-ENG-28): the team's own number with its evidence, or "not enough yet" — never made up. */
beforeEach(() => resetDealOddsCache());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const serve = (body: unknown, status = 200) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));

describe("DealOdds", () => {
  it("enough history: the chance at the deal's level, with how many were won", async () => {
    serve({ table: { closed: 14, byLevel: { at_risk: { won: 1, lost: 5 }, watch: { won: 2, lost: 1 }, ok: { won: 4, lost: 1 } } } });
    render(<DealOdds level="at_risk" />);
    expect(await screen.findByText("About 25% likely to be won: of 6 closed deals that last read At risk, 1 was won.")).toBeTruthy();
  });
  it("not enough at this level: says what's missing, no number", async () => {
    serve({ table: { closed: 14, byLevel: { at_risk: { won: 1, lost: 5 }, watch: { won: 2, lost: 1 }, ok: { won: 4, lost: 1 } } } });
    render(<DealOdds level="watch" />);
    const line = await screen.findByText(/^Not enough closed deals yet/);
    expect(line.textContent).toMatch(/\(14 so far\) and 5 that last read Watch \(3 so far\)/);
    expect(line.textContent).not.toMatch(/%/);
  });
  it("a failed read says so", async () => {
    serve({ error: "x" }, 500);
    render(<DealOdds level="ok" />);
    expect(await screen.findByText(/Couldn't read how your closed deals ended/)).toBeTruthy();
  });
});
