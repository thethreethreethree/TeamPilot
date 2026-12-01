// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Pre-Zoom review 2026-12-01 of the Pipeline board: a manager's New prospect went to their own pipeline while they
 * viewed a rep's; a row opened from "All" narrowed the board; a closed deal opened by link in Macro Mode opened
 * nothing; an empty first-day board blamed the filters.
 */
const nav = vi.hoisted(() => ({ replace: vi.fn(), params: new URLSearchParams() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: nav.replace }), useSearchParams: () => nav.params }));
const roles = vi.hoisted(() => ({ manager: false }));
vi.mock("@/lib/hooks/useCurrentUserRole", async (orig) => ({
  ...((await orig()) as object),
  useIsSalesCoachManager: () => roles.manager,
  useCurrentUserRole: () => (roles.manager ? "CEO" : "staff"),
}));
const macro = vi.hoisted(() => ({ on: false as boolean | null }));
vi.mock("@/lib/hooks/useRemoteMacroMode", () => ({ useRemoteMacroMode: () => ({ enabled: macro.on }) }));

import { RemotePipeline } from "../RemotePipeline";

const T = (open: [number, number], won: [number, number] = [0, 0]) => ({
  open: { count: open[0], amount: open[1] }, won: { count: won[0], amount: won[1] }, lost: { count: 0, amount: 0 },
});
const P = (id: string, name: string, status: string, amount: number | null) => ({
  id, name, status, amount, organization: null, stageLabel: null, repId: "rep-1", nextTodo: null, openTodos: 0, nextCallDate: null, lastCallAt: null,
});
const MINE = { prospects: [P("p1", "Pat Prospect", "open", 1500), P("p2", "Won Co", "won", 900)], totals: T([1, 1500], [1, 900]), viewerId: "rep-1" };

const fetchMock = vi.fn();
const respond = (map: Record<string, unknown>) =>
  fetchMock.mockImplementation(async (url: string) => {
    for (const [k, v] of Object.entries(map)) if (String(url).includes(k)) return v === "FAIL" ? { ok: false, json: async () => ({}) } : { ok: true, json: async () => v };
    return { ok: true, json: async () => ({}) };
  });

beforeEach(() => {
  vi.clearAllMocks();
  roles.manager = false;
  macro.on = false;
  nav.params = new URLSearchParams();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(cleanup);

describe("Pipeline board — pre-Zoom review", () => {
  it("New prospect is offered on your own pipeline only — not while a manager views a rep's", async () => {
    roles.manager = true;
    respond({ "/api/team": { members: [{ id: "rep-9", full_name: "Rita Rep" }] }, "/api/coach/remote/prospects": MINE });
    render(<RemotePipeline />);
    await screen.findByText("Pat Prospect");
    expect(screen.getByRole("button", { name: /New prospect/ })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Whose pipeline"), { target: { value: "team" } });
    await waitFor(() => expect(screen.queryByRole("button", { name: /New prospect/ })).toBeNull());
  });

  it("opening a won deal from a board row on 'All' keeps the board on All", async () => {
    respond({ "/api/coach/remote/prospects": MINE });
    render(<RemotePipeline />);
    await screen.findByText("Pat Prospect");
    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "" } });
    fireEvent.click(await screen.findByText("Won Co"));
    expect((screen.getByLabelText("Status") as HTMLSelectElement).value).toBe("");
    expect(screen.getByText("Pat Prospect")).toBeTruthy(); // the open deal is still listed
    expect(nav.replace).toHaveBeenCalledWith("/dashboard/remote-sales/pipeline?p=p2", { scroll: false });
  });

  it("Macro Mode: a closed deal opened by link (?p=) shows the tab that holds it", async () => {
    macro.on = true;
    nav.params = new URLSearchParams("p=p2");
    respond({ "/api/coach/remote/prospects/p2": "FAIL", "/api/coach/remote/prospects": MINE }); // the deal's detail isn't under test
    render(<RemotePipeline />);
    await waitFor(() => expect(screen.getByRole("tab", { name: /Closed Won/ }).getAttribute("aria-selected")).toBe("true"));
    expect(screen.getByText("Won Co")).toBeTruthy();
  });

  it("an empty first-day board says there are no deals yet — not that filters hide them", async () => {
    respond({ "/api/coach/remote/prospects": { prospects: [], totals: T([0, 0]), viewerId: "rep-1" } });
    render(<RemotePipeline />);
    expect(await screen.findByText(/No deals yet\. Add one with New prospect/)).toBeTruthy();
    expect(screen.queryByText("No deals match these filters.")).toBeNull();
  });
});
