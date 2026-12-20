// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { ForecastBoard } from "../ForecastBoard";

/** The forecast board (0376): rows, the team roll-up with how many submitted, and a failed read said as one. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const deals = [
  { repId: "me", status: "won" as const, amount: 1000, closedAt: "2026-11-02T10:00:00Z" },
  { repId: "r2", status: "open" as const, amount: 400, closeDate: "2026-12-10" },
];

describe("ForecastBoard", () => {
  it("shows each person, the team row and how many have submitted", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      period: "2026-Q4", viewerId: "me",
      submissions: [{ userId: "me", period: "2026-Q4", category: "commit", amount: 900, note: null, createdAt: "2026-11-20T00:00:00Z" }],
      targets: [{ userId: "me", period: "2026-Q4", amount: 2000 }],
    }))));
    render(<ForecastBoard deals={deals} people={["me", "r2"]} isManager nameOf={(id) => (id === "r2" ? "Sam" : null)} today="2026-11-27" />);
    expect((await screen.findAllByText("You")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Sam").length).toBeGreaterThan(0);
    expect(within(screen.getAllByRole("table")[0]!).getByText("Team")).toBeTruthy(); // the scenarios table names Team too
    expect(screen.getAllByText("1 of 2 submitted").length).toBeGreaterThan(0);
    expect(within(screen.getAllByRole("table")[0]!).getByText("50% of target")).toBeTruthy();
    // C-FCST-26: this quarter so far joins the attainment heat map — 1000 of 2000 is the 50–79% band; Sam has no target, so no band.
    const cell = screen.getByText("50%").closest("td")!;
    expect(cell.getAttribute("data-heat")).toBe("1");
    expect(cell.getAttribute("title")).toContain("50–79%");
    expect(within(cell.closest("table")!).getByText(/so far\)/)).toBeTruthy();
    // C-DASH-06: the quarter in review sits under the board, folded.
    expect(screen.getByText("Quarter in review — for leadership").closest("details")?.open).toBe(false);
    expect(document.querySelectorAll('td[data-heat="0"],td[data-heat="2"],td[data-heat="3"]').length).toBe(0);
  });
  it("a reply in the wrong shape is a failed read, not an empty board", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ prospects: [] }))));
    render(<ForecastBoard deals={deals} people={[]} isManager={false} nameOf={() => null} today="2026-11-27" />);
    expect(await screen.findByText(/Couldn.t load the forecast/)).toBeTruthy();
  });
  it("a failed read is announced and Try again reads again (2026-12-21)", async () => {
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      if (!String(u).startsWith("/api/coach/remote/forecast?")) return new Response(JSON.stringify({}));
      return ++n === 1 ? new Response("{}", { status: 500 }) : new Response(JSON.stringify({ period: "2026-Q4", viewerId: "me", submissions: [], targets: [] }));
    }));
    render(<ForecastBoard deals={deals} people={["me"]} isManager={false} nameOf={() => null} today="2026-11-27" />);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Couldn't load the forecast.");
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    expect((await screen.findAllByText("You")).length).toBeGreaterThan(0);
    expect(n).toBe(2);
  });
  it("opening a rep's submitted number shows the deals behind it and how it moved, with nothing to edit (F22.3, F22.6)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      period: "2026-Q4", viewerId: "me",
      submissions: [
        { userId: "r2", period: "2026-Q4", category: "commit", amount: 300, createdAt: "2026-11-10T00:00:00Z", deals: [{ id: "d1", amount: 300 }] },
        { userId: "r2", period: "2026-Q4", category: "commit", amount: 700, createdAt: "2026-11-20T00:00:00Z", deals: [{ id: "d2", amount: 400 }, { id: "dx", amount: 300 }] },
      ],
      targets: [],
    }))));
    const named = [{ id: "d1", name: "Acme", repId: "r2", status: "open" as const, amount: 300, closeDate: "2026-12-01" }, { id: "d2", name: "Globex", repId: "r2", status: "open" as const, amount: 400, closeDate: "2026-12-10" }];
    render(<ForecastBoard deals={named} people={["me", "r2"]} isManager nameOf={(id) => (id === "r2" ? "Sam" : null)} today="2026-11-27" />);
    fireEvent.click(await screen.findByRole("button", { name: /700/ }));
    expect(screen.getByText(/2 open deals behind it: Globex, 1 more/)).toBeTruthy();
    expect(screen.getByText(/up \$400; in: Globex, 1 more; out: Acme/)).toBeTruthy();
    expect(screen.queryByLabelText("Amount")).toBeNull();
  });
  it("0559: a number with more open deals than the snapshot holds says how many, and that the largest are listed (review 2026-12-20)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      period: "2026-Q4", viewerId: "me",
      submissions: [{ userId: "r2", period: "2026-Q4", category: "commit", amount: 700, createdAt: "2026-11-20T00:00:00Z", deals: [{ id: "d2", amount: 400 }, { id: "dx", amount: 300 }], dealsTotal: 612 }],
      targets: [],
    }))));
    const named = [{ id: "d2", name: "Globex", repId: "r2", status: "open" as const, amount: 400, closeDate: "2026-12-10" }];
    render(<ForecastBoard deals={named} people={["me", "r2"]} isManager nameOf={(id) => (id === "r2" ? "Sam" : null)} today="2026-11-27" />);
    fireEvent.click(await screen.findByRole("button", { name: /700/ }));
    expect(screen.getByText(/612 open deals behind it, the 2 largest listed: Globex, 1 more/)).toBeTruthy();
  });
  it("a manager sets the team's revenue target (0386); the team row shows progress to it", async () => {
    const posts: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        posts.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({ ok: true }));
      }
      return new Response(JSON.stringify({ period: "2026-Q4", viewerId: "me", submissions: [], targets: [{ userId: "me", period: "2026-Q4", amount: 4000, team: true }] }));
    }));
    render(<ForecastBoard deals={deals} people={["me", "r2"]} isManager nameOf={(id) => (id === "r2" ? "Sam" : null)} today="2026-11-27" />);
    expect(await screen.findByText("25% of team target")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /4,000/ }));
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "5000" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await new Promise((r) => setTimeout(r, 0));
    expect(posts[0]).toEqual({ kind: "target", period: "2026-Q4", userId: "me", amount: 5000, team: true });
  });
  it("pipeline coverage (C-FCST-16): open closing ÷ what's left to the target, per person and for the team; Omitted left out", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      period: "2026-Q4", viewerId: "me", submissions: [],
      targets: [{ userId: "me", period: "2026-Q4", amount: 2000 }, { userId: "r2", period: "2026-Q4", amount: 1000 }],
    }))));
    const ds = [
      ...deals,
      { id: "m1", repId: "me", status: "open" as const, amount: 2500, closeDate: "2026-12-20" },
      { id: "om", repId: "r2", status: "open" as const, amount: 9000, closeDate: "2026-12-20", forecastCategory: "omitted" },
    ];
    render(<ForecastBoard deals={ds} people={["me", "r2"]} isManager nameOf={(id) => (id === "r2" ? "Sam" : null)} today="2026-11-27" />);
    // Me: 2,500 open ÷ (2,000 − 1,000 won) = 2.5×. Sam: 400 ÷ 1,000 = 0.4× (the Omitted 9,000 isn't counted).
    expect(await screen.findByText("2.5× coverage")).toBeTruthy();
    expect(screen.getByText("0.4× coverage").getAttribute("title")).toMatch(/1 deal marked Omitted left out/);
    // Team: 2,900 open ÷ (3,000 − 1,000) = 1.45 → shown rounded down, never flattered.
    expect(screen.getByText("1.4× coverage")).toBeTruthy();
  });
  it("pipeline created (C-DASH-05): deals opened this quarter per person and for the team, whatever became of them", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ period: "2026-Q4", viewerId: "me", submissions: [], targets: [] }))));
    const ds = [
      { repId: "me", status: "won" as const, amount: 1000, closedAt: "2026-11-02T10:00:00Z", createdAt: "2026-10-05T00:00:00Z" },
      { repId: "r2", status: "lost" as const, amount: 300, createdAt: "2026-11-05T00:00:00Z" },
      { repId: "r2", status: "open" as const, amount: null, closeDate: "2027-02-01", createdAt: "2026-12-01T00:00:00Z" },
      { repId: "r2", status: "open" as const, amount: 700, closeDate: "2026-12-10", createdAt: "2026-08-01T00:00:00Z" },
    ];
    render(<ForecastBoard deals={ds} people={["me", "r2"]} isManager nameOf={(id) => (id === "r2" ? "Sam" : null)} today="2026-11-27" />);
    expect(await screen.findByText("$1,000 created (1 deal)")).toBeTruthy();
    expect(screen.getByText("$300 created (2 deals, 1 unpriced)")).toBeTruthy();
    expect(screen.getByText("$1,300 created (3 deals, 1 unpriced)")).toBeTruthy();
  });
  it("deals with warnings closing this quarter are flagged per person and for the team (C-FCST-19)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ period: "2026-Q4", viewerId: "me", submissions: [], targets: [] }))));
    const base = { status: "open" as const, amount: 100, closeDate: "2026-12-20", lastCallAt: "2026-11-25T10:00:00Z", createdAt: "2026-11-01T00:00:00Z", nextTodo: null };
    const ds = [
      { ...base, id: "ok", name: "Fine", repId: "me", nextCallDate: "2026-12-01" },
      { ...base, id: "w", name: "Slipping", repId: "me", nextCallDate: null },
      { ...base, id: "r", name: "Sinking", repId: "r2", nextCallDate: null, nextTodo: { due: "2026-11-01" } },
      { ...base, id: "later", name: "Next year", repId: "r2", nextCallDate: null, closeDate: "2027-02-01" },
    ];
    render(<ForecastBoard deals={ds} people={["me", "r2"]} isManager nameOf={(id) => (id === "r2" ? "Sam" : null)} today="2026-11-27" />);
    expect((await screen.findByText("1 watch")).getAttribute("title")).toBe("Watch: Slipping");
    expect(screen.getByText("1 at risk").getAttribute("title")).toBe("At risk: Sinking");
    expect(screen.getByText("1 at risk · 1 watch")).toBeTruthy();
  });
  it("with one rep picked (not the whole team), the team row shows no team target and offers none (review)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ period: "2026-Q4", viewerId: "me", submissions: [], targets: [{ userId: "me", period: "2026-Q4", amount: 4000, team: true }] }))));
    render(<ForecastBoard deals={deals} people={["r2"]} isManager nameOf={(id) => (id === "r2" ? "Sam" : null)} today="2026-11-27" teamView={false} />);
    await screen.findAllByText("Sam");
    expect(screen.queryByText(/of team target/)).toBeNull();
    expect(screen.queryByRole("button", { name: /Set team target|4,000/ })).toBeNull();
  });
  it("the due day (0391): read-only for most; an admin picks it and it's saved", async () => {
    const posts: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") return (posts.push(JSON.parse(String(init.body))), new Response(JSON.stringify({ ok: true })));
      return new Response(JSON.stringify({ period: "2026-Q4", viewerId: "me", submissions: [], targets: [], dueWeekday: 4, canSetDue: false }));
    }));
    render(<ForecastBoard deals={deals} people={["me"]} isManager={false} nameOf={() => null} today="2026-11-27" />);
    expect(await screen.findByText("Due every Thursday")).toBeTruthy();
    expect(screen.queryByLabelText("Forecast due day")).toBeNull();
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") return (posts.push(JSON.parse(String(init.body))), new Response(JSON.stringify({ ok: true })));
      return new Response(JSON.stringify({ period: "2026-Q4", viewerId: "me", submissions: [], targets: [], dueWeekday: 1, canSetDue: true }));
    }));
    render(<ForecastBoard deals={deals} people={["me"]} isManager nameOf={() => null} today="2026-11-27" />);
    fireEvent.change(await screen.findByLabelText("Forecast due day"), { target: { value: "5" } });
    await vi.waitFor(() => expect(posts).toEqual([{ kind: "due_day", weekday: 5 }]));
  });
  it("a due day that couldn't be read says so, not Monday", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ period: "2026-Q4", viewerId: "me", submissions: [], targets: [], dueWeekday: null, canSetDue: true }))));
    render(<ForecastBoard deals={deals} people={["me"]} isManager nameOf={() => null} today="2026-11-27" />);
    expect(await screen.findByText(/Couldn.t read the due day/)).toBeTruthy();
    expect(screen.queryByLabelText("Forecast due day")).toBeNull();
  });
  it("says how much Closed won a split credits to people not on the board (0394/0395)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ period: "2026-Q4", viewerId: "me", submissions: [], targets: [], dueWeekday: 1, canSetDue: false }))));
    const split = [{ repId: "me", status: "won" as const, amount: 1000, closedAt: "2026-11-02T10:00:00Z", split: [{ userId: "me", pct: 60 }, { userId: "elsewhere", pct: 40 }] }];
    render(<ForecastBoard deals={split} people={["me"]} isManager={false} nameOf={() => null} today="2026-11-27" />);
    expect(await screen.findByText(/of Closed won here is credited by deal splits to people not on this board/)).toBeTruthy();
  });
});

describe("ForecastBoard roll-up by region and product line (0463, C-FCST-05)", () => {
  it("switches from people to regions, with a Not set row and an All row; product line says when none is set", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ period: "2026-Q4", viewerId: "me", submissions: [], targets: [] }))));
    const rd = [
      { id: "d1", repId: "me", status: "won" as const, amount: 1000, closedAt: "2026-11-02T10:00:00Z", region: "EMEA" },
      { id: "d2", repId: "r2", status: "open" as const, amount: 400, closeDate: "2026-12-10", region: "emea", forecastCategory: "commit" },
      { id: "d3", repId: "r2", status: "open" as const, amount: 250, closeDate: "2026-12-10" },
    ];
    render(<ForecastBoard deals={rd} people={["me", "r2"]} isManager nameOf={() => "Sam"} today="2026-11-27" />);
    fireEvent.click(await screen.findByRole("button", { name: "Region" }));
    expect(screen.queryByText("Team")).toBeNull();
    expect(screen.getByRole("columnheader", { name: "Region" })).toBeTruthy();
    expect(screen.getByText("EMEA")).toBeTruthy();
    expect(screen.getByText("Not set")).toBeTruthy();
    expect(screen.getByText("All")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Product line" }));
    expect(screen.getByText(/No deal here has a product line yet/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Person" }));
    await screen.findAllByText("Team");
    expect(within(screen.getAllByRole("table")[0]!).getByText("Team")).toBeTruthy();
  });
  it("one picked rep's board is that rep alone: the viewer's own commit and target are not added (review 2026-12-15)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      period: "2026-Q4", viewerId: "me",
      submissions: [{ userId: "me", period: "2026-Q4", category: "commit", amount: 9000, createdAt: "2026-11-20T10:00:00Z" }],
      targets: [{ userId: "me", period: "2026-Q4", amount: 50000 }],
    }))));
    render(<ForecastBoard deals={deals.filter((d) => d.repId === "r2")} people={["r2"]} isManager nameOf={(id) => (id === "r2" ? "Sam" : null)} today="2026-11-27" teamView={false} />);
    await screen.findAllByText("Sam");
    expect(screen.queryByText("You")).toBeNull();
    expect(screen.queryByText("Team")).toBeNull();
    expect(screen.queryByText(/9,000/)).toBeNull();
    expect(screen.queryByText(/50,000/)).toBeNull();
  });
});
