// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { WarningOutcomes } from "../WarningOutcomes";

/** C-DEAL-28: each warning's win rate beside the limits; a dash below the sample; failures and an empty record said. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const respond = (body: unknown, status = 200) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));

describe("WarningOutcomes", () => {
  it("shows each warning's rates, the worse one marked, and a dash for a small side", async () => {
    respond({ deals: 12, won: 6, rows: [
      { reason: "gone_quiet", carried: 6, carriedWon: 1, others: 6, othersWon: 5, carriedRate: 1 / 6, othersRate: 5 / 6 },
      { reason: "no_pricing", carried: 2, carriedWon: 1, others: 10, othersWon: 5, carriedRate: null, othersRate: 0.5 },
    ] });
    render(<WarningOutcomes />);
    const box = await screen.findByRole("region", { name: "How each warning turned out" });
    expect(box.textContent).toMatch(/Of 12 closed deals the nightly record watched, 6 won/);
    const rows = screen.getAllByRole("row").map((r) => r.textContent);
    expect(rows[1]).toMatch(/No call or reply in 21\+ days617%83%/);
    expect(rows[2]).toMatch(/2—50%/);
  });
  it("no closed deal yet says so; a failed read says so", async () => {
    respond({ deals: 0, won: 0, rows: [] });
    render(<WarningOutcomes />);
    expect(await screen.findByText(/No deal the nightly record watched has closed/)).toBeTruthy();
    cleanup();
    respond({}, 500);
    render(<WarningOutcomes />);
    expect(await screen.findByText(/Couldn.t load how the warnings turned out/)).toBeTruthy();
  });
});
