// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { SalesPlays } from "../SalesPlays";

/** A rep's list says a play is for everyone or for them; a manager's counts the reps it names (cross-exam round 77). */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const play = (id: string, name: string, repIds: string[] | null) => ({ id, name, why: null, repIds, startsOn: "2027-01-01", endsOn: null, stoppedAt: null, status: "on", messages: [{ id: "t1", name: "Bundle", live: true }] });
const stub = (canManage: boolean, plays: unknown[]) =>
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ available: true, today: "2027-01-10", canManage, plays }), { status: 200 })));

describe("who a play is for", () => {
  it("a rep sees For you, never a count of other reps", async () => {
    stub(false, [play("p1", "Mine", ["r1"]), play("p2", "All", null)]);
    render(<SalesPlays liveTrackers={[]} />);
    await screen.findByText("Mine");
    expect(screen.getByText(/For you/)).toBeTruthy();
    expect(screen.getByText(/Everyone/)).toBeTruthy();
    expect(screen.queryByText(/\d+ reps?\b/)).toBeNull();
  });
  it("a manager sees how many reps a play names", async () => {
    stub(true, [play("p1", "Three", ["r1", "r2", "r3"])]);
    render(<SalesPlays liveTrackers={[]} />);
    await screen.findByText("Three");
    expect(screen.getByText(/3 reps/)).toBeTruthy();
    expect(screen.queryByText(/For you/)).toBeNull();
  });
});
