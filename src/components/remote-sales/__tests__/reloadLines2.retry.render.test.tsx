// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { RemoteCompetition } from "../RemoteCompetition";
import { RemoteProfile } from "../RemoteProfile";
import { RepFeaturesPanel } from "../RepFeaturesPanel";
import { FollowThroughPanel } from "@/components/sales-coach/FollowThroughPanel";

/**
 * 2026-12-24 sweep: Competitions, the rep Profile, What reps see and a call's follow-through each said to reload when
 * their read failed. Each now has Try again, which reads once more.
 */
afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 49): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
});
const lineOf = async (re: RegExp) => (await screen.findByText(re)).closest('[role="alert"]') as HTMLElement;
function serve(okBody: unknown) {
  const st = { down: true, reads: 0 };
  vi.stubGlobal("fetch", vi.fn(async () => { st.reads += 1; return st.down ? new Response("{}", { status: 500 }) : new Response(JSON.stringify(okBody)); }));
  return st;
}

describe("more reload lines now offer Try again", () => {
  it("Competitions reads again", async () => {
    const st = serve({ competitions: [], isManager: false, names: {}, people: [], meId: "me" });
    render(<RemoteCompetition />);
    const line = await lineOf(/Competitions couldn.t be loaded/);
    expect(line.textContent).not.toMatch(/Reload/);
    st.down = false;
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/Your manager sets them up/)).toBeTruthy();
  });
  it("the Profile reads again", async () => {
    const st = serve({ aggregate: { pitchesTotal: 0, counted: 0, notCounted: 0, notCountedReasons: {}, totalPoints: 0, avgPitchScore: 0, avgBase: 0, avgBonus: 0, avgViolations: 0, bestPitchScore: 0, sectionAverages: {}, elementStats: [], bonusStats: [], violationStats: [], prizeEligible: false }, outcomes: { sold: 0, withOutcome: 0 } });
    render(<RemoteProfile />);
    const line = await lineOf(/Couldn.t load your profile/);
    st.down = false;
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await vi.waitFor(() => expect(st.reads).toBe(2));
    await vi.waitFor(() => expect(screen.queryByText(/Couldn.t load your profile/)).toBeNull());
  });
  it("What reps see reads again and shows the boxes", async () => {
    const st = serve({ shown: [], canManage: true });
    render(<RepFeaturesPanel />);
    const line = await lineOf(/Couldn.t load this setting/);
    st.down = false;
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect((await screen.findAllByRole("checkbox")).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Couldn.t load this setting/)).toBeNull();
  });
  it("a call's follow-through asks again and lists the callbacks", async () => {
    const st = serve({ available: true, remote: true, read: { id: "f1", repOutcome: null, suggested: null, callbacks: [{ what: "Send the quote", due: null, quote: "send me the quote", seq: 1, atMs: null, taskId: null }] } });
    render(<FollowThroughPanel sessionId="s1" />);
    const line = await lineOf(/Couldn.t load this call.s follow-through/);
    st.down = false;
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Send the quote")).toBeTruthy();
  });
});
