// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
import { freedRunLine, heldRunLine } from "@/lib/http/usePaidRunHold";
import { sseResponse } from "@/test/sse";
import { readHolds } from "@/lib/http/heldRunStore";
import { inputRunKey } from "@/lib/http/inputRunKey";

/**
 * Web AI runs whose answer is never saved (sweep 2026-12-26): the daily briefing, a Decision Dialogue reply, outside
 * views, a ripple trace, a pasted dissect and a time-off evaluation. A lost answer, or the route's 409 busy answer, holds
 * that button with a role="status" line until the route's minute plus the margin has passed since the press, then frees
 * it with one role="alert" sentence that says how to ask again; one press pays for one run. A refusal says the route's
 * own sentence and frees it at once. What the person typed is never wiped.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/components/pwa/InstallTeamChatBanner", () => ({ InstallTeamChatBanner: () => null }));
vi.mock("@/components/schedule/ScheduleNav", () => ({ ScheduleNav: () => null }));
vi.mock("@/components/chats/CoachPanelV5", () => ({ CoachPanelV5: () => null }));
vi.mock("@/components/chats/AskCoachButton", () => ({ AskCoachButton: () => null }));
vi.mock("@/components/tasks/TaskRefinementPanel", () => ({ default: () => null }));
vi.mock("@/lib/hooks/useCompany", () => ({ useCompanyName: () => "Acme" }));
vi.mock("@/lib/coach/useCoachEnabled", () => ({ useCoachEnabled: () => false }));
vi.mock("@/lib/supabase/client", () => ({ supabaseEnabled: false, createClient: vi.fn() }));
vi.mock("@/lib/data/tasks", () => ({ fetchTasks: async () => ({ tasks: [], mode: "live-empty" }) }));
vi.mock("@/lib/data/signals", () => ({ fetchSignals: async () => ({ signals: [], mode: "live-empty" }) }));
vi.mock("@/lib/data/problems", () => ({ fetchProblems: async () => ({ problems: [], mode: "live-empty" }) }));
vi.mock("@/lib/data/resolutions", () => ({ fetchResolutions: async () => ({ resolutions: [], mode: "live-empty" }) }));
vi.mock("@/lib/data/decisions", () => ({ fetchDecisions: async () => ({ decisions: [], isMock: false }) }));
vi.mock("@/lib/dialogues/persistence", () => ({
  loadDialogue: () => ({
    state: { phase: "elicit", situation: "Two tasks are blocked for a week.", userDiagnosis: "One owner holds both.", userProposal: "Split the owners.", response: null, decision: null },
    savedAt: "2026-12-14T10:00:00Z",
  }),
  saveDialogue: vi.fn(),
  clearDialogue: vi.fn(),
}));
vi.mock("@/lib/diagnosis/persistence", () => ({ loadRun: () => null, saveRun: vi.fn(), clearRun: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
Element.prototype.scrollIntoView = vi.fn();

import CommandDashboard from "../page";
import DecisionsPage from "../decisions/page";
import DiagnosePage from "../diagnose/page";
import DissectPage from "../dissect/page";
import TimeOffPage from "../schedule/timeoff/page";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  // Holds are kept in this tab's sessionStorage (review round 49): each test starts with none.
  window.sessionStorage.clear();
});

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
const EMP = "33333333-3333-4333-8333-333333333333";
const button = (name: string | RegExp) => screen.findByRole("button", { name }) as Promise<HTMLButtonElement>;
/** A line whose text starts with these words (the freed line goes on to say how to ask again). */
const lineStarting = (words: string) =>
  screen.findByText((_, el) => el?.tagName === "P" && (el.textContent ?? "").startsWith(words) && ![...el.children].some((c) => c.tagName === "P"));

