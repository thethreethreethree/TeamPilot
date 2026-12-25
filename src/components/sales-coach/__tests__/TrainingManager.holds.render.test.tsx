// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within, waitFor, act } from "@testing-library/react";
import { TrainingManager } from "../TrainingManager";

/**
 * Sweep 2026-12-25: an assignment, a retire or a stage tag whose answer was lost was not held, so pressing it again sent
 * it twice; a scenario held after a lost answer could only be released by changing its words. Each write is now held
 * until a read settles it: shown done, "again anyway" when a read that worked does not show it, or off while training
 * cannot be read. Also review round 42 survivors T1-T6.
 */
const json = (body: unknown, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const LANDED = "The server did not answer, but training read again shows the change went through.";
const ABSENT = "The server did not answer, and training read again does not show the change, so it probably did not go through. You can do it again anyway.";
const FAILED = /^The server did not answer, so the change may have gone through, and training could not be read again\. It waits until Try again reads training, so it is not done twice\./;
const sc = (id: string, title: string, retired: string | null = null) => ({ id, title, persona: "", situation: "", focus: "f", channel: "phone", difficulty: "easy", length_min: 5, pass_score: null, source_session_id: null, retired_at: retired });
const asg = (id: string, scenarioId: string, repId: string, dueAt = "2026-12-30T23:59:00.000Z") => ({ id, repId, repName: "Ann", dueAt, state: "due", best: null, scenario: { id: scenarioId, title: "T", pass_score: null } });

type Reply = "drop" | "fail" | unknown;
/** Each read after the first answers from `later` in turn (the last repeats); writes answer from `writes` in turn. */
function serve(o: { scenarios?: unknown[]; assignments?: unknown[]; tags?: unknown[]; later?: Array<{ scenarios?: unknown[]; assignments?: unknown[]; tags?: unknown[] } | "fail">; writes: Reply[] }) {
  const seen = { writes: 0, reads: 0, bodies: [] as unknown[] };
  const at = () => (seen.reads <= 1 ? null : o.later?.[Math.min(seen.reads - 2, (o.later?.length ?? 1) - 1)] ?? null);
  vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string; body?: string }) => {
    if (init?.method && init.method !== "GET") {
      const w = o.writes[Math.min(seen.writes, o.writes.length - 1)];
      seen.writes += 1;
      seen.bodies.push(JSON.parse(init.body ?? "null"));
      if (w === "drop") return Promise.reject(new TypeError("Failed to fetch"));
      if (w === "pending") return new Promise(() => {});
      if (typeof w === "function") return (w as () => Promise<unknown>)();
      return json(w ?? { ok: true });
    }
    if (url === "/api/coach/remote/scenarios") {
      seen.reads += 1;
      const l = at();
      if (l === "fail") return Promise.reject(new TypeError("Failed to fetch"));
      return json({ scenarios: (l && l.scenarios) ?? o.scenarios ?? [] });
    }
    const l = at();
    if (url === "/api/coach/remote/scenarios/stages") return json({ tags: (l && l !== "fail" && l.tags) ?? o.tags ?? [], stages: [] });
    if (url.startsWith("/api/coach/remote/scenarios")) return json({ tags: [], items: [] });
    if (url.startsWith("/api/coach/remote/assignments")) return json({ assignments: (l && l !== "fail" && l.assignments) ?? o.assignments ?? [] });
    if (url === "/api/coach/remote/assignable-reps") return json({ members: [{ id: "r1", full_name: "Ann" }] });
    if (url === "/api/coach/remote/rep-needs") return json({ reps: [] });
    return json({}, 500);
  }));
  return seen;
}
const btn = (name: string | RegExp) => screen.getByRole("button", { name }) as HTMLButtonElement;
async function openAssign() {
  render(<TrainingManager />);
  fireEvent.click(await screen.findByRole("button", { name: "Assign" }));
  fireEvent.click(await screen.findByRole("button", { name: "Ann" }));
  fireEvent.change(screen.getByLabelText("Due"), { target: { value: "2026-12-30" } });
}

