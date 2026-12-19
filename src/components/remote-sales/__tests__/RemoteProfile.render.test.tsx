// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { RemoteProfile } from "../RemoteProfile";

/** The Coaching Profile (2026-12-13 revision): no door tiles, phone/video scores, earned green, honest empties. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const agg = (over: Record<string, unknown> = {}) => ({
  pitchesTotal: 5, counted: 4, notCounted: 1, notCountedReasons: {}, totalPoints: 300, avgPitchScore: 75, avgBase: 68, avgBonus: 4, avgViolations: 2, bestPitchScore: 88,
  sectionAverages: { introduction: 10, discovery: 6, consulting: 10, close: 11, transitions: 6, delivery: 25 },
  elementStats: [
    { elementId: "e1", section: "discovery", label: "Current bill", maxPoints: 3, avgPoints: 3, hitRate: 0.9, partialRate: 0, missedRate: 0.1, gradedIn: 4 },
    { elementId: "e2", section: "close", label: "Ask for the sale", maxPoints: 5, avgPoints: 1, hitRate: 0.1, partialRate: 0.1, missedRate: 0.8, gradedIn: 4 },
  ],
  bonusStats: [], violationStats: [], prizeEligible: false, ...over,
});

describe("RemoteProfile", () => {
  it("reads phone and video calls, shows no door tiles, and colours only what is earned", async () => {
    const f = vi.fn(async (_u: string) => new Response(JSON.stringify({ aggregate: agg(), outcomes: { sold: 1, withOutcome: 4 } })));
    vi.stubGlobal("fetch", f);
    render(<RemoteProfile />);
    expect(await screen.findByText("Avg pitch score")).toBeTruthy();
    expect(String(f.mock.calls[0]![0])).toContain("module=remote_sales");
    expect(screen.queryByText(/Doors knocked/i)).toBeNull();
    expect(screen.queryByText(/Door → presentation/i)).toBeNull();
    expect(screen.getByText("25%")).toBeTruthy(); // close rate 1 of 4
    expect(screen.getByText("75").className).toContain("emerald"); // 75 of 100 ≥ 70%
    // Coaching mode edits 2026-12-20: avg base, bonus and violations are kept, folded under More averages, closed.
    expect(screen.queryByText("68")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "More averages" }));
    expect(screen.getByText("68").className).not.toContain("emerald"); // base 68 of 100 < 70%
    expect(screen.getByText("−2").className).toContain("red");
    // Doing well / Coaching focus are kept, folded; What I need to work on takes their place.
    expect(screen.queryByText("Doing well")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Doing well and coaching focus" }));
    expect(screen.getByText(/Current bill/).closest("div")!.textContent).toContain("Doing well");
    expect(screen.getByText(/Ask for the sale/, { selector: "li" }).closest("div")!.textContent).toContain("Coaching focus");
  });
  it("What I need to work on: the rep's three sections with the most points left, each naming its biggest item", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_u: string) => new Response(JSON.stringify({ aggregate: agg(), outcomes: { sold: 0, withOutcome: 0 } }))));
    render(<RemoteProfile />);
    const box = await screen.findByRole("region", { name: "What I need to work on" });
    const t = box.textContent ?? "";
    // delivery 10 of 35, discovery 10 of 16, then close and consulting tie at 4 — the bigger (close) wins
    expect(t.indexOf("Priority 1 · Delivery")).toBeGreaterThan(-1);
    expect(t).toContain("Priority 2 · Discovery");
    expect(t).toContain("Priority 3 · Close");
    expect(t).not.toContain("Consulting");
    expect(t).toContain("Ask for the sale");
    expect(t).toContain("Missed on 80% of your calls, part done on 10% (of 4 graded), worth 5.");
    expect(t).toContain("Your avg 11 / 15");
    expect(t).toContain("4 pts/call left");
    expect(t).not.toContain("Current bill"); // always earns its points: nothing to win back
  });
  it("a rubric section opens to its items and closes again; one open at a time", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_u: string) => new Response(JSON.stringify({ aggregate: agg(), outcomes: { sold: 0, withOutcome: 0 } }))));
    render(<RemoteProfile />);
    const close = await screen.findByRole("button", { name: "Close" });
    expect(close.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(close);
    const list = screen.getByRole("list", { name: "Close items" });
    expect(list.textContent).toContain("Ask for the sale");
    expect(list.textContent).toContain("hit 10% · part done 10% · missed 80% · of 4 graded");
    expect(list.textContent).toContain("1 / 5");
    fireEvent.click(screen.getByRole("button", { name: "Introduction" }));
    expect(screen.queryByRole("list", { name: "Close items" })).toBeNull();
    expect(screen.getByRole("list", { name: "Introduction items" }).textContent).toContain("No item in this section was graded");
    fireEvent.click(screen.getByRole("button", { name: "Introduction" }));
    expect(screen.queryByRole("list", { name: "Introduction items" })).toBeNull();
  });
  it("a period with no counted call says so instead of zeros; the period can change", async () => {
    const f = vi.fn(async (_u: string) => new Response(JSON.stringify({ aggregate: agg({ counted: 0, pitchesTotal: 0, notCounted: 0, bestPitchScore: null }), outcomes: { sold: 0, withOutcome: 0 } })));
    vi.stubGlobal("fetch", f);
    render(<RemoteProfile />);
    expect(await screen.findByText(/No counted calls in this period yet/)).toBeTruthy();
    expect(screen.getByText("no call outcomes yet")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Week" }));
    await waitFor(() => expect(f.mock.calls.some((c) => String(c[0]).includes("period=week"))).toBe(true));
    fireEvent.click(screen.getByRole("button", { name: "Day" })); // Coaching mode edits 2026-12-20
    await waitFor(() => expect(f.mock.calls.some((c) => String(c[0]).includes("period=day"))).toBe(true));
  });
  it("a failed load says so", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_u: string) => new Response("{}", { status: 500 })));
    render(<RemoteProfile />);
    expect(await screen.findByText(/Couldn.t load your profile/)).toBeTruthy();
  });
});
