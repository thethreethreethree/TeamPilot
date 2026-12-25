// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { RemoteCompetition } from "../RemoteCompetition";

/** Online Sales → Competition (founder revision 2026-12-13): your stats vs theirs, a prize, live results. */
const now = Date.now();
const live = {
  id: "c1", title: "December sprint", measure: "points", prize: "Team lunch", status: "live", oneOnOne: false, canCancel: false,
  startsAt: new Date(now - 86_400_000).toISOString(), endsAt: new Date(now + 3 * 86_400_000).toISOString(),
  sideA: { name: "Reds", reps: ["me", "r2"] }, sideB: { name: "Blues", reps: ["r3", "r4"] },
  results: { by: "total", leader: "b",
    a: { name: "Reds", reps: [{ repId: "me", value: 60 }, { repId: "r2", value: 20 }], total: 80, perRep: 40, score: 80 },
    b: { name: "Blues", reps: [{ repId: "r3", value: 70 }, { repId: "r4", value: 50 }], total: 120, perRep: 60, score: 120 } },
  capped: false, scoresHidden: false,
};
const NAMES = { me: "Me", r2: "Rae", r3: "Sam", r4: "Tia" };
const stub = (w: Record<string, unknown>, ok = true) => {
  const fn = vi.fn(async (_u: string, _i?: RequestInit) => ({ ok, json: async () => w }));
  vi.stubGlobal("fetch", fn);
  return fn;
};
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("Competition", () => {
  it("shows both sides, each rep's number, the prize and the time left", async () => {
    stub({ competitions: [live], isManager: false, names: NAMES, people: [], meId: "me" });
    render(<RemoteCompetition />);
    await screen.findByText("December sprint");
    expect(screen.getByText("Live")).toBeTruthy();
    expect(screen.getByText("Team lunch")).toBeTruthy();
    expect(screen.getByText("80")).toBeTruthy();
    expect(screen.getByText("120")).toBeTruthy();
    expect(screen.getByText("Sam")).toBeTruthy();
    expect(screen.getByText(/days left|h left/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "New competition" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
  });
  it("names the last day it runs, not the midnight after it", async () => {
    const dec = { ...live, startsAt: new Date(2026, 11, 1).toISOString(), endsAt: new Date(2026, 11, 32).toISOString() };
    stub({ competitions: [dec], isManager: false, names: NAMES, meId: "me" });
    render(<RemoteCompetition />);
    const fmt = (d: Date) => d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
    expect(await screen.findByText(new RegExp(`${fmt(new Date(2026, 11, 1))} – ${fmt(new Date(2026, 11, 31))}`))).toBeTruthy();
    expect(screen.queryByText(new RegExp(`– ${fmt(new Date(2027, 0, 1))}`))).toBeNull();
  });

  it("a 1-on-1 names the two reps", async () => {
    stub({ competitions: [{ ...live, oneOnOne: true, sideA: { name: "A", reps: ["me"] }, sideB: { name: "B", reps: ["r3"] },
      results: { ...live.results, a: { ...live.results.a, reps: [{ repId: "me", value: 60 }] }, b: { ...live.results.b, reps: [{ repId: "r3", value: 70 }] } } }], isManager: false, names: NAMES, people: [], meId: "me" });
    render(<RemoteCompetition />);
    await screen.findByText("Me");
    expect(screen.getByText("Sam")).toBeTruthy();
  });
  it("says results are hidden rather than showing zeros", async () => {
    stub({ competitions: [{ ...live, results: null, scoresHidden: true }], isManager: false, names: NAMES, people: [], meId: "me" });
    render(<RemoteCompetition />);
    expect(await screen.findByText(/set to managers only/)).toBeTruthy();
  });
  it("names the winner once it has ended", async () => {
    stub({ competitions: [{ ...live, status: "ended" }], isManager: false, names: NAMES, people: [], meId: "me" });
    render(<RemoteCompetition />);
    fireEvent.click(await screen.findByText(/Past competitions/));
    expect(screen.getByText("Blues won")).toBeTruthy();
  });
  it("a rep with none running is told their manager sets them up", async () => {
    stub({ competitions: [], isManager: false, names: {}, people: [], meId: "me" });
    render(<RemoteCompetition />);
    expect(await screen.findByText(/Your manager sets them up/)).toBeTruthy();
  });
  it("a failed load says so", async () => {
    stub({}, false);
    render(<RemoteCompetition />);
    expect((await screen.findByRole("alert")).textContent).toMatch(/couldn.t be loaded/);
  });
  it("a manager sets one up: picks sides per rep and posts them", async () => {
    const fn = stub({ competitions: [], isManager: true, names: {}, people: [{ id: "r2", name: "Rae" }, { id: "r3", name: "Sam" }], meId: "mgr" });
    render(<RemoteCompetition />);
    fireEvent.click(await screen.findByRole("button", { name: "New competition" }));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Duel" } });
    fireEvent.change(screen.getByLabelText("Prize (optional)"), { target: { value: "Coffee" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Side for Rae" }), { target: { value: "a" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Side for Sam" }), { target: { value: "b" } });
    fireEvent.click(screen.getByRole("button", { name: "Start competition" }));
    await waitFor(() => expect(fn.mock.calls.some(([, i]) => i?.method === "POST")).toBe(true));
    const sent = JSON.parse(String(fn.mock.calls.find(([, i]) => i?.method === "POST")![1]!.body));
    expect(sent).toMatchObject({ title: "Duel", prize: "Coffee", measure: "points", sideA: { reps: ["r2"] }, sideB: { reps: ["r3"] } });
    expect(Date.parse(sent.endsAt)).toBeGreaterThan(Date.parse(sent.startsAt));
  });
  it("shows the server's reason when setting one up is refused", async () => {
    const fn = vi.fn(async (_u: string, i?: RequestInit) => i?.method === "POST"
      ? { ok: false, status: 400, json: async () => ({ error: "Each side needs at least one rep." }), text: async () => JSON.stringify({ error: "Each side needs at least one rep." }) }
      : { ok: true, json: async () => ({ competitions: [], isManager: true, names: {}, people: [], meId: "mgr" }) });
    vi.stubGlobal("fetch", fn);
    render(<RemoteCompetition />);
    fireEvent.click(await screen.findByRole("button", { name: "New competition" }));
    fireEvent.click(screen.getByRole("button", { name: "Start competition" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Each side needs at least one rep.");
  });
  it("Cancel shows only where the server says this person may cancel", async () => {
    stub({ competitions: [{ ...live, canCancel: true }], isManager: true, names: NAMES, people: [], meId: "mgr" });
    render(<RemoteCompetition />);
    expect(await screen.findByRole("button", { name: "Cancel" })).toBeTruthy();
  });
});

describe("Competition — the new form's days are checked before anything is sent", () => {
  const open = async () => {
    const fn = stub({ competitions: [], isManager: true, names: {}, people: [], meId: "mgr" });
    render(<RemoteCompetition />);
    fireEvent.click(await screen.findByRole("button", { name: "New competition" }));
    return fn;
  };
  const posted = (fn: ReturnType<typeof stub>) => fn.mock.calls.some(([, i]) => i?.method === "POST");
  it("a cleared day says so and leaves the button usable, instead of sticking on Starting", async () => {
    const fn = await open();
    fireEvent.change(screen.getByLabelText("To (last day)"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Start competition" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Set a first and a last day.");
    expect(screen.getByRole("button", { name: "Start competition" })).toBeTruthy();
    expect(posted(fn)).toBe(false);
  });
  it("a last day before the first is said at once, the To picker starts at the first day, and nothing is sent", async () => {
    const fn = await open();
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-12-20" } });
    fireEvent.change(screen.getByLabelText("To (last day)"), { target: { value: "2026-12-18" } });
    expect((screen.getByLabelText("To (last day)") as HTMLInputElement).min).toBe("2026-12-20");
    expect(screen.getByRole("alert").textContent).toBe("The last day can't be before the first.");
    fireEvent.click(screen.getByRole("button", { name: "Start competition" }));
    await new Promise((r) => setTimeout(r, 0));
    expect(posted(fn)).toBe(false);
  });
});

describe("Competition — the new form pre-fills the viewer's own day", () => {
  it("a New York manager at 9pm on Dec 14 gets Dec 14 to Dec 21, not the UTC date", async () => {
    const tz = process.env.TZ;
    process.env.TZ = "America/New_York";
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-15T02:00:00Z"));
    try {
      stub({ competitions: [], isManager: true, names: {}, people: [], meId: "me" });
      render(<RemoteCompetition />);
      fireEvent.click(await screen.findByRole("button", { name: "New competition" }));
      const dates = document.querySelectorAll<HTMLInputElement>('input[type="date"]');
      expect(dates[0]!.value).toBe("2026-12-14");
      expect(dates[1]!.value).toBe("2026-12-21");
    } finally {
      process.env.TZ = tz;
    }
  });
});


describe("Competition: overlapping refreshes keep the newest (cross-exam round 9)", () => {
  it("an earlier refresh landing late changes nothing, whether it brings old results or a failure", async () => {
    const { act } = await import("@testing-library/react");
    const held: Array<(r: unknown) => void> = [];
    const plan: Array<"hold" | string> = ["December sprint", "hold", "January sprint", "hold", "February sprint"];
    let i = 0;
    const body = (title: string) => ({ ok: true, json: async () => ({ competitions: [{ ...live, title }], isManager: false, names: NAMES, people: [], meId: "me" }) });
    vi.stubGlobal("fetch", vi.fn(async () => {
      const step = plan[i++];
      if (step === "hold") return new Promise((res) => held.push(res));
      return body(step!);
    }));
    const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    const refresh = () => act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    render(<RemoteCompetition />);
    await screen.findByText("December sprint");
    await refresh(); // held
    await refresh(); // January lands
    await screen.findByText("January sprint");
    await settle();
    await act(async () => { held[0]!(body("Old sprint")); await new Promise((r) => setTimeout(r, 20)); });
    expect(screen.getByText("January sprint")).toBeTruthy();
    expect(screen.queryByText("Old sprint")).toBeNull();
    await refresh(); // held
    await refresh(); // February lands
    await screen.findByText("February sprint");
    await settle();
    await act(async () => { held[1]!({ ok: false, json: async () => ({}) }); await new Promise((r) => setTimeout(r, 20)); });
    expect(screen.queryByText(/Couldn.t refresh/)).toBeNull();
  });
});