type Screen = { name: string; url: string; show: () => Promise<void>; button: () => Promise<HTMLButtonElement>; what: string; typed?: string; edit?: string };
const SCREENS: Screen[] = [
  {
    name: "Daily briefing", url: "/api/ai/briefing/stream", what: "The briefing",
    show: async () => void render(<CommandDashboard />),
    button: () => button("Surface questions"),
  },
  {
    name: "Decision Dialogue", url: "/api/ai/decision-dialogue", what: "The System's reply", typed: "Split the owners.", edit: "Describe the situation",
    show: async () => void render(<DecisionsPage />),
    button: () => button("Ask the System"),
  },
  {
    name: "Outside views", url: "/api/diagnosis/outside-view", what: "The outside views", typed: "Reviews keep slipping because one person signs off.", edit: "What do you currently think is going on?",
    show: async () => {
      render(<DiagnosePage />);
      fireEvent.click(await button(/Outside View/));
      fireEvent.change(screen.getByLabelText("What do you currently think is going on?"), { target: { value: "Reviews keep slipping because one person signs off." } });
    },
    button: () => button("Generate outside views"),
  },
  {
    name: "Ripple trace", url: "/api/diagnosis/ripple-trace", what: "The ripple trace", typed: "Add a second reviewer", edit: "Candidate action — what would you do?",
    show: async () => {
      render(<DiagnosePage />);
      fireEvent.click(await button(/Ripple Trace/));
      fireEvent.change(screen.getByLabelText("Candidate action — what would you do?"), { target: { value: "Add a second reviewer" } });
    },
    button: () => button("Trace ripples"),
  },
  {
    name: "Dissect", url: "/api/dissect/analyze", what: "The dissection", typed: "A: we should ship the deploy today. B: not yet, nobody has signed off on it.", edit: "The conversation to dissect",
    show: async () => {
      render(<DissectPage />);
      await screen.findByText(/Nothing saved yet/);
      fireEvent.change(screen.getByLabelText("The conversation to dissect"), { target: { value: "A: we should ship the deploy today. B: not yet, nobody has signed off on it." } });
    },
    button: () => button(/^Dissect$/),
  },
  {
    name: "Time-off evaluation", url: "/api/schedule/timeoff/evaluate", what: "The evaluation",
    show: async () => {
      render(<TimeOffPage />);
      await screen.findByRole("option", { name: "Uma" });
      fireEvent.change(screen.getByLabelText("Staff member"), { target: { value: EMP } });
      fireEvent.change(screen.getByLabelText("First day off"), { target: { value: "2026-08-21" } });
      fireEvent.change(screen.getByLabelText("Last day off"), { target: { value: "2026-08-21" } });
    },
    button: () => button("Evaluate impact"),
  },
];

function serve(s: Screen, post: () => Promise<Response>) {
  const paid: unknown[] = [];
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    const url = String(u);
    if (init?.method === "POST") {
      if (url !== s.url) return json({ ok: true });
      paid.push(JSON.parse(String(init.body ?? "{}")));
      return post();
    }
    if (url.startsWith("/api/dissect/topics")) return json({ topics: [] });
    if (url.startsWith("/api/schedule/employees")) return json({ employees: [{ id: EMP, name: "Uma", status: "active" }] });
    if (url.startsWith("/api/schedule/timeoff")) return json({ timeOff: [], today: "2026-08-01" });
    return json({});
  }));
  return paid;
}

describe.each(SCREENS)("$name: a paid run whose answer was lost", (s) => {
  const held = (busy: boolean) => heldRunLine({ busy }, s.what);
  it("no answer holds the button with a status line until the route's minute plus the margin; then it is freed and said, and nothing typed is lost", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const paid = serve(s, async () => { throw new TypeError("Failed to fetch"); });
    await s.show();
    fireEvent.click(await s.button());
    const line = await screen.findByText(held(false));
    expect(line.getAttribute("role")).toBe("status");
    await waitFor(async () => expect((await s.button()).disabled).toBe(true));
    fireEvent.click(await s.button());
    await act(async () => { vi.advanceTimersByTime(70_000); });
    expect((await s.button()).disabled).toBe(true);
    expect(screen.queryByText(held(false))).toBeTruthy();
    await act(async () => { vi.advanceTimersByTime(6_000); });
    const freed = await lineStarting(freedRunLine(s.what));
    expect(freed.getAttribute("role")).toBe("alert");
    expect(freed.textContent).toMatch(/again/);
    expect((await s.button()).disabled).toBe(false);
    expect(screen.queryByText(held(false))).toBeNull();
    expect(paid).toHaveLength(1);
    if (s.typed) expect(screen.getByDisplayValue(s.typed)).toBeTruthy();
  });

  it("a gateway's error with no sentence holds it the same way", async () => {
    serve(s, async () => json({}, 502));
    await s.show();
    fireEvent.click(await s.button());
    expect(await screen.findByText(held(false))).toBeTruthy();
    expect((await s.button()).disabled).toBe(true);
  });

  it("the route's busy answer holds it with the busy line, and pays for nothing more", async () => {
    const paid = serve(s, async () => json({ error: "This is still being worked on. Check again in a minute.", building: true }, 409));
    await s.show();
    fireEvent.click(await s.button());
    const line = await screen.findByText(held(true));
    expect(line.getAttribute("role")).toBe("status");
    expect((await s.button()).disabled).toBe(true);
    fireEvent.click(await s.button());
    expect(paid).toHaveLength(1);
  });

  it("a refusal with a sentence is said, and the button is free", async () => {
    serve(s, async () => json({ error: "That isn't available right now." }, 403));
    await s.show();
    fireEvent.click(await s.button());
    const said = await screen.findByText("That isn't available right now.");
    expect(said.getAttribute("role")).toBe("alert");
    await waitFor(async () => expect((await s.button()).disabled).toBe(false));
    expect(screen.queryByText(held(false))).toBeNull();
    if (s.typed) expect(screen.getByDisplayValue(s.typed)).toBeTruthy();
  });
});

