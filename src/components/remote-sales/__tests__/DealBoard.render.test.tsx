// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { DealBoard } from "../DealBoard";

/** Pipeline → Board (revenue Phase 2): groups in the company's stage order, counts unpriced deals apart, filters by risk. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const T = "2026-11-27";
const deal = (o: Record<string, unknown>) => ({
  id: "d", repId: "r", name: "Deal", status: "open" as const, stageLabel: null, amount: 100, closeDate: null, nextCallDate: "2026-11-30",
  lastCallAt: "2026-11-25T10:00:00Z", createdAt: "2026-11-01T00:00:00Z", nextTodo: null, ...o,
});

describe("DealBoard", () => {
  it("groups by the company's stages, totals each, and counts a deal with no amount apart", () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ views: [] }))));
    render(
      <DealBoard
        deals={[deal({ id: "a", name: "Alpha", stageLabel: "Demo", amount: 500 }), deal({ id: "b", name: "Beta", stageLabel: "Demo", amount: null }), deal({ id: "c", name: "Gamma", stageLabel: "Discovery", amount: 300 })]}
        stages={[{ name: "Discovery", kind: "open" }, { name: "Demo", kind: "open" }]}
        canEditStages={false} onStagesSaved={() => {}} onOpen={() => {}} repName={null} today={T}
      />,
    );
    const heads = screen.getAllByRole("columnheader").map((h) => h.textContent ?? "").filter((t) => /Discovery|Demo/.test(t));
    expect(heads[0]).toMatch(/^Discovery/);
    expect(heads[1]).toMatch(/^Demo.*2 · 500.*1 unpriced/);
    expect(screen.getByText(/1 with no amount \(not counted\)/)).toBeTruthy();
  });
  it("a saved view on a stage no deal or list has any more shows that stage in the picker, not \"Any stage\"", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ views: [{ name: "Old", filters: { status: "open", stage: "Ghost" } }] }))));
    render(
      <DealBoard
        deals={[deal({ id: "a", name: "Alpha", stageLabel: "Demo" })]}
        stages={[{ name: "Demo", kind: "open" }]}
        canEditStages={false} onStagesSaved={() => {}} onOpen={() => {}} repName={null} today={T}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Old" }));
    expect((screen.getByLabelText("Stage") as HTMLSelectElement).value).toBe("Ghost");
    expect(screen.queryByText("Alpha")).toBeNull();
  });
  it("forecast category (C-DEAL-10): a column, a filter (incl. no category), a roll-up line and a ready-made view", () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ views: [] }))));
    render(
      <DealBoard
        deals={[
          deal({ id: "a", name: "Alpha", amount: 500, forecastCategory: "commit", closeDate: "2026-12-10" }),
          deal({ id: "b", name: "Beta", amount: 200, forecastCategory: "best_case" }),
          deal({ id: "c", name: "Gamma", amount: 300 }),
          deal({ id: "d", name: "Delta", amount: 900, forecastCategory: "commit", closeDate: "2027-02-01" }),
        ]}
        stages={null} canEditStages={false} onStagesSaved={() => {}} onOpen={() => {}} repName={null} today={T}
      />,
    );
    expect(screen.getByRole("columnheader", { name: "Forecast" })).toBeTruthy();
    expect(screen.getByLabelText("Open deals by forecast category").textContent).toBe("Commit 2 (1,400) · Best case 1 (200) · No category 1 (300)");
    fireEvent.change(screen.getByLabelText("Forecast category"), { target: { value: "commit" } });
    expect(screen.getByText("Alpha")).toBeTruthy();
    expect(screen.queryByText("Beta")).toBeNull();
    fireEvent.change(screen.getByLabelText("Forecast category"), { target: { value: "(none)" } });
    expect(screen.getByText("Gamma")).toBeTruthy();
    expect(screen.queryByText("Alpha")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Commit this quarter" }));
    expect(screen.getByText("Alpha")).toBeTruthy();
    expect(screen.queryByText("Delta")).toBeNull();
  });
  it("a company's own categories (0462): names on the column and roll-up; an entry filters its deals, its base filters all of that base", () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ views: [] }))));
    const cats = [
      { id: "commit", name: "Commit", maps_to: "commit" as const },
      { id: "must_win", name: "Must win", maps_to: "commit" as const },
      { id: "best_case", name: "Best case", maps_to: "best_case" as const },
    ];
    render(
      <DealBoard
        deals={[
          deal({ id: "a", name: "Alpha", amount: 500, forecastCategory: "commit", forecastLabel: "must_win" }),
          deal({ id: "b", name: "Beta", amount: 200, forecastCategory: "commit" }),
          deal({ id: "c", name: "Gamma", amount: 300, forecastCategory: "commit", forecastLabel: "removed_one" }),
        ]}
        stages={null} categories={cats} canEditStages={false} onStagesSaved={() => {}} onOpen={() => {}} repName={null} today={T}
      />,
    );
    expect(screen.getByLabelText("Open deals by forecast category").textContent).toBe("Commit 2 (500) · Must win 1 (500)");
    fireEvent.change(screen.getByLabelText("Forecast category"), { target: { value: "must_win" } });
    expect(screen.getByText("Alpha")).toBeTruthy();
    expect(screen.queryByText("Beta")).toBeNull();
    fireEvent.change(screen.getByLabelText("Forecast category"), { target: { value: "commit" } });
    expect(screen.getByText("Alpha")).toBeTruthy();
    expect(screen.getByText("Beta")).toBeTruthy();
    expect(screen.getByText("Gamma")).toBeTruthy();
  });
  it("a manager edits the categories: a new entry gets an id from its name, the bases keep theirs and can't change base", async () => {
    const posts: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (init?.method === "POST" && String(u).includes("deal-categories")) return (posts.push(JSON.parse(String(init.body))), new Response(JSON.stringify({ ok: true })));
      return new Response(JSON.stringify({ views: [] }));
    }));
    render(<DealBoard deals={[deal({ id: "a" })]} stages={null} canEditStages onStagesSaved={() => {}} onOpen={() => {}} repName={null} today={T} />);
    fireEvent.click(screen.getByRole("button", { name: "Forecast categories" }));
    expect((screen.getByLabelText("Category 1 counts as") as HTMLSelectElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Category 3 name"), { target: { value: "Upside" } });
    fireEvent.click(screen.getByRole("button", { name: "Add a category" }));
    fireEvent.change(screen.getByLabelText("Category 5 name"), { target: { value: "Must win!" } });
    fireEvent.change(screen.getByLabelText("Category 5 counts as"), { target: { value: "commit" } });
    fireEvent.click(screen.getByRole("button", { name: "Save categories" }));
    await vi.waitFor(() => expect(posts.length).toBe(1));
    expect(posts[0]).toEqual({ categories: [
      { id: "commit", name: "Commit", maps_to: "commit" }, { id: "best_case", name: "Best case", maps_to: "best_case" },
      { id: "pipeline", name: "Upside", maps_to: "pipeline" }, { id: "omitted", name: "Omitted", maps_to: "omitted" },
      { id: "must_win", name: "Must win!", maps_to: "commit" },
    ] });
  });
  it("the risk filter keeps only at-risk deals", () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ views: [] }))));
    render(
      <DealBoard
        deals={[deal({ id: "a", name: "Healthy" }), deal({ id: "b", name: "Slipping", nextCallDate: null, lastCallAt: null, createdAt: "2026-10-01T00:00:00Z" })]}
        stages={null} canEditStages={false} onStagesSaved={() => {}} onOpen={() => {}} repName={null} today={T}
      />,
    );
    fireEvent.change(screen.getByLabelText("Risk"), { target: { value: "at_risk" } });
    expect(screen.getByText("Slipping")).toBeTruthy();
    expect(screen.queryByText("Healthy")).toBeNull();
  });
  it("judges a booked call in the company's zone, not the viewer's (review 2026-12-20)", () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ views: [] }))));
    // Booked for Dec 20; the call was at 01:00 on Dec 20 in the company's zone (UTC+14), still Dec 19 in UTC.
    const d = deal({ id: "a", name: "Kept", nextCallDate: "2026-12-20", lastCallAt: "2026-12-19T11:00:00Z", createdAt: "2026-12-01T00:00:00Z" });
    const board = (zone: string) => (
      <DealBoard deals={[d]} stages={null} canEditStages={false} onStagesSaved={() => {}} onOpen={() => {}} repName={null} today="2026-12-21" timeZone={zone} />
    );
    const { rerender } = render(board("UTC"));
    fireEvent.change(screen.getByLabelText("Risk"), { target: { value: "watch" } });
    expect(screen.getByText("Kept")).toBeTruthy(); // in UTC the call was the day before: a missed booking
    rerender(board("Pacific/Kiritimati"));
    expect(screen.queryByText("Kept")).toBeNull(); // in the company's zone it was on the day
  });
  it("the amount range keeps deals in it (commas allowed), leaves out unpriced ones, and ignores non-digits", () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ views: [] }))));
    render(
      <DealBoard
        deals={[deal({ id: "a", name: "Small", amount: 500 }), deal({ id: "b", name: "Large", amount: 25_000 }), deal({ id: "c", name: "Unpriced", amount: null })]}
        stages={null} canEditStages={false} onStagesSaved={() => {}} onOpen={() => {}} repName={null} today={T}
      />,
    );
    fireEvent.change(screen.getByLabelText("Amount at least"), { target: { value: "10,000" } });
    expect(screen.getByText("Large")).toBeTruthy();
    expect(screen.queryByText("Small")).toBeNull();
    expect(screen.queryByText("Unpriced")).toBeNull();
    fireEvent.change(screen.getByLabelText("Amount at least"), { target: { value: "10k" } });
    expect((screen.getByLabelText("Amount at least") as HTMLInputElement).value).toBe("10000");
    fireEvent.change(screen.getByLabelText("Amount at least"), { target: { value: "" } });
    expect(screen.getByText("Small")).toBeTruthy();
    expect(screen.getByText("Unpriced")).toBeTruthy();
  });
  it("R15b: Columns hides a column's header and cells; Clear and a ready-made view keep it hidden; Save view keeps the columns", async () => {
    const posts: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") posts.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ views: [] }));
    }));
    render(
      <DealBoard
        deals={[deal({ id: "a", name: "Alpha", nextTodo: { title: "Send pricing", due: null } })]}
        stages={null} canEditStages={false} onStagesSaved={() => {}} onOpen={() => {}} repName={null} today={T}
      />,
    );
    const heads = () => screen.getAllByRole("columnheader").map((h) => h.textContent);
    expect(heads()).toContain("To do");
    expect(screen.getByText("Send pricing")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Columns" }));
    fireEvent.click(screen.getByLabelText("To do"));
    expect(heads()).not.toContain("To do");
    expect(screen.queryByText("Send pricing")).toBeNull();
    expect(screen.getByRole("button", { name: "Columns (1 hidden)" })).toBeTruthy();
    // The group header still spans every shown column.
    // The group header spans the deal column plus the 8 still shown.
    expect(screen.getAllByRole("columnheader").find((h) => h.getAttribute("colspan"))?.getAttribute("colspan")).toBe("9");
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(heads()).not.toContain("To do");
    fireEvent.click(screen.getAllByRole("button", { pressed: false }).find((b) => b.closest("[aria-label='Ready-made views']"))!);
    expect(screen.getByRole("button", { name: "Columns (1 hidden)" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(heads()).not.toContain("To do");
    fireEvent.change(screen.getByLabelText("View name"), { target: { value: "Lean" } });
    fireEvent.click(screen.getByRole("button", { name: "Save view" }));
    await vi.waitFor(() => expect(posts.length).toBe(1));
    expect(posts[0]).toMatchObject({ name: "Lean", filters: { hide: ["todo"] } });
    fireEvent.click(screen.getByLabelText("To do"));
    expect(heads()).toContain("To do");
    expect(screen.getByRole("button", { name: "Columns" })).toBeTruthy();
  });
  // 0446: renaming a stage sends its id back, so its deals stay in it; a stage added in the editor goes without one.
  it("a renamed stage is saved with its id; a new stage is saved without one", async () => {
    const calls: Array<{ url: string; body: string | undefined }> = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url: String(url), body: init?.body as string | undefined });
      return new Response(JSON.stringify({ views: [], ok: true }));
    }));
    render(
      <DealBoard
        deals={[]} stages={[{ id: "name:discovery", name: "Discovery", kind: "open" }]}
        canEditStages onStagesSaved={() => {}} onOpen={() => {}} repName={null} today={T}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Stages/ }));
    fireEvent.change(screen.getByLabelText("Stage 1 name"), { target: { value: "Qualify" } });
    fireEvent.click(screen.getByRole("button", { name: /Add a stage/ }));
    fireEvent.change(screen.getByLabelText("Stage 2 name"), { target: { value: "Demo" } });
    fireEvent.click(screen.getByRole("button", { name: "Save stages" }));
    await new Promise((r) => setTimeout(r, 0));
    const save = calls.find((c) => c.url.includes("deal-stages"));
    expect(JSON.parse(save!.body!)).toEqual({ stages: [{ name: "Qualify", kind: "open", id: "name:discovery" }, { name: "Demo", kind: "open" }] });
  });
});

describe("DealBoard sort (C-DEAL-03)", () => {
  it("orders deals inside each stage by the chosen sort; List order puts them back", () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ views: [] }))));
    render(
      <DealBoard
        deals={[deal({ id: "a", name: "Alpha", stageLabel: "Demo", amount: 100 }), deal({ id: "b", name: "Beta", stageLabel: "Demo", amount: null }), deal({ id: "c", name: "Gamma", stageLabel: "Demo", amount: 900 })]}
        stages={[{ name: "Demo", kind: "open" }]}
        canEditStages={false} onStagesSaved={() => {}} onOpen={() => {}} repName={null} today={T}
      />,
    );
    const order = () => screen.getAllByRole("button").map((b) => b.textContent ?? "").filter((t) => /^(Alpha|Beta|Gamma)/.test(t)).map((t) => t.slice(0, 5));
    expect(order()).toEqual(["Alpha", "Beta", "Gamma"]);
    fireEvent.change(screen.getByLabelText("Sort deals"), { target: { value: "amount" } });
    expect(order()).toEqual(["Gamma", "Alpha", "Beta"]);
    fireEvent.change(screen.getByLabelText("Sort deals"), { target: { value: "" } });
    expect(order()).toEqual(["Alpha", "Beta", "Gamma"]);
  });
});
