// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { AI_FIELDS_FREED, AI_FIELDS_LANDED, AI_FIELDS_RUNNING, AI_FIELDS_STOPPED, AI_FIELDS_UNREAD, DealAiFields } from "../DealAiFields";
import { DealPlaybook, PLAYBOOK_FREED, PLAYBOOK_LANDED, PLAYBOOK_RUNNING, PLAYBOOK_STOPPED, PLAYBOOK_UNREAD } from "../DealPlaybook";

/**
 * (sweep 2026-12-26) a deal's AI fields fill and its playbook review are paid AI runs whose answers are saved. When the
 * answer was lost, each said "Couldn't save that." and offered the run again, so a press while the first was still
 * reading paid twice. Now the saved answers are read back first, the run's button is held until they show or the
 * route's time is up, and what was typed in an open row stays.
 */
const PRESS = Date.parse("2026-12-26T12:00:00Z");
const OLD = "2026-12-01T10:00:00Z";
const NEW = "2026-12-26T12:00:30Z";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 49): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
type Answer = () => Response | Promise<Response>;
const dropped: Answer = async () => {
  throw new TypeError("Failed to fetch");
};
/** The first GET is the panel's load; the run's POSTs and the later GETs answer in turn. */
function serve(first: unknown, opts: { posts: Answer[]; reads: Answer[] }) {
  const state = { posts: [] as unknown[], reads: 0 };
  let loaded = false;
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      const n = state.posts.push(JSON.parse(String(init.body)));
      return opts.posts[Math.min(n - 1, opts.posts.length - 1)]!();
    }
    if (!loaded) {
      loaded = true;
      return json(first);
    }
    return opts.reads[Math.min(state.reads++, opts.reads.length - 1)]!();
  }));
  return state;
}

const FIELDS = [{ id: "notes", name: "Notes", question: "What did they say?", type: "text" }];
const fieldsWith = (at: string | null, ai: boolean) => ({
  available: true,
  canValidate: true,
  fields: FIELDS,
  values: [{ fieldId: "notes", state: ai ? "ai_found" : "empty", value: null, ai: ai ? { value: { text: "Budget in March" }, cites: [] } : null, validatedBy: null, at }],
});
const fillButton = () => screen.getByRole("button", { name: /Fill (from calls|again anyway)/ }) as HTMLButtonElement;

describe("an AI fields fill whose answer was lost", () => {
  it("is held behind a read-only Check again, and the value typed in the open row stays", async () => {
    vi.spyOn(Date, "now").mockImplementation(() => PRESS);
    const st = serve(fieldsWith(null, false), { posts: [dropped], reads: [() => json(fieldsWith(null, false))] });
    render(<DealAiFields dealId="d1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Notes/ }));
    fireEvent.change(screen.getByRole("textbox", { name: "Value for Notes" }), { target: { value: "They want a pilot" } });
    fireEvent.click(fillButton());
    expect((await screen.findByText(AI_FIELDS_RUNNING)).closest("[role=status]")).toBeTruthy();
    expect(fillButton().disabled).toBe(true);
    expect((screen.getByRole("textbox", { name: "Value for Notes" }) as HTMLTextAreaElement).value).toBe("They want a pilot");
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText(/Nothing new yet\./)).toBeTruthy();
    expect(st.posts).toEqual([{ action: "fill" }]);
    expect(screen.queryByText("Couldn't save that.")).toBeNull();
  });

  it("an answer saved since the press is shown and the hold ends", async () => {
    vi.spyOn(Date, "now").mockImplementation(() => PRESS);
    serve(fieldsWith(OLD, false), { posts: [() => new Response("", { status: 503 })], reads: [() => json(fieldsWith(NEW, true))] });
    render(<DealAiFields dealId="d1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Fill from calls/ }));
    expect(await screen.findByText(AI_FIELDS_LANDED)).toBeTruthy();
    expect(screen.getByText("Budget in March")).toBeTruthy();
    expect(screen.queryByText(AI_FIELDS_RUNNING)).toBeNull();
    expect(fillButton().disabled).toBe(false);
  });

  it("an older answer is not taken for this press; past the route's time, Fill again anyway sends once more", async () => {
    let now = PRESS;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const st = serve(fieldsWith(OLD, true), { posts: [dropped, () => json({ ok: true, found: 1, of: 1, calls: 2 })], reads: [() => json(fieldsWith(OLD, true))] });
    render(<DealAiFields dealId="d1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Fill from calls/ }));
    expect(await screen.findByText(AI_FIELDS_RUNNING)).toBeTruthy();
    now += 105_001;
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect((await screen.findByText(AI_FIELDS_FREED)).closest("[role=status]")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Fill again anyway/ }));
    expect(await screen.findByText("Read 2 calls: answers for 1 of 1 fields.")).toBeTruthy();
    expect(st.posts).toHaveLength(2);
  });

  it("a read that fails holds Fill behind Try again, which only reads; a second failure says it still did not load", async () => {
    vi.spyOn(Date, "now").mockImplementation(() => PRESS + 200_000);
    const st = serve(fieldsWith(null, false), { posts: [dropped], reads: [() => json({}, 500)] });
    render(<DealAiFields dealId="d1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Fill from calls/ }));
    const line = (await screen.findByText(AI_FIELDS_UNREAD)).closest("[role=alert]") as HTMLElement;
    expect(fillButton().disabled).toBe(true);
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/It still did not load\./)).toBeTruthy();
    await waitFor(() => expect(st.reads).toBe(2));
    expect(st.posts).toHaveLength(1);
    expect(fillButton().disabled).toBe(true);
  });

  it("a fill another press is running says the route's sentence and holds Fill", async () => {
    vi.spyOn(Date, "now").mockImplementation(() => PRESS);
    serve(fieldsWith(null, false), { posts: [() => json({ error: "This is still being worked on. Check again in a minute.", building: true }, 409)], reads: [() => json(fieldsWith(null, false))] });
    render(<DealAiFields dealId="d1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Fill from calls/ }));
    expect((await screen.findByText("This is still being worked on. Check again in a minute.")).closest("[role=status]")).toBeTruthy();
    expect(fillButton().disabled).toBe(true);
  });
});

