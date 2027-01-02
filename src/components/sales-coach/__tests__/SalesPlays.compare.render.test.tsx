// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { SalesPlays, compareOrder } from "../SalesPlays";

/**
 * Compare plays (gap C-DASH-23, 2027-01-02): shown from two started plays; read only when opened; plays with both win
 * rates come first by their gap; a failed read says so with Try again and shows no rates.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
const play = (id: string, name: string, status: string) => ({ id, name, why: null, repIds: null, startsOn: "2027-01-01", endsOn: null, stoppedAt: null, status, messages: [{ id: "t1", name: "Bundle", live: true }] });
const out = (saidWon: number, saidClosed: number, notWon: number, notClosed: number) => ({
  saidWon,
  saidClosed,
  notWon,
  notClosed,
  saidWinRate: saidClosed >= 5 ? saidWon / saidClosed : null,
  notWinRate: notClosed >= 5 ? notWon / notClosed : null,
});
const row = (id: string, name: string, rate: number | null, o: ReturnType<typeof out> | null) => ({
  id,
  name,
  status: "on" as const,
  stoppedAt: null,
  calls: 10,
  ran: rate === null ? 0 : Math.round(rate * 10),
  rate,
  switchedOff: 0,
  switchedOffUntimed: 0,
  deals: o ? { deals: 12, ran: 6, outcomes: o } : null,
});
function stub(route: (url: string) => Response) {
  const urls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      urls.push(url);
      return route(url);
    }),
  );
  return urls;
}
const list = (plays: unknown[]) => json({ available: true, today: "2027-01-10", canManage: true, plays });

describe("Compare plays", () => {
  it("isn't offered with fewer than two started plays", async () => {
    stub(() => list([play("p1", "Spring", "on"), play("p2", "Later", "upcoming")]));
    render(<SalesPlays liveTrackers={[]} />);
    await screen.findByText("Spring");
    expect(screen.queryByRole("button", { name: "Compare plays" })).toBeNull();
  });
  it("reads only when opened, and orders plays with both win rates by their gap first", async () => {
    const urls = stub((url) =>
      url.endsWith("/compare")
        ? json({
            plays: [
              row("a", "Few deals", 0.9, out(1, 2, 0, 1)),
              row("b", "Small gap", 0.5, out(3, 5, 2, 5)),
              row("c", "Big gap", 0.4, out(4, 5, 1, 5)),
            ],
            more: false,
          })
        : list([play("a", "Few deals", "on"), play("b", "Small gap", "on"), play("c", "Big gap", "ended")]),
    );
    render(<SalesPlays liveTrackers={[]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Compare plays" }));
    expect(urls.filter((u) => u.endsWith("/compare"))).toHaveLength(1);
    const table = await screen.findByRole("table", { name: /Each started play/ });
    const names = within(table).getAllByRole("row").slice(1).map((r) => r.querySelector("td")!.textContent);
    expect(names).toEqual(["Big gap", "Small gap", "Few deals"]);
    expect(within(table).getByText("4 of 5 (80%)")).toBeTruthy();
    expect(within(table).getByText("1 of 2 (too few)")).toBeTruthy();
    expect(screen.getByText(/not proof that a play won a deal/)).toBeTruthy();
  });
  it("words a switched-off message by whether its time was kept (review round 76)", async () => {
    stub((url) =>
      url.endsWith("/compare")
        ? json({ plays: [{ ...row("a", "Timed", 0.5, null), switchedOff: 1 }, { ...row("b", "Untimed", 0.5, null), switchedOff: 1, switchedOffUntimed: 1 }], more: false })
        : list([play("a", "Timed", "on"), play("b", "Untimed", "on")]),
    );
    render(<SalesPlays liveTrackers={[]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Compare plays" }));
    const table = await screen.findByRole("table", { name: /Each started play/ });
    const rowOf = (name: string) => within(table).getAllByRole("row").find((r) => r.querySelector("td")?.textContent?.startsWith(name))!;
    expect(within(rowOf("Timed")).getByText(/judged on the messages still on/)).toBeTruthy();
    expect(within(rowOf("Timed")).queryByText(/before EloState kept the time/)).toBeNull();
    expect(within(rowOf("Untimed")).getByText(/before EloState kept the time it happened, so calls after that count as not running the play/)).toBeTruthy();
    expect(within(rowOf("Untimed")).queryByText(/judged on the messages still on/)).toBeNull();
  });
  it("a failed read says so with Try again and shows no rates", async () => {
    stub((url) => (url.endsWith("/compare") ? json({ error: "x" }, 500) : list([play("a", "One", "on"), play("b", "Two", "on")])));
    render(<SalesPlays liveTrackers={[]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Compare plays" }));
    expect(await screen.findByText(/The plays couldn.t be compared/)).toBeTruthy();
    expect(screen.queryByRole("table", { name: /Each started play/ })).toBeNull();
  });
});

describe("compareOrder", () => {
  it("without win rates, the more often run play comes first", () => {
    const rows = [row("a", "Rare", 0.1, null), row("b", "Often", 0.8, null), row("c", "Unread", null, null)];
    expect(compareOrder(rows).map((r) => r.name)).toEqual(["Often", "Rare", "Unread"]);
  });
});
