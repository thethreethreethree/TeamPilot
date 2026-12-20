// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";
import { ForecastBoard } from "../ForecastBoard";

/** Last quarter's accuracy reads the Commit standing when it ended, never one submitted for it afterwards (review 2026-12-20). */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const deals = [{ id: "w", repId: "me", status: "won" as const, amount: 120, closedAt: "2026-11-20T00:00:00Z" }];
const submissions = [
  { userId: "me", period: "2026-Q4", category: "commit", amount: 200, createdAt: "2026-12-10T00:00:00Z" },
  { userId: "me", period: "2026-Q4", category: "commit", amount: 120, createdAt: "2027-01-03T09:00:00Z" },
];

describe("ForecastBoard — Last quarter", () => {
  it("compares the Commit that stood at the quarter's end with what closed", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ period: "2027-Q1", viewerId: "me", submissions, targets: [] }))));
    render(<ForecastBoard deals={deals} people={["me"]} isManager={false} nameOf={() => null} today="2027-01-05" />);
    await waitFor(() => expect(document.body.textContent).toContain("167% · "));
    expect(document.body.textContent).not.toContain("100% · ");
    expect(screen.getAllByRole("button", { name: "Submit" }).length).toBeGreaterThan(0);
  });
});