const els = [{ letter: "B", name: "Budget", question: "Money?" }, { letter: "A", name: "Authority", question: "Who?" }];
const playbookWith = (at: string | null, ai: boolean) => ({
  available: true,
  canValidate: true,
  playbook: { id: 7, name: "BANT", elements: els },
  notes: [
    { element: 0, state: ai ? "ai_found" : "empty", note: null, ai: ai ? { answer: "Budget is 10k.", cites: [] } : null, validatedBy: null, at },
    { element: 1, state: "empty", note: null, ai: null, validatedBy: null, at: null },
  ],
});
const reviewButton = () => screen.getByRole("button", { name: /Review (with AI|again anyway)/ }) as HTMLButtonElement;

describe("a playbook review whose answer was lost", () => {
  it("is held behind a read-only Check again, and the note typed in the open letter stays", async () => {
    vi.spyOn(Date, "now").mockImplementation(() => PRESS);
    const st = serve(playbookWith(null, false), { posts: [dropped], reads: [() => json(playbookWith(null, false))] });
    render(<DealPlaybook dealId="d1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Authority/ }));
    fireEvent.change(screen.getByRole("textbox", { name: "Note for Authority" }), { target: { value: "The CFO signs." } });
    fireEvent.click(reviewButton());
    expect((await screen.findByText(PLAYBOOK_RUNNING)).closest("[role=status]")).toBeTruthy();
    expect(reviewButton().disabled).toBe(true);
    expect((screen.getByRole("textbox", { name: "Note for Authority" }) as HTMLTextAreaElement).value).toBe("The CFO signs.");
    expect(st.posts).toEqual([{ action: "review", playbookId: 7 }]);
  });

  it("evidence saved since the press is shown and the hold ends", async () => {
    vi.spyOn(Date, "now").mockImplementation(() => PRESS);
    serve(playbookWith(null, false), { posts: [dropped], reads: [() => json(playbookWith(NEW, true))] });
    render(<DealPlaybook dealId="d1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Review with AI/ }));
    expect(await screen.findByText(PLAYBOOK_LANDED)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Budget: evidence found" })).toBeTruthy();
    expect(reviewButton().disabled).toBe(false);
  });

  it("past the route's time with a clean read and no new evidence, Review again anyway sends once more", async () => {
    let now = PRESS;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const st = serve(playbookWith(null, false), { posts: [dropped, () => json({ ok: true, found: 0, of: 2, calls: 1 })], reads: [() => json(playbookWith(null, false))] });
    render(<DealPlaybook dealId="d1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Review with AI/ }));
    expect(await screen.findByText(PLAYBOOK_RUNNING)).toBeTruthy();
    now += 105_001;
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect((await screen.findByText(PLAYBOOK_FREED)).closest("[role=status]")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Review again anyway/ }));
    expect(await screen.findByText("Read 1 call: evidence for 0 of 2 elements.")).toBeTruthy();
    expect(st.posts).toHaveLength(2);
  });

  it("a read that fails holds Review behind Try again, which only reads; a second failure says it still did not load", async () => {
    vi.spyOn(Date, "now").mockImplementation(() => PRESS + 200_000);
    const st = serve(playbookWith(null, false), { posts: [dropped], reads: [() => json({}, 500)] });
    render(<DealPlaybook dealId="d1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Review with AI/ }));
    const line = (await screen.findByText(PLAYBOOK_UNREAD)).closest("[role=alert]") as HTMLElement;
    expect(reviewButton().disabled).toBe(true);
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/It still did not load\./)).toBeTruthy();
    await waitFor(() => expect(st.reads).toBe(2));
    expect(st.posts).toHaveLength(1);
  });
});

// Review round 48: a 504 says the platform stopped the run before it let go of its claim, so the button stays held,
// saying it stopped, until the claim has gone stale (maxDuration + 60 s + 15 s from the press), not just the route's time.
describe("an AI fields fill that the platform stopped (504)", () => {
  it("says it stopped and stays held past the route's time, until the server has let go of the run", async () => {
    let now = PRESS;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const st = serve(fieldsWith(OLD, true), { posts: [() => new Response("", { status: 504 }), () => json({ ok: true, found: 1, of: 1, calls: 2 })], reads: [() => json(fieldsWith(OLD, true))] });
    render(<DealAiFields dealId="d1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Fill from calls/ }));
    expect((await screen.findByText(AI_FIELDS_STOPPED, { exact: false })).closest("[role=status]")).toBeTruthy();
    expect(fillButton().disabled).toBe(true);
    // A reload inside the hold (review round 49): still held, saying when it comes back, and judged from the real press.
    expect(document.body.textContent).toContain(`${AI_FIELDS_STOPPED} It comes back`);
    cleanup();
    render(<DealAiFields dealId="d1" />);
    expect((await screen.findByText(AI_FIELDS_STOPPED, { exact: false })).closest("[role=status]")).toBeTruthy();
    expect(fillButton().disabled).toBe(true);
    now = PRESS + (90 + 15 + 5) * 1000;
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText(/Nothing new yet\./)).toBeTruthy();
    expect(document.body.textContent).toContain(AI_FIELDS_STOPPED);
    expect(screen.queryByText(AI_FIELDS_FREED)).toBeNull();
    expect(fillButton().disabled).toBe(true);
    now = PRESS + (90 + 60 + 15) * 1000 + 1;
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect((await screen.findByText(AI_FIELDS_FREED)).closest("[role=status]")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Fill again anyway/ }));
    expect(await screen.findByText("Read 2 calls: answers for 1 of 1 fields.")).toBeTruthy();
    expect(st.posts.length).toBe(2);
  });
});

