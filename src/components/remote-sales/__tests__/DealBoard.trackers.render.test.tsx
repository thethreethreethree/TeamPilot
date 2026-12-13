// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within, waitFor } from "@testing-library/react";
import { DealBoard } from "../DealBoard";

/**
 * The Board's Trackers column (gap C-DEAL-14). Pinned: the board reads the trackers heard for the same pipeline it shows
 * (a report's id, or none for your own); a column names them (three, then "+N"); "Tracker heard" keeps exactly the deals
 * where it was heard; nothing heard anywhere means no column and no filter; a failed read says so and the board shows.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const T = "2026-12-13";
const deal = (o: Record<string, unknown>) => ({ id: "d", repId: "r", name: "Deal", status: "open" as const, stageLabel: null, amount: 100, closeDate: null, nextCallDate: null, lastCallAt: null, createdAt: "2026-12-01T00:00:00Z", nextTodo: null, ...o });
const deals = [deal({ id: "a", name: "Alpha" }), deal({ id: "b", name: "Beta" }), deal({ id: "c", name: "Gamma" })];
const T1 = "11111111-1111-4111-8111-111111111111";
const T2 = "22222222-2222-4222-8222-222222222222";
const names4 = { [T1]: "Competitor", [T2]: "Pricing", t3: "Security", t4: "Timeline" };
const urls: string[] = [];
const stub = (body: unknown, status = 200) => {
  urls.length = 0;
  vi.stubGlobal("fetch", vi.fn(async (u: string) => {
    urls.push(String(u));
    return String(u).includes("/prospects/mentions") ? new Response(JSON.stringify(body), { status }) : new Response(JSON.stringify({ views: [] }));
  }));
};
const rows = () => within(screen.getByRole("table")).getAllByRole("button").map((b) => b.textContent);
const props = { deals, stages: [], canEditStages: false, onStagesSaved: () => {}, onOpen: () => {}, repName: null, today: T };

describe("DealBoard trackers", () => {
  it("a column of the trackers heard; the filter keeps the deals where one was heard", async () => {
    stub({ heard: { a: [T1, T2, "t3", "t4"], b: [T2] }, names: names4 });
    render(<DealBoard {...props} whose="rep-9" />);
    expect(await screen.findByRole("columnheader", { name: "Trackers" })).toBeTruthy();
    expect(urls.find((u) => u.includes("/prospects/mentions"))).toBe("/api/coach/remote/prospects/mentions?status=all&repId=rep-9");
    expect(screen.getByText("+1")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Tracker heard"), { target: { value: T2 } });
    expect(rows()).toEqual(["Alpha", "Beta"]);
    fireEvent.change(screen.getByLabelText("Tracker heard"), { target: { value: T1 } });
    expect(rows()).toEqual(["Alpha"]);
  });
  it("your own pipeline asks with no rep; nothing heard means no column or filter", async () => {
    stub({ heard: {}, names: {} });
    render(<DealBoard {...props} />);
    await waitFor(() => expect(urls).toContain("/api/coach/remote/prospects/mentions?status=all"));
    expect(screen.queryByRole("columnheader", { name: "Trackers" })).toBeNull();
    expect(screen.queryByLabelText("Tracker heard")).toBeNull();
  });
  it("a failed read says so and the board still shows", async () => {
    stub({ error: "x" }, 500);
    render(<DealBoard {...props} />);
    expect(await screen.findByText(/Couldn.t load which trackers were heard; the board is shown without them/)).toBeTruthy();
    expect(rows()).toEqual(["Alpha", "Beta", "Gamma"]);
  });
});
