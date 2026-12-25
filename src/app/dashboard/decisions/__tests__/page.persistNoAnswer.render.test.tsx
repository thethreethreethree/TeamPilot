// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";

/**
 * Persisting a decision writes an immutable record. With no answer it may have been recorded, so the line says to check
 * Decision Memory, which is read again; an answer cut off after the save spends the button; a refusal says the route's
 * words; a failed refresh after a save never says "Not persisted".
 */
const draft = { current: null as unknown };
vi.mock("@/lib/dialogues/persistence", () => ({
  loadDialogue: () => (draft.current ? { state: draft.current, savedAt: "2026-12-14T10:00:00Z" } : null),
  saveDialogue: vi.fn(),
  clearDialogue: vi.fn(),
}));
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/chats/CoachPanelV5", () => ({ CoachPanelV5: () => null }));
vi.mock("@/components/chats/AskCoachButton", () => ({ AskCoachButton: () => null }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/components/tasks/TaskRefinementPanel", () => ({ default: () => null }));
vi.mock("@/lib/hooks/useCompany", () => ({ useCompanyName: () => "Acme" }));
vi.mock("@/lib/coach/useCoachEnabled", () => ({ useCoachEnabled: () => false }));
// jsdom has no scrollIntoView; the page scrolls its next-action button into view a frame after a save.
Element.prototype.scrollIntoView = vi.fn();
type Read = { decisions: unknown[]; isMock: boolean; empty?: boolean };
const memory = { reads: 0, fail: false, after: [] as unknown[], first: null as Read | null, later: null as Read | null };
vi.mock("@/lib/data/decisions", () => ({
  fetchDecisions: async () => {
    memory.reads++;
    if (memory.fail && memory.reads > 1) throw new Error("read failed");
    if (memory.reads === 1 && memory.first) return memory.first;
    if (memory.reads > 1 && memory.later) return memory.later;
    return { decisions: memory.reads > 1 ? memory.after : [], isMock: false };
  },
}));
vi.mock("@/lib/supabase/client", () => ({ supabaseEnabled: true, createClient: vi.fn() }));

import DecisionsPage from "../page";

const NO_ANSWER = "The server did not answer, so the decision may have been recorded. Check Decision Memory below first: persisting again records it twice.";
const state = {
  situation: "Two tasks are blocked.",
  userDiagnosis: "One owner holds both.",
  userProposal: "Split the owners.",
  phase: "decide",
  response: { engagement: "e", addedPerspective: "p", suggestion: { action: "Pair them for a week.", why: "w" }, comparison: "c" },
  decision: { kind: "user", note: "Split the owners." },
};

beforeEach(() => {
  draft.current = state;
  memory.reads = 0;
  memory.fail = false;
  memory.after = [];
  memory.first = null;
  memory.later = null;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function serve(answer: "throw" | { status: number; body: unknown }) {
  const posts = { n: 0 };
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    if (String(u) === "/api/decisions" && init?.method === "POST") {
      posts.n++;
      if (answer === "throw") throw new TypeError("Failed to fetch");
      return new Response(typeof answer.body === "string" ? answer.body : JSON.stringify(answer.body), { status: answer.status });
    }
    return new Response("{}", { status: 200 });
  }));
  return posts;
}
const persistButton = () => screen.getByRole("button", { name: /Persist dialogue|Persisting|Persist again anyway/ }) as HTMLButtonElement;

describe("Decision Dialogue — persisting with no answer", () => {
  it.each([["a dropped connection", "throw" as const], ["a gateway page", { status: 504, body: "<html>Gateway Timeout</html>" }]])("%s: says it may be recorded and reads Decision Memory again", async (_l, answer) => {
    serve(answer);
    render(<DecisionsPage />);
    fireEvent.click(persistButton());
    expect(await screen.findByText(NO_ANSWER)).toBeTruthy();
    await waitFor(() => expect(memory.reads).toBeGreaterThanOrEqual(2));
    expect(screen.queryByText(/Not persisted/)).toBeNull();
  });
  // Round 36: the button stayed "Persist dialogue" after no answer, so one more press wrote a second immutable record.
  it("no answer turns the button into a deliberate Persist again anyway, which records on a press", async () => {
    const posts = serve("throw");
    render(<DecisionsPage />);
    fireEvent.click(persistButton());
    await screen.findByText(NO_ANSWER);
    const again = await screen.findByRole("button", { name: "Persist again anyway" });
    fireEvent.click(again);
    await waitFor(() => expect(posts.n).toBe(2));
  });
  it("a re-read that shows the new record says it was persisted and spends the button", async () => {
    memory.after = [{ id: "d1", title: "Split the owners.", date: "2026-12-25", outcome: "Split the owners.", executionStatus: "In Progress", hasDialogue: true }];
    serve("throw");
    render(<DecisionsPage />);
    // The count before the press comes from Decision Memory's first read; pressed before it, nothing counts as landed.
    await waitFor(() => expect(memory.reads).toBe(1));
    fireEvent.click(persistButton());
    expect(await screen.findByText("Persisted. The answer was lost on the way back, but it's in Decision Memory below.")).toBeTruthy();
    expect(persistButton().disabled).toBe(true);
    expect(screen.queryByText(NO_ANSWER)).toBeNull();
  });
  it("a cut-off success spends the button and points to Decision Memory", async () => {
    serve({ status: 200, body: {} });
    render(<DecisionsPage />);
    fireEvent.click(persistButton());
    expect(await screen.findByText(/Persisted, but the answer was cut off/)).toBeTruthy();
    expect(persistButton().disabled).toBe(true);
    await waitFor(() => expect(memory.reads).toBeGreaterThanOrEqual(2));
  });
  it("a refusal says the route's words", async () => {
    serve({ status: 400, body: { error: "A decision needs a situation." } });
    render(<DecisionsPage />);
    fireEvent.click(persistButton());
    expect(await screen.findByText("Not persisted: A decision needs a situation.")).toBeTruthy();
    expect(persistButton().disabled).toBe(false);
  });
  it("a refresh that fails after a save still says it was persisted", async () => {
    memory.fail = true;
    serve({ status: 200, body: { decisionId: "0123456789abcdef" } });
    render(<DecisionsPage />);
    fireEvent.click(persistButton());
    expect(await screen.findByText("Persisted (id 01234567…).")).toBeTruthy();
    await waitFor(() => expect(memory.reads).toBeGreaterThanOrEqual(2));
    expect(screen.queryByText(/Not persisted/)).toBeNull();
  });

  // Cross-exam round 37, D8: an empty table reads as the sample list, so a company's first lost persist said
  // "Decision Memory could not be read again".
  const SAMPLE = [{ id: "m1", title: "Sample", date: "2026-01-01", outcome: "Sample", executionStatus: "Done", hasDialogue: false }];
  const RECORD = { id: "d1", title: "Split the owners.", date: "2026-12-25", outcome: "Split the owners.", executionStatus: "In Progress", hasDialogue: true };
  it("a company with no decisions yet: a re-read still empty says to check, not that it could not be read", async () => {
    memory.first = { decisions: SAMPLE, isMock: true, empty: true };
    memory.later = { decisions: SAMPLE, isMock: true, empty: true };
    serve("throw");
    render(<DecisionsPage />);
    await waitFor(() => expect(memory.reads).toBe(1));
    fireEvent.click(persistButton());
    expect(await screen.findByText(NO_ANSWER)).toBeTruthy();
    expect(screen.queryByText(/could not be read again/)).toBeNull();
  });
  it("a company with no decisions yet: a re-read showing the record means it landed", async () => {
    memory.first = { decisions: SAMPLE, isMock: true, empty: true };
    memory.later = { decisions: [RECORD], isMock: false };
    serve("throw");
    render(<DecisionsPage />);
    await waitFor(() => expect(memory.reads).toBe(1));
    fireEvent.click(persistButton());
    expect(await screen.findByText("Persisted. The answer was lost on the way back, but it's in Decision Memory below.")).toBeTruthy();
  });
  // Supervisor round 37: a sample list from a failed first read counted as zero, so an older real record with the same
  // title and outcome read as this press landing.
  it("a sample list from a failed first read: an older real record with the same title is not taken as this press", async () => {
    memory.first = { decisions: SAMPLE, isMock: true, empty: false };
    memory.later = { decisions: [RECORD], isMock: false };
    serve("throw");
    render(<DecisionsPage />);
    await waitFor(() => expect(memory.reads).toBe(1));
    fireEvent.click(persistButton());
    expect(await screen.findByText(NO_ANSWER)).toBeTruthy();
    expect(screen.queryByText(/The answer was lost on the way back, but it's in Decision Memory/)).toBeNull();
    expect(screen.getByRole("button", { name: "Persist again anyway" })).toBeTruthy();
  });
  // Cross-exam round 37: nothing failed when the count before the press was ignored.
  it("an older record with the same title and outcome already in Decision Memory is not taken as this press", async () => {
    memory.first = { decisions: [RECORD], isMock: false };
    memory.later = { decisions: [RECORD], isMock: false };
    serve("throw");
    render(<DecisionsPage />);
    await waitFor(() => expect(memory.reads).toBe(1));
    fireEvent.click(persistButton());
    expect(await screen.findByText(NO_ANSWER)).toBeTruthy();
  });
});