// Review round 48: a 504 says the platform stopped the run before it let go of its claim, so the button stays held,
// saying it stopped, until the claim has gone stale (maxDuration + 60 s + 15 s from the press), not just the route's time.
describe("a playbook review that the platform stopped (504)", () => {
  it("says it stopped and stays held past the route's time, until the server has let go of the run", async () => {
    let now = PRESS;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const st = serve(playbookWith(null, false), { posts: [() => new Response("", { status: 504 }), () => json({ ok: true, found: 0, of: 2, calls: 1 })], reads: [() => json(playbookWith(null, false))] });
    render(<DealPlaybook dealId="d1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Review with AI/ }));
    expect((await screen.findByText(PLAYBOOK_STOPPED, { exact: false })).closest("[role=status]")).toBeTruthy();
    expect(reviewButton().disabled).toBe(true);
    // A reload inside the hold (review round 49): still held, saying when it comes back, and judged from the real press.
    expect(document.body.textContent).toContain(`${PLAYBOOK_STOPPED} It comes back`);
    cleanup();
    render(<DealPlaybook dealId="d1" />);
    expect((await screen.findByText(PLAYBOOK_STOPPED, { exact: false })).closest("[role=status]")).toBeTruthy();
    expect(reviewButton().disabled).toBe(true);
    now = PRESS + (90 + 15 + 5) * 1000;
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText(/Nothing new yet\./)).toBeTruthy();
    expect(document.body.textContent).toContain(PLAYBOOK_STOPPED);
    expect(screen.queryByText(PLAYBOOK_FREED)).toBeNull();
    expect(reviewButton().disabled).toBe(true);
    now = PRESS + (90 + 60 + 15) * 1000 + 1;
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect((await screen.findByText(PLAYBOOK_FREED)).closest("[role=status]")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Review again anyway/ }));
    expect(await screen.findByText("Read 1 call: evidence for 0 of 2 elements.")).toBeTruthy();
    expect(st.posts.length).toBe(2);
  });
});
