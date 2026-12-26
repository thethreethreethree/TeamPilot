// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { DealCollateral, OPENS_NOTE } from "../DealCollateral";

/**
 * C-DEAL-69 (0603): Collateral added to emails on a deal. Pinned: each tracked link with who added it and its opens in words, the
 * note that an open is anyone opening the link (not proof the buyer read it); nothing at all before a link exists or
 * before the tables do; a failed read is said, with Try again that reads again.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const serve = (answers: Array<Response | "drop">) => {
  const calls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (u: string) => {
    calls.push(u);
    const a = answers.shift() ?? "drop";
    if (a === "drop") throw new TypeError("network");
    return a;
  }));
  return calls;
};
const json = (j: unknown, status = 200) => new Response(JSON.stringify(j), { status });

describe("DealCollateral", () => {
  it("lists each link with who added it and its opens, and says what an open is", async () => {
    const calls = serve([json({ available: true, links: [
      { id: "l1", name: "Pricing deck", addedAt: "2026-12-20T10:00:00Z", byId: "u1", by: "you", opens: 3, firstOpen: "2026-12-20T12:00:00Z", lastOpen: "2026-12-22T08:00:00Z" },
      { id: "l2", name: "Case study", addedAt: "2026-12-19T10:00:00Z", byId: "u2", by: "Dana Rep", opens: 1, firstOpen: "2026-12-19T11:00:00Z", lastOpen: "2026-12-19T11:00:00Z" },
      { id: "l3", name: "Old deck", addedAt: "2026-12-18T10:00:00Z", byId: null, by: "a teammate", opens: 0, firstOpen: null, lastOpen: null },
    ] })]);
    render(<DealCollateral dealId="d1" />);
    const panel = await screen.findByRole("region", { name: "Collateral added to emails" });
    expect(calls).toEqual(["/api/coach/remote/prospects/d1/collateral-links"]);
    expect(panel.textContent).toContain("Pricing deck");
    expect(panel.textContent).toContain("added by you");
    expect(panel.textContent).toMatch(/Opened 3 times, last /);
    expect(panel.textContent).toMatch(/Case studyadded by Dana Rep .*Opened once, last /);
    expect(panel.textContent).toContain("Not opened yet");
    expect(screen.getByText(OPENS_NOTE)).toBeTruthy();
  });

  it("shows nothing before a tracked link exists, or before the tables do", async () => {
    for (const body of [{ available: true, links: [] }, { available: false, links: [] }]) {
      const calls = serve([json(body)]);
      const { container } = render(<DealCollateral dealId="d1" />);
      await waitFor(() => expect(calls).toHaveLength(1));
      await new Promise((r) => setTimeout(r, 0));
      expect(container.textContent).toBe("");
      cleanup();
      vi.unstubAllGlobals();
    }
  });

  it("a failed read says so, and Try again reads again", async () => {
    const calls = serve(["drop", json({ available: true, links: [{ id: "l1", name: "Pricing deck", addedAt: "2026-12-20T10:00:00Z", byId: "u1", by: "you", opens: 0, firstOpen: null, lastOpen: null }] })]);
    render(<DealCollateral dealId="d1" />);
    expect(await screen.findByText("Couldn't load the collateral added to emails on this deal.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    expect(await screen.findByRole("region", { name: "Collateral added to emails" })).toBeTruthy();
    expect(calls).toHaveLength(2);
  });
});
