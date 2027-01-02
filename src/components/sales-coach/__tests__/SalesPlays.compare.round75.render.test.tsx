// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { SalesPlays } from "../SalesPlays";

/**
 * Cross-exam round 75 (0a73d87f5), kept as the fix's test. FAILED on 0a73d87f5: the commit fixed "an ended play with no call doesn't say 'yet'"
 * in the play's own report, but the comparison row for the same play still says "No analyzed calls yet".
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
const play = (id: string, name: string, status: string, stoppedAt: string | null = null) => ({ id, name, why: null, repIds: null, startsOn: "2027-01-01", endsOn: null, stoppedAt, status, messages: [{ id: "t1", name: "Bundle", live: true }] });
const row = (id: string, name: string, status: string, calls: number, stoppedAt: string | null = null) => ({ id, name, status, stoppedAt, calls, ran: 0, rate: calls ? 0 : null, switchedOff: 0, switchedOffUntimed: 0, deals: null });

describe("round 75: Compare plays, an ended play with no call", () => {
  it("doesn't say 'yet' for a play that is over", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) =>
      url.endsWith("/compare")
        ? json({ plays: [row("a", "Stopped early", "ended", 0, "2027-01-03T00:00:00Z"), row("b", "Running", "on", 4)], more: false })
        : json({ available: true, today: "2027-01-10", canManage: true, plays: [play("a", "Stopped early", "ended", "2027-01-03T00:00:00Z"), play("b", "Running", "on")] }),
    ));
    render(<SalesPlays liveTrackers={[]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Compare plays" }));
    const table = await screen.findByRole("table", { name: /Each started play/ });
    const stopped = within(table).getAllByRole("row").find((r) => r.textContent?.includes("Stopped early"))!;
    expect(stopped.textContent).not.toMatch(/yet/);
  });
});

// Supervisor round 75: the table was read once and kept its first numbers; a row whose calls couldn't be read says so;
// a win rate under the minimum says "too few"; the report names when a message was switched off.
describe("round 75: Compare plays reads again, and says what it couldn't read", () => {
  it("reads again when the table is shown again, and an unread row says so instead of a number", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      urls.push(url);
      return url.endsWith("/compare")
        ? json({ plays: [{ id: "a", name: "Old one", status: "ended", stoppedAt: null, unread: true }, row("b", "Running", "on", 4)], more: false })
        : json({ available: true, today: "2027-01-10", canManage: true, plays: [play("a", "Old one", "ended"), play("b", "Running", "on")] });
    }));
    render(<SalesPlays liveTrackers={[]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Compare plays" }));
    const table = await screen.findByRole("table", { name: /Each started play/ });
    const rows = within(table).getAllByRole("row").slice(1);
    // The unread row goes last and names what happened.
    expect(rows[1]!.textContent).toMatch(/Old one.*couldn.t be read this time/);
    expect(urls.filter((u) => u.endsWith("/compare"))).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Hide the comparison" }));
    fireEvent.click(screen.getByRole("button", { name: "Compare plays" }));
    await screen.findByRole("table", { name: /Each started play/ });
    await vi.waitFor(() => expect(urls.filter((u) => u.endsWith("/compare"))).toHaveLength(2));
  });
  it("the report names when a message was switched off, and one whose time wasn't kept", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) =>
      url.includes("/report")
        ? json({ calls: 3, ran: 3, rate: 1, switchedOff: [{ trackerId: "t2", name: "Next step", at: "2027-01-06T10:00:00Z" }, { trackerId: "t3", name: "Old ask", at: null }], messages: [{ trackerId: "t1", name: "Bundle", calls: 3, said: 3, rate: 1 }, { trackerId: "t2", name: "Next step", calls: 1, said: 1, rate: 1 }], reps: [], deals: null })
        : json({ available: true, today: "2027-01-10", canManage: true, plays: [play("b", "Running", "on")] }),
    ));
    render(<SalesPlays liveTrackers={[]} />);
    const open = await screen.findAllByRole("button", { name: /report/i });
    fireEvent.click(open[0]!);
    expect(await screen.findByText(/Next step was switched off on .*judged on the messages still on/)).toBeTruthy();
    expect(screen.getByText(/Old ask was switched off before EloState kept the time/)).toBeTruthy();
    expect(screen.getByText("100% (1 of 1)")).toBeTruthy();
  });
});
