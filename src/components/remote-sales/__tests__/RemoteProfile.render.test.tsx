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
    expect(screen.getByText("68").className).not.toContain("emerald"); // base 68 of 100 < 70%
    expect(screen.getByText("−2").className).toContain("red");
    expect(screen.getByText(/Current bill/).closest("div")!.textContent).toContain("Doing well");
    expect(screen.getByText(/Ask for the sale/).closest("div")!.textContent).toContain("Coaching focus");
  });
  it("a period with no counted call says so instead of zeros; the period can change", async () => {
    const f = vi.fn(async (_u: string) => new Response(JSON.stringify({ aggregate: agg({ counted: 0, pitchesTotal: 0, notCounted: 0, bestPitchScore: null }), outcomes: { sold: 0, withOutcome: 0 } })));
    vi.stubGlobal("fetch", f);
    render(<RemoteProfile />);
    expect(await screen.findByText(/No counted calls in this period yet/)).toBeTruthy();
    expect(screen.getByText("no call outcomes yet")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Week" }));
    await waitFor(() => expect(f.mock.calls.some((c) => String(c[0]).includes("period=week"))).toBe(true));
  });
  it("a failed load says so", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_u: string) => new Response("{}", { status: 500 })));
    render(<RemoteProfile />);
    expect(await screen.findByText(/Couldn.t load your profile/)).toBeTruthy();
  });
});
