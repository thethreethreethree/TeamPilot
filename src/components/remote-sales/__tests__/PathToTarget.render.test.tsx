// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { PathToTarget } from "../PathToTarget";
import type { FDeal } from "@/lib/coach/remote/revenue/forecast";

/** C-FCST-18: what is still needed, the deals that would cover it with their warnings, and nothing when no gap. */
afterEach(cleanup);
const deals: FDeal[] = [
  { id: "w", repId: "me", status: "won", amount: 500, closedAt: "2026-10-05T00:00:00Z" },
  { id: "a", name: "Acme", repId: "me", status: "open", amount: 1000, closeDate: "2026-11-20" },
  { id: "b", name: "Bolt", repId: "me", status: "open", amount: 400, closeDate: "2026-12-20" },
];

describe("PathToTarget", () => {
  it("names what is still needed and the deals that cover it, Commit first, with the at-risk one marked and linked", () => {
    render(<PathToTarget deals={deals} categories={{ b: "commit" }} period="2026-Q4" today="2026-11-15" judge={(d) => (d.id === "a" ? "at_risk" : "ok")} who={[{ label: "You", target: 1500, userId: "me" }]} />);
    expect(screen.getByText(/\$1,000 still needed/)).toBeTruthy();
    expect(screen.getByText(/2 deals would cover it/)).toBeTruthy();
    expect(screen.getByText(/1 of them at risk/)).toBeTruthy();
    const links = screen.getAllByRole("link");
    expect(links.map((l) => l.textContent)).toEqual(["Bolt", "Acme"]);
    expect(links[1]?.getAttribute("href")).toBe("/dashboard/remote-sales/pipeline?p=a");
    expect(screen.getByText(/At risk$/)).toBeTruthy();
  });
  it("says how short all the deals leave it", () => {
    render(<PathToTarget deals={deals} categories={{}} period="2026-Q4" today="2026-11-15" judge={() => "ok"} who={[{ label: "Team", target: 5000 }]} />);
    expect(screen.getByText(/All 2 priced deals closing this quarter would leave \$3,100 short/)).toBeTruthy();
  });
  it("shows nothing when there is no target or it is already reached", () => {
    const { container } = render(<PathToTarget deals={deals} categories={{}} period="2026-Q4" today="2026-11-15" judge={() => "ok"} who={[{ label: "You", target: null, userId: "me" }, { label: "Team", target: 400 }]} />);
    expect(container.innerHTML).toBe("");
  });
});
