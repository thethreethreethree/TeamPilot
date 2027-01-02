// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { SalesPlays } from "../SalesPlays";

/**
 * Supervisor round 74: a report refused for too many reads says EloState was busy, not that the report failed; a 409 on
 * Launch ("may already be launched, look at the list") reads the list again; an ended play with no call doesn't say "yet".
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
const play = (id: string, status: string) => ({ id, name: `Play ${id}`, why: null, repIds: null, startsOn: "2027-01-01", endsOn: null, stoppedAt: null, status, messages: [{ id: "t1", name: "Bundle", live: true }] });
const list = (plays: unknown[]) => json({ available: true, today: "2027-01-10", canManage: true, plays });
const empty = { calls: 0, ran: 0, rate: null, switchedOff: [], messages: [], reps: [], deals: null };

describe("SalesPlays round 74", () => {
  it("a 429 on a report says too many were opened, and Try again reads again", async () => {
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (url.endsWith("/report") ? (++n === 1 ? json({ error: "busy" }, 429) : json(empty)) : list([play("a", "on")]))));
    render(<SalesPlays liveTrackers={[]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Report" }));
    expect(await screen.findByText(/Too many reports were opened in the last minute/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    expect(await screen.findByText(/No analyzed calls inside this play yet/)).toBeTruthy();
  });
  it("an ended play with no call says none fell inside it", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (url.endsWith("/report") ? json(empty) : list([play("a", "ended")]))));
    render(<SalesPlays liveTrackers={[]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Report" }));
    expect(await screen.findByText(/No analyzed call fell inside this play/)).toBeTruthy();
  });
  it("a 409 on Launch reads the list again", async () => {
    let lists = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        if (init?.method === "POST") return json({ error: "This play may already be launched. Look at the list." }, 409);
        lists += 1;
        return list([]);
      }),
    );
    render(<SalesPlays liveTrackers={[{ id: "t1", name: "Bundle" }]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Launch a play" }));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Spring" } });
    fireEvent.click(screen.getByLabelText("Bundle"));
    fireEvent.click(screen.getByRole("button", { name: "Launch" }));
    expect(await screen.findByText(/may already be launched/)).toBeTruthy();
    await waitFor(() => expect(lists).toBe(2));
  });
});
