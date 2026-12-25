// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";

const nav = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: nav.replace }), useSearchParams: () => new URLSearchParams() }));
const roles = vi.hoisted(() => ({ manager: false }));
vi.mock("@/lib/hooks/useCurrentUserRole", async (orig) => ({
  ...((await orig()) as object),
  useIsSalesCoachManager: () => roles.manager,
  useCurrentUserRole: () => (roles.manager ? "CEO" : "staff"),
}));

import { RemotePipeline } from "../RemotePipeline";

/**
 * Remote Sales → Pipeline (Macro Mode). Pinned 2026-11-23: stage totals and the list come from the read; the tabs
 * filter by stage; a failed read says so and shows NO totals — before this, after a manager switched "Whose pipeline"
 * and the read failed, the totals kept the previous person's numbers.
 */
const T = (open: [number, number], won: [number, number] = [0, 0], lost: [number, number] = [0, 0]) => ({
  open: { count: open[0], amount: open[1] }, won: { count: won[0], amount: won[1] }, lost: { count: lost[0], amount: lost[1] },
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
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(cleanup);

describe("the pipeline", () => {
  it("what changed: a failed read offers Try again, which reads it again (2026-12-24 sweep)", async () => {
    let changeReads = 0;
    fetchMock.mockImplementation(async (url: string) => {
      if (String(url).includes("/prospects/changes")) {
        changeReads += 1;
        return { ok: false, json: async () => ({}) };
      }
      if (String(url).includes("/api/coach/remote/prospects")) return { ok: true, json: async () => MINE };
      return { ok: true, json: async () => ({}) };
    });
    render(<RemotePipeline />);
    await screen.findByText("Pat Prospect");
    fireEvent.click(screen.getByRole("button", { name: "Forecast" }));
    const line = await screen.findByText(/Couldn.t load the changes/);
    fireEvent.click(within(line.closest('[role="alert"]') as HTMLElement).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(changeReads).toBe(2));
  });

  it("shows stage totals and the open prospects", async () => {
    respond({ "/api/coach/remote/prospects": MINE });
    render(<RemotePipeline />);
    expect(await screen.findByText("Pat Prospect")).toBeTruthy();
    expect(screen.queryByText("Won Co")).toBeNull();
    expect(screen.getAllByText(/1 prospect\b/).length).toBe(2);
  });

  it("the Closed Won tab lists the won deals", async () => {
    respond({ "/api/coach/remote/prospects": MINE });
    render(<RemotePipeline />);
    await screen.findByText("Pat Prospect");
    fireEvent.click(screen.getByRole("tab", { name: /closed won/i }));
    expect(screen.getByText("Won Co")).toBeTruthy();
    expect(screen.queryByText("Pat Prospect")).toBeNull();
  });

  it("a failed read says so, with no totals", async () => {
    respond({ "/api/coach/remote/prospects": "FAIL" });
    render(<RemotePipeline />);
    expect(await screen.findByText(/couldn.t load the pipeline/i)).toBeTruthy();
    expect(screen.queryByText(/\d+ prospects?\b/)).toBeNull();
  });

  it("switching to someone else's pipeline that fails does not keep showing the previous totals", async () => {
    roles.manager = true;
    respond({ "repId=rep-2": "FAIL", "/api/coach/remote/prospects": MINE, "/api/team": { members: [{ id: "rep-2", full_name: "Sam Rep" }] } });
    render(<RemotePipeline />);
    await screen.findByText("Pat Prospect");
    await screen.findByRole("option", { name: "Sam Rep" });
    fireEvent.change(screen.getByLabelText(/whose pipeline/i), { target: { value: "rep-2" } });
    expect(await screen.findByText(/couldn.t load the pipeline/i)).toBeTruthy();
    await waitFor(() => expect(screen.queryByText(/1 prospect\b/)).toBeNull());
  });

  it("a refresh that fails after adding a deal keeps the pipeline on screen and says it may be out of date", async () => {
    let reads = 0;
    fetchMock.mockImplementation(async (url: string, init?: { method?: string }) => {
      if (String(url) === "/api/coach/remote/prospects" && init?.method === "POST") return { ok: true, json: async () => ({}) };
      if (String(url).includes("/api/coach/remote/prospects")) {
        reads += 1;
        return reads === 1 ? { ok: true, json: async () => MINE } : { ok: false, json: async () => ({}) };
      }
      return { ok: true, json: async () => ({}) };
    });
    render(<RemotePipeline />);
    await screen.findByText("Pat Prospect");
    fireEvent.click(screen.getByRole("button", { name: /New prospect/ }));
    fireEvent.change(screen.getByLabelText("Prospect name"), { target: { value: "Acme" } });
    fireEvent.click(screen.getByRole("button", { name: "Add to pipeline" }));
    expect(await screen.findByText(/The last refresh of the pipeline did not finish/)).toBeTruthy();
    expect(screen.getByText("Pat Prospect")).toBeTruthy();
    expect(screen.queryByText(/couldn.t load the pipeline/i)).toBeNull();
  });

  it("Forecast shows open deals by expected close month, with past-due apart and undated counted (0320)", async () => {
    const day = (offset: number) => {
      const d = new Date();
      d.setDate(d.getDate() + offset);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    };
    const late = { ...P("p3", "Late Co", "open", 400), closeDate: day(-3) };
    const soon = { ...P("p4", "Soon Co", "open", 2000), closeDate: day(40) };
    respond({ "/api/coach/remote/prospects": { ...MINE, prospects: [...MINE.prospects, late, soon] } });
    render(<RemotePipeline />);
    await screen.findByText("Pat Prospect");
    fireEvent.click(screen.getByRole("button", { name: "Forecast" }));
    const table = await screen.findByRole("region", { name: "By expected close month" });
    expect(table.textContent).toContain("Past due");
    expect(table.textContent).toContain("$400");
    expect(table.textContent).toContain("$2,000");
    expect(table.textContent).toContain("1 open deal has no expected close date ($1,500)");
    fireEvent.click(screen.getByRole("button", { name: "Quarters" }));
    expect(table.textContent).toMatch(/Q[1-4] 20\d\d/);
    expect(table.textContent).toContain("Past due");
  });

  it("win/loss is on Forecast for managers only (founder picker 2026-12-12)", async () => {
    const closed = [P("p2", "Won Co", "won", 900), P("p8", "Lost Co", "lost", 300)];
    respond({ "/api/coach/remote/prospects": { ...MINE, prospects: [...MINE.prospects, closed[1]!] } });
    render(<RemotePipeline />);
    await screen.findByText("Pat Prospect");
    fireEvent.click(screen.getByRole("button", { name: "Forecast" }));
    await screen.findByRole("region", { name: "By expected close month" });
    expect(screen.queryByText(/Win and loss by how deals ran/)).toBeNull();
    cleanup();
    roles.manager = true;
    render(<RemotePipeline />);
    await screen.findByText("Pat Prospect");
    fireEvent.click(screen.getByRole("button", { name: "Forecast" }));
    expect(await screen.findByText(/Win and loss by how deals ran · 1 won, 1 lost/)).toBeTruthy();
  });

  it("what-if: moving a deal's date changes the months on screen and sends nothing", async () => {
    const day = (offset: number) => {
      const d = new Date();
      d.setDate(d.getDate() + offset);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    };
    const soon = { ...P("p4", "Soon Co", "open", 2000), closeDate: day(5) };
    respond({ "/api/coach/remote/prospects": { ...MINE, prospects: [soon] } });
    render(<RemotePipeline />);
    await screen.findByText("Soon Co");
    fireEvent.click(screen.getByRole("button", { name: "Forecast" }));
    const table = await screen.findByRole("region", { name: "By expected close month" });
    const before = table.querySelectorAll("tbody tr").length;
    fireEvent.click(screen.getByRole("button", { name: /What if\?/ }));
    expect(screen.getByText(/nothing is saved/)).toBeTruthy();
    const posts = () => fetchMock.mock.calls.filter(([, init]) => (init as { method?: string } | undefined)?.method === "POST").length;
    const sent = posts();
    fireEvent.change(screen.getByLabelText("What-if close date for Soon Co"), { target: { value: day(-30) } });
    expect(table.textContent).toContain("Past due");
    expect(table.querySelectorAll("tbody tr").length).toBe(before); // moved from its month into Past due
    expect(posts()).toBe(sent);
    fireEvent.click(screen.getByRole("button", { name: "Back to the real dates" }));
    expect(table.textContent).not.toContain("Past due");
  });

  it("stage names already in use are offered in one spelling each (so stage practice tags match)", async () => {
    const a = { ...P("p1", "Pat Prospect", "open", 1500), stageLabel: "Demo" };
    const b = { ...P("p5", "Bea", "open", 100), stageLabel: "demo " };
    const c = { ...P("p6", "Cal", "open", 100), stageLabel: "Proposal" };
    const d = { ...P("p7", "Dee", "open", 100), stageLabel: "Demo" };
    respond({ "/api/coach/remote/prospects": { ...MINE, prospects: [a, b, c, d] } }); // "Demo" twice beats "demo " once
    const { container } = render(<RemotePipeline />);
    await screen.findByText("Pat Prospect");
    const opts = [...container.querySelectorAll("datalist#stage-names-in-use option")].map((o) => o.getAttribute("value"));
    expect(opts).toEqual(["Demo", "Proposal"]);
  });

  it("Forecast lists what changed this week, from the pipeline's history; a click opens the prospect", async () => {
    respond({
      "/api/coach/remote/prospects/changes": {
        summary: { new: 0, newValue: 0, won: 1, wonValue: 900, lost: 0, lostValue: 0, moved: 1, slipped: 0 },
        trend: [{ at: "2026-11-09T00:00:00Z", open: 1, value: 500, unpriced: 0 }, { at: "2026-11-16T00:00:00Z", open: 1, value: 1500, unpriced: 0 }],
        changes: [
          { kind: "won", prospectId: "p2", at: new Date().toISOString(), amount: 900, name: "Won Co" },
          { kind: "stage", prospectId: "p1", at: new Date().toISOString(), from: "Discovery", to: "Demo", name: "Pat Prospect" },
        ],
      },
      "/api/coach/remote/prospects": MINE,
    });
    render(<RemotePipeline />);
    await screen.findByText("Pat Prospect");
    fireEvent.click(screen.getByRole("button", { name: "Forecast" }));
    const card = await screen.findByRole("region", { name: "Pipeline changes" });
    await waitFor(() => expect(card.textContent).toContain("Discovery → Demo"));
    expect(card.textContent).toContain("1 won ($900)");
    expect(screen.getByRole("region", { name: "Open deals by stage" }).textContent).toContain("No stage");
    const asked = fetchMock.mock.calls.map(([u]) => String(u)).find((u) => u.includes("/prospects/changes"))!;
    expect(asked).toMatch(/from=.*&to=.*&weeks=8/);
    expect(card.textContent).toMatch(/Open pipeline over 8 weeks: \$500 → \$1,500/);
  });
  it("C-FCST-15: the changes card splits each week's open value by forecast category", async () => {
    const wk = (at: string, o: Record<string, number>) => ({ at, commit: 0, best_case: 0, pipeline: 0, omitted: 0, none: 0, ...o });
    respond({
      "/api/coach/remote/prospects/changes": {
        summary: { new: 0, newValue: 0, won: 0, wonValue: 0, lost: 0, lostValue: 0, moved: 0, slipped: 0 },
        changes: [],
        trend: [{ at: "2026-11-16T00:00:00Z", open: 1, value: 1000, unpriced: 0 }, { at: "2026-11-23T00:00:00Z", open: 2, value: 3000, unpriced: 0 }],
        trendByCategory: [wk("2026-11-16T00:00:00Z", { pipeline: 1000 }), wk("2026-11-23T00:00:00Z", { commit: 2000, none: 1000 })],
      },
      "/api/coach/remote/prospects": MINE,
    });
    render(<RemotePipeline />);
    await screen.findByText("Pat Prospect");
    fireEvent.click(screen.getByRole("button", { name: "Forecast" }));
    const bars = await screen.findByRole("list", { name: "Open value by forecast category by week" });
    const labels = within(bars).getAllByRole("listitem").map((li) => li.getAttribute("aria-label"));
    expect(labels[0]).toMatch(/Pipeline \$1,000/);
    expect(labels[1]).toMatch(/Commit \$2,000, No category \$1,000/);
    const legend = screen.getByRole("list", { name: "Forecast categories this week" });
    expect(legend.textContent).toContain("Commit $2,000");
    expect(legend.textContent).toContain("Best case $0");
  });
  it("C-DASH-21: the changes card shows pipeline created week by week; no deal added shows nothing", async () => {
    respond({
      "/api/coach/remote/prospects/changes": {
        summary: { new: 0, newValue: 0, won: 0, wonValue: 0, lost: 0, lostValue: 0, moved: 0, slipped: 0 },
        changes: [],
        trend: [{ at: "2026-11-16T00:00:00Z", open: 1, value: 1000, unpriced: 0 }, { at: "2026-11-23T00:00:00Z", open: 2, value: 3000, unpriced: 0 }],
        created: [{ at: "2026-11-16T00:00:00Z", created: 1, value: 1000, unpriced: 0 }, { at: "2026-11-23T00:00:00Z", created: 2, value: 2000, unpriced: 1 }],
      },
      "/api/coach/remote/prospects": MINE,
    });
    render(<RemotePipeline />);
    await screen.findByText("Pat Prospect");
    fireEvent.click(screen.getByRole("button", { name: "Forecast" }));
    const bars = await screen.findByRole("list", { name: "Pipeline created by week" });
    const labels = within(bars).getAllByRole("listitem").map((li) => li.getAttribute("aria-label"));
    expect(labels[1]).toMatch(/2 added, \$2,000, 1 with no amount/);
    expect(screen.getByText(/Pipeline created, week by week: 3 deals, \$3,000 over 2 weeks/)).toBeTruthy();
  });
  it("C-FCST-14: the changes card draws the week's value waterfall, each step with its amount in words", async () => {
    respond({
      "/api/coach/remote/prospects/changes": {
        summary: { new: 1, newValue: 3000, won: 1, wonValue: 10000, lost: 0, lostValue: 0, moved: 0, slipped: 0 },
        changes: [{ kind: "won", prospectId: "p2", at: new Date().toISOString(), amount: 10000, name: "Won Co" }],
        waterfall: { start: 24000, added: 10000, won: 10000, lost: 4000, increased: 3000, decreased: 2000, end: 21000, inAndOut: 1 },
      },
      "/api/coach/remote/prospects": MINE,
    });
    render(<RemotePipeline />);
    await screen.findByText("Pat Prospect");
    fireEvent.click(screen.getByRole("button", { name: "Forecast" }));
    const fall = await screen.findByRole("list", { name: "Open pipeline waterfall" });
    const rows = within(fall).getAllByRole("listitem").map((li) => li.textContent);
    expect(rows[0]).toMatch(/Open at the start of the week\$24,000/);
    expect(rows[2]).toMatch(/Won−\$10,000/);
    expect(rows[4]).toMatch(/Amounts raised\+\$3,000/);
    expect(rows[6]).toMatch(/Open now\$21,000/);
    expect(rows[7]).toMatch(/1 deal was opened and closed inside the week/);
  });
  // Founder edits 2026-12-01 ("SOURCES SECTION — Take this section out"): the Sources view and its win/loss breakdown
  // are off the pipeline; the calculations keep their own tests (winLoss.test.ts) for when they come back.
});


describe("the Board's tiles (Macro Mode Off edits, review 2026-12-01)", () => {
  it("'All' on the board lights no tile; clicking Open then applies Open again", async () => {
    respond({ "/api/coach/remote/prospects": MINE });
    render(<RemotePipeline />);
    await screen.findByText("Pat Prospect");
    const openTile = () => screen.getByRole("tab", { name: /^open/i });
    expect(openTile().getAttribute("aria-selected")).toBe("true");
    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "" } });
    expect(openTile().getAttribute("aria-selected")).toBe("false");
    expect(screen.getByText("Won Co")).toBeTruthy(); // every status shows
    fireEvent.click(openTile());
    expect(openTile().getAttribute("aria-selected")).toBe("true");
    expect(screen.queryByText("Won Co")).toBeNull();
  });
});
