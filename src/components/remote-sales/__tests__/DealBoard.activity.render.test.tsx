// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import { DealBoard } from "../DealBoard";

/** The Board's Activity column (C-DEAL-06). Pinned: eight weeks per deal, said in words; a deal with nothing reads
 *  "nothing" every week; a failed read says so and the board shows without the column. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const deal = (o: Record<string, unknown>) => ({ id: "d", repId: "r", name: "Deal", status: "open" as const, stageLabel: null, amount: 100, closeDate: null, nextCallDate: null, lastCallAt: null, createdAt: "2026-12-01T00:00:00Z", nextTodo: null, ...o });
const props = { deals: [deal({ id: "a", name: "Alpha" }), deal({ id: "b", name: "Beta" })], stages: [], canEditStages: false, onStagesSaved: () => {}, onOpen: () => {}, repName: null, today: "2026-12-13" };
const weeks = (first: Record<string, number>) => [{ calls: 0, emails: 0, meetings: 0, ...first }, ...Array.from({ length: 7 }, () => ({ calls: 0, emails: 0, meetings: 0 }))];
const stub = (body: unknown, status = 200) =>
  vi.stubGlobal("fetch", vi.fn(async (u: string) => (String(u).includes("/prospects/activity") ? new Response(JSON.stringify(body), { status }) : new Response(JSON.stringify({ views: [] })))));

describe("DealBoard activity", () => {
  it("each deal's weeks, in words", async () => {
    stub({ weeks: 8, activity: { a: weeks({ calls: 2, emails: 1 }) } });
    render(<DealBoard {...props} />);
    expect(await screen.findByRole("columnheader", { name: "Activity" })).toBeTruthy();
    const imgs = within(screen.getByRole("table")).getAllByRole("img");
    expect(imgs[0]!.getAttribute("aria-label")).toMatch(/^Last 7 days: 2 calls, 1 email or message; 7 to 14 days ago: nothing/);
    expect(imgs[1]!.getAttribute("aria-label")).toMatch(/^Last 7 days: nothing; 7 to 14 days ago: nothing/);
  });
  it("C-DEAL-65: each deal carries its 4-week touches, the busier one marked hotter", async () => {
    stub({ weeks: 8, activity: { a: weeks({ calls: 2, emails: 1 }), b: weeks({ emails: 1 }) } });
    render(<DealBoard {...props} />);
    await screen.findByRole("columnheader", { name: "Activity" });
    const a = await screen.findByTitle(/3 touches in the last 4 weeks/);
    const b = screen.getByTitle(/1 touch in the last 4 weeks/);
    expect(a.textContent).toBe("3");
    expect(Number(a.getAttribute("data-heat"))).toBeGreaterThan(Number(b.getAttribute("data-heat")));
  });
  it("a failed read says so; no column", async () => {
    stub({ error: "x" }, 500);
    render(<DealBoard {...props} />);
    expect(await screen.findByText(/Couldn.t load the deals. activity/)).toBeTruthy();
    expect(screen.queryByRole("columnheader", { name: "Activity" })).toBeNull();
  });
});
