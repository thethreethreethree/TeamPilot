// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";
import { SalesPlays } from "../SalesPlays";

/** C-AI-48 (2027-01-02): a tracker switched off on the list above is read again into the plays, so it shows as off. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
const play = (live: boolean) => ({ id: "p1", name: "Spring", why: null, repIds: null, startsOn: "2027-01-01", endsOn: null, stoppedAt: null, status: "on", messages: [{ id: "t1", name: "Bundle", live }, { id: "t2", name: "Budget", live: true }] });

describe("SalesPlays — the live trackers change", () => {
  it("reads the plays again when a tracker goes off, not on a re-render with the same trackers", async () => {
    let t1Live = true;
    let fail = false;
    const gets = { n: 0 };
    vi.stubGlobal("fetch", vi.fn(async () => {
      gets.n += 1;
      if (fail) return json({ error: "x" }, 500);
      return json({ available: true, today: "2027-01-10", canManage: true, plays: [play(t1Live)] });
    }));
    const both = [{ id: "t1", name: "Bundle" }, { id: "t2", name: "Budget" }];
    const { rerender } = render(<SalesPlays liveTrackers={both} />);
    await screen.findByText("Spring");
    expect(screen.getByText("Bundle").className).not.toContain("line-through");
    expect(gets.n).toBe(1);
    // the same trackers in a new array (every render of the list above): no read
    rerender(<SalesPlays liveTrackers={[...both]} />);
    expect(gets.n).toBe(1);
    // Bundle switched off above: read again, and it shows as switched off
    t1Live = false;
    rerender(<SalesPlays liveTrackers={[{ id: "t2", name: "Budget" }]} />);
    await waitFor(() => expect(screen.getByText("Bundle").className).toContain("line-through"));
    expect(gets.n).toBe(2);
    // a failed read keeps the list and says it may be out of date
    fail = true;
    rerender(<SalesPlays liveTrackers={[]} />);
    await screen.findByText(/The list couldn.t be read again/);
    expect(screen.getByText("Spring")).toBeTruthy();
  });
});