describe.each(SCREENS.filter((s) => s.edit))("$name: a held run holds only the words it was sent (review round 51)", (s) => {
  it("different words free the button, as the server's claim would; the same words with spaces around them are held again", async () => {
    const paid = serve(s, async () => json({ error: "This is still being worked on. Check again in a minute.", building: true }, 409));
    await s.show();
    fireEvent.click(await s.button());
    const held = heldRunLine({ busy: true }, s.what);
    await screen.findByText(held);
    const box = screen.getByLabelText(s.edit!) as HTMLTextAreaElement;
    const was = box.value;
    fireEvent.change(box, { target: { value: `${was} One more thing to weigh.` } });
    await waitFor(async () => expect((await s.button()).disabled).toBe(false));
    expect(screen.queryByText(held)).toBeNull();
    fireEvent.change(box, { target: { value: `  ${was}  ` } });
    expect(await screen.findByText(held)).toBeTruthy();
    expect((await s.button()).disabled).toBe(true);
    fireEvent.click(await s.button());
    expect(paid).toHaveLength(1);
  });
});

describe("Daily briefing: the hold follows the context it sent (review round 51)", () => {
  it("the kept hold is keyed by the exact context posted, so new work to read is a new key", async () => {
    const paid = serve(SCREENS[0]!, async () => json({ error: "This is still being worked on. Check again in a minute.", building: true }, 409));
    await SCREENS[0]!.show();
    fireEvent.click(await SCREENS[0]!.button());
    await screen.findByText(heldRunLine({ busy: true }, "The briefing"));
    expect(Object.keys(readHolds("dashboard-briefing"))).toEqual([inputRunKey("briefing", [paid[0]])]);
  });
});

describe("the briefing streams", () => {
  const briefing = SCREENS[0]!;
  // Review round 48: a stream the platform cuts off at maxDuration never gives its run claim back, so the button is held
  // until that claim goes stale ((60 + 60) s from the press, plus the margin), and says the run stopped.
  it("a stream cut off before it finished is held until the server lets go of the run, not shown as done", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const paid = serve(briefing, async () => sseResponse([["delta", { text: '{"todaysQuestions":["Wh' }]], { cut: true }));
    await briefing.show();
    fireEvent.click(await briefing.button());
    expect((await screen.findByText(heldRunLine({ busy: false, stopped: true }, "The briefing"), { exact: false })).getAttribute("role")).toBe("status");
    expect((await briefing.button()).disabled).toBe(true);
    expect(paid).toHaveLength(1);
    // Past the route's own minute plus the margin, when a plain lost answer is freed, it is still held.
    await act(async () => { vi.advanceTimersByTime(76_000); });
    expect((await briefing.button()).disabled).toBe(true);
    await act(async () => { vi.advanceTimersByTime(60_000); });
    expect((await lineStarting(freedRunLine("The briefing"))).getAttribute("role")).toBe("alert");
    expect(paid).toHaveLength(1);
  });

  it("a whole stream shows the briefing and leaves the button free", async () => {
    const parsed = { todaysQuestions: ["Who owns the roof?"], uncertainties: [], thingsWorthNoticing: [] };
    serve(briefing, async () => sseResponse([["delta", { text: JSON.stringify(parsed) }], ["done", { parsed }]]));
    await briefing.show();
    fireEvent.click(await briefing.button());
    expect(await screen.findByText("Who owns the roof?")).toBeTruthy();
    await waitFor(async () => expect((await briefing.button()).disabled).toBe(false));
    expect(screen.queryByRole("status", { name: /briefing/ })).toBeNull();
  });

  it("the route's error event says its own sentence and frees the button", async () => {
    serve(briefing, async () => sseResponse([["error", { error: "The AI is busy right now." }]]));
    await briefing.show();
    fireEvent.click(await briefing.button());
    expect((await screen.findByText("The AI is busy right now.")).getAttribute("role")).toBe("alert");
    await waitFor(async () => expect((await briefing.button()).disabled).toBe(false));
  });
});

// Review round 49: a hold lived in memory only, so a reload within a stopped run's hold freed the button; the next press
// met the server's claim (409, nothing paid) and the screen called the stopped run "already being written".
describe.each(SCREENS)("$name: a reload within a stopped run's hold", (s) => {
  it("the hold comes back after a reload: the stopped line with when it comes back, and a press sends nothing", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const paid = serve(s, async () => new Response("", { status: 504 }));
    await s.show();
    fireEvent.click(await s.button());
    const stopped = await lineStarting(`${s.what} stopped before it finished`);
    expect(stopped.textContent).toMatch(/ It comes back (in about a minute|by .+)\.$/);
    // The reload: the page goes and comes back in the same tab.
    cleanup();
    await s.show();
    const again = await lineStarting(`${s.what} stopped before it finished`);
    expect(again.getAttribute("role")).toBe("status");
    expect((await s.button()).disabled).toBe(true);
    fireEvent.click(await s.button());
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
    expect(paid).toHaveLength(1);
    expect(screen.queryByText(/already being written/)).toBeNull();
    // Freed when the server lets go of the run, counted from the first press: (60 + 60) s, plus the margin.
    await act(async () => { vi.advanceTimersByTime(136_000); });
    expect((await lineStarting(freedRunLine(s.what))).getAttribute("role")).toBe("alert");
    expect((await s.button()).disabled).toBe(false);
  });
});