describe("TrainingManager — a write whose answer was lost is held until a read settles it", () => {
  it("assign: a read that works and does not show it offers Assign again anyway, which sends once more", async () => {
    const seen = serve({ scenarios: [sc("s1", "One")], writes: ["drop", { assigned: 1 }] });
    await openAssign();
    fireEvent.click(btn("Assign to 1 rep"));
    expect((await screen.findByText(ABSENT)).closest("[role=alert]")).toBeTruthy();
    const again = btn("Assign to 1 rep again anyway");
    expect(again.disabled).toBe(false);
    fireEvent.click(again);
    await waitFor(() => expect(seen.writes).toBe(2));
    expect(await screen.findByText("Assigned.")).toBeTruthy();
  });

  it("assign: a read that shows every rep holding it says it went through and closes the picker", async () => {
    serve({ scenarios: [sc("s1", "One")], later: [{ assignments: [asg("a1", "s1", "r1")] }], writes: ["drop"] });
    await openAssign();
    fireEvent.click(btn("Assign to 1 rep"));
    expect((await screen.findByText(LANDED)).closest("[role=status]")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Assign to/ })).toBeNull();
  });

  it("assign: an assignment of another scenario does not count", async () => {
    serve({ scenarios: [sc("s1", "One")], later: [{ assignments: [asg("a1", "other", "r1")] }], writes: ["drop"] });
    await openAssign();
    fireEvent.click(btn("Assign to 1 rep"));
    expect(await screen.findByText(ABSENT)).toBeTruthy();
  });

  it("assign: a failed read holds the button off; a Try again that fails again says so and keeps it off (T1)", async () => {
    const seen = serve({ scenarios: [sc("s1", "One")], later: ["fail", "fail", { assignments: [] }], writes: ["drop"] });
    await openAssign();
    fireEvent.click(btn("Assign to 1 rep"));
    const line = (await screen.findByText(FAILED)).closest("[role=alert]") as HTMLElement;
    expect(btn("Assign to 1 rep").disabled).toBe(true);
    fireEvent.click(btn("Assign to 1 rep"));
    expect(seen.writes).toBe(1);
    // One Try again on screen, not the refresh line's as well (T3).
    expect(screen.getAllByRole("button", { name: "Try again" })).toHaveLength(1);
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect((screen.getByText(FAILED).closest("[role=alert]") as HTMLElement).textContent).toMatch(/It still did not load\./));
    expect(screen.queryByText(ABSENT)).toBeNull();
    expect(btn("Assign to 1 rep").disabled).toBe(true);
    fireEvent.click(within(screen.getByText(FAILED).closest("[role=alert]") as HTMLElement).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(ABSENT)).toBeTruthy();
    expect(btn("Assign to 1 rep again anyway").disabled).toBe(false);
  });

  it("a double click before the re-render sends one assignment", async () => {
    const seen = serve({ scenarios: [sc("s1", "One")], writes: ["pending"] });
    await openAssign();
    const b = btn("Assign to 1 rep");
    act(() => { b.click(); b.click(); });
    await waitFor(() => expect(seen.writes).toBe(1));
    await new Promise((r) => setTimeout(r, 30));
    expect(seen.writes).toBe(1);
  });

  it("retire: a failed read holds Retire; a later write's line is its own, and the refresh line's Try again settles the hold (T6)", async () => {
    const seen = serve({
      scenarios: [sc("s0", "Old one"), sc("s1", "Other one")],
      later: ["fail", "fail", { scenarios: [sc("s0", "Old one", "2026-12-25T00:00:00Z"), sc("s1", "Other one", "2026-12-25T00:00:00Z")] }],
      writes: ["drop", { ok: true }],
    });
    render(<TrainingManager />);
    await screen.findAllByText("Old one");
    const [first, second] = screen.getAllByRole("button", { name: "Retire" }) as [HTMLButtonElement, HTMLButtonElement];
    fireEvent.click(first);
    await screen.findByText(FAILED);
    expect((screen.getAllByRole("button", { name: "Retire" })[0] as HTMLButtonElement).disabled).toBe(true);
    expect(second.disabled).toBe(false);
    fireEvent.click(second);
    const done = await screen.findByText("Scenario retired.");
    expect(done.closest("[role=status]")).toBeTruthy();
    expect(done.closest("[role=alert]")).toBeNull();
    expect(seen.writes).toBe(2);
    // The lost retire is still held, and the refresh line says why.
    const refresh = (await screen.findByText(/A change whose answer was lost waits until training is read/)).closest("[role=alert]") as HTMLElement;
    expect((screen.getAllByRole("button", { name: "Retire" })[0] as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(refresh).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByText("Old one")).toBeNull());
    expect(screen.queryByText(/A change whose answer was lost/)).toBeNull();
  });

  it("stage: a read that works and does not show the tag keeps the stage typed and offers Add again anyway", async () => {
    const seen = serve({ scenarios: [sc("s1", "One")], writes: ["drop", { ok: true }] });
    render(<TrainingManager />);
    fireEvent.click(await screen.findByRole("button", { name: "+ Stage" }));
    fireEvent.change(screen.getByLabelText("Stage name"), { target: { value: "Demo" } });
    fireEvent.click(btn("Add"));
    expect(await screen.findByText(ABSENT)).toBeTruthy();
    expect((screen.getByLabelText("Stage name") as HTMLInputElement).value).toBe("Demo");
    fireEvent.click(btn("Add again anyway"));
    await waitFor(() => expect(seen.writes).toBe(2));
  });

  it("stage add: an answered add closes the box", async () => {
    serve({ scenarios: [sc("s1", "One")], writes: [{ ok: true }] });
    render(<TrainingManager />);
    fireEvent.click(await screen.findByRole("button", { name: "+ Stage" }));
    fireEvent.change(screen.getByLabelText("Stage name"), { target: { value: "Demo" } });
    fireEvent.click(btn("Add"));
    await screen.findByText("Reps at “Demo” can now start this.");
    expect(screen.queryByLabelText("Stage name")).toBeNull();
  });

  it("stage: a read showing the tag (in any case and spacing) says it went through", async () => {
    serve({ scenarios: [sc("s1", "One")], later: [{ tags: [{ scenarioId: "s1", label: "demo " }] }], writes: ["drop"] });
    render(<TrainingManager />);
    fireEvent.click(await screen.findByRole("button", { name: "+ Stage" }));
    fireEvent.change(screen.getByLabelText("Stage name"), { target: { value: "Demo" } });
    fireEvent.click(btn("Add"));
    expect(await screen.findByText(LANDED)).toBeTruthy();
  });

  it("due date: a read showing the new day says it went through", async () => {
    serve({ scenarios: [sc("s1", "One")], assignments: [asg("a1", "s1", "r1", "2026-12-30T23:59:00")], later: [{ assignments: [asg("a1", "s1", "r1", "2027-01-05T23:59:00")] }], writes: ["drop"] });
    render(<TrainingManager />);
    const input = (await screen.findByLabelText("Due date for Ann")) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "2027-01-05" } });
    fireEvent.blur(input);
    expect(await screen.findByText(LANDED)).toBeTruthy();
  });
});

