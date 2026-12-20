// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/**
 * Coaching mode edits PDF (2026-12-20): Coaching's Recordings is Action's list, its counts and upcoming calls kept but
 * folded closed, with "What I need to work on" at the bottom; Action's is unchanged.
 */
let macro: boolean | null = false;
vi.mock("@/lib/hooks/useRemoteMacroMode", () => ({ useRemoteMacroMode: () => ({ enabled: macro }) }));
vi.mock("@/components/sales-coach/StageChips", () => ({ StageChips: () => null }));
vi.mock("@/components/remote-sales/UpcomingCalls", () => ({ UpcomingCalls: () => <p>upcoming calls here</p> }));

import RemoteSalesRecordingsPage from "@/app/dashboard/remote-sales/recordings/page";

const session = { id: "s1", clientLabel: "Acme", context: "phone", status: "ended", startedAt: "2026-12-18T10:00:00Z", endedAt: "2026-12-18T10:05:00Z", audioDurationSeconds: 300, outcome: null, agentName: null };
const aggregate = {
  pitchesTotal: 2, counted: 2, notCounted: 0, notCountedReasons: {}, totalPoints: 120, avgPitchScore: 60, avgBase: 55, avgBonus: 5, avgViolations: 0, bestPitchScore: 70,
  sectionAverages: { introduction: 12, discovery: 16, consulting: 14, close: 5, transitions: 8, delivery: 35 },
  elementStats: [{ elementId: "c1", section: "close", label: "Options close", maxPoints: 3, avgPoints: 0, hitRate: 0, partialRate: 0, missedRate: 1, gradedIn: 2 }],
  bonusStats: [], violationStats: [], prizeEligible: false,
};

function stub(breakdownOk = true) {
  const f = vi.fn(async (u: string) => {
    if (u.includes("/sales-session/list")) return new Response(JSON.stringify({ sessions: [session], isManager: false }));
    if (u.includes("pitch-score/breakdown")) return breakdownOk ? new Response(JSON.stringify({ aggregate })) : new Response("{}", { status: 500 });
    return new Response("{}");
  });
  vi.stubGlobal("fetch", f);
  return f;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Recordings in Coaching", () => {
  it("is Action's list with the counts and upcoming calls folded closed, and What I need to work on below", async () => {
    macro = false;
    const f = stub();
    render(<RemoteSalesRecordingsPage />);
    expect(await screen.findByText("Acme")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Remote calls at a glance" })).toBeNull();
    expect(screen.queryByText("upcoming calls here")).toBeNull();
    const fold = screen.getByRole("button", { name: "Counts and upcoming calls" });
    expect(fold.getAttribute("aria-expanded")).toBe("false");
    const box = await screen.findByRole("region", { name: "What I need to work on" });
    expect(box.textContent).toContain("Priority 1 · Close");
    expect(box.textContent).toContain("Options close");
    expect(box.textContent).toContain("last 30 days");
    expect(f.mock.calls.some((c) => String(c[0]).includes("period=month&module=remote_sales"))).toBe(true);
    fireEvent.click(fold);
    expect(screen.getByRole("region", { name: "Remote calls at a glance" })).toBeTruthy();
    expect(screen.getByText("upcoming calls here")).toBeTruthy();
    expect(f.mock.calls.filter((c) => String(c[0]).includes("/sales-session/list")).length).toBe(1);
    // C-CI-98: importing past recordings is there, folded closed.
    expect(screen.getByRole("button", { name: "Import past recordings" }).getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("region", { name: "Import past recordings" })).toBeNull();
  });

  it("says so when what to work on can't be read", async () => {
    macro = false;
    stub(false);
    render(<RemoteSalesRecordingsPage />);
    expect((await screen.findByRole("alert")).textContent).toMatch(/Couldn.t load what you need to work on/);
  });

  it("Action's Recordings is unchanged: the list only", async () => {
    macro = true;
    const f = stub();
    render(<RemoteSalesRecordingsPage />);
    expect(await screen.findByText("Acme")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Counts and upcoming calls" })).toBeNull();
    expect(screen.queryByRole("region", { name: "What I need to work on" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Import past recordings" })).toBeNull();
    expect(f.mock.calls.some((c) => String(c[0]).includes("breakdown"))).toBe(false);
  });
});