describe("TrainingManager — Save scenario after a lost answer (round 42 T4, T5)", () => {
  it("a scenario already there with the same title is not this press (T5)", async () => {
    serve({ scenarios: [sc("s0", "New one")], writes: ["drop"] });
    render(<TrainingManager />);
    fireEvent.change(await screen.findByPlaceholderText("The price-shopper on the phone"), { target: { value: "New one" } });
    fireEvent.click(btn(/Save scenario/));
    expect(await screen.findByText(/so it was probably not saved\. Press Save scenario again anyway to save it\./)).toBeTruthy();
    expect((screen.getByPlaceholderText("The price-shopper on the phone") as HTMLInputElement).value).toBe("New one");
  });

  it("after Try again reads it and does not find it, the line is said once, not again under the button (T4)", async () => {
    serve({ scenarios: [], later: ["fail", { scenarios: [] }], writes: ["drop"] });
    render(<TrainingManager />);
    fireEvent.change(await screen.findByPlaceholderText("The price-shopper on the phone"), { target: { value: "New one" } });
    fireEvent.click(btn(/Save scenario/));
    const line = (await screen.findByText(/training could not be read again\. Save scenario waits until Try again reads it/)).closest("[role=alert]") as HTMLElement;
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/so it was probably not saved\. Press Save scenario again anyway to save it\./)).toBeTruthy();
    expect(screen.queryByText(/The scenarios read after this save did not show it/)).toBeNull();
    expect(btn("Save scenario again anyway").disabled).toBe(false);
  });
});

describe("TrainingManager — more held writes (sweep 2026-12-25)", () => {
  it("due date: a failed read holds it, so leaving the box again does not send the change a second time", async () => {
    const seen = serve({ scenarios: [sc("s1", "One")], assignments: [asg("a1", "s1", "r1", "2026-12-30T23:59:00")], later: ["fail"], writes: ["drop", { ok: true }] });
    render(<TrainingManager />);
    const input = (await screen.findByLabelText("Due date for Ann")) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "2027-01-05" } });
    fireEvent.blur(input);
    await screen.findByText(FAILED);
    fireEvent.blur(input);
    await new Promise((r) => setTimeout(r, 30));
    expect(seen.writes).toBe(1);
  });

  it("due date: a read still showing the old day says it probably did not go through", async () => {
    serve({ scenarios: [sc("s1", "One")], assignments: [asg("a1", "s1", "r1", "2026-12-30T23:59:00")], later: [{ assignments: [asg("a1", "s1", "r1", "2026-12-30T23:59:00")] }], writes: ["drop"] });
    render(<TrainingManager />);
    const input = (await screen.findByLabelText("Due date for Ann")) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "2027-01-05" } });
    fireEvent.blur(input);
    expect(await screen.findByText(ABSENT)).toBeTruthy();
    expect(screen.queryByText(LANDED)).toBeNull();
  });

  it("stage remove: a read still showing the tag offers Remove again anyway; one without it says it went through", async () => {
    const tag = { scenarioId: "s1", label: "Demo" };
    serve({ scenarios: [sc("s1", "One")], tags: [tag], later: [{ tags: [tag] }, { tags: [] }], writes: ["drop", "drop"] });
    render(<TrainingManager />);
    fireEvent.click(await screen.findByRole("button", { name: "Remove stage Demo" }));
    expect(await screen.findByText(ABSENT)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove stage Demo again anyway" }));
    expect(await screen.findByText(LANDED)).toBeTruthy();
  });

  it("retire: a read still showing it active offers Retire again anyway", async () => {
    const seen = serve({ scenarios: [sc("s1", "One")], writes: ["drop", { ok: true }] });
    render(<TrainingManager />);
    fireEvent.click(await screen.findByRole("button", { name: "Retire" }));
    expect(await screen.findByText(ABSENT)).toBeTruthy();
    fireEvent.click(btn("Retire again anyway"));
    await waitFor(() => expect(seen.writes).toBe(2));
  });

  it("stage add: a stage typed while the first was sending stays in the open box", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    serve({ scenarios: [sc("s1", "One")], writes: [() => gate.then(() => json({ ok: true }))] });
    render(<TrainingManager />);
    fireEvent.click(await screen.findByRole("button", { name: "+ Stage" }));
    fireEvent.change(screen.getByLabelText("Stage name"), { target: { value: "Demo" } });
    fireEvent.click(btn("Add"));
    fireEvent.change(screen.getByLabelText("Stage name"), { target: { value: "Closer" } });
    release();
    await screen.findByText("Reps at “Demo” can now start this.");
    expect((screen.getByLabelText("Stage name") as HTMLInputElement).value).toBe("Closer");
  });

  it("a held scenario that a later read shows was saved clears the form, even when another write did the reading", async () => {
    serve({
      scenarios: [sc("s0", "Old one")],
      later: ["fail", { scenarios: [sc("s0", "Old one", "2026-12-25T00:00:00Z"), sc("s9", "New one")] }],
      writes: ["drop", { ok: true }],
    });
    render(<TrainingManager />);
    const title = (await screen.findByPlaceholderText("The price-shopper on the phone")) as HTMLInputElement;
    fireEvent.change(title, { target: { value: "New one" } });
    fireEvent.click(btn(/Save scenario/));
    await screen.findByText(/training could not be read again\. Save scenario waits until Try again reads it/);
    expect(title.value).toBe("New one");
    fireEvent.click(btn("Retire"));
    await screen.findByText("Scenario retired.");
    await waitFor(() => expect((screen.getByPlaceholderText("The price-shopper on the phone") as HTMLInputElement).value).toBe(""));
  });
});
