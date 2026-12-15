// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

/**
 * Decision Dialogue with guidance off (§3.4). /api/ai/decision-dialogue answers 200 { suppressed } with no response;
 * the page used to set that as the response and read suggestion.action off it — the page crashed, and the draft
 * saved to localStorage crashed it again on every load. Audit 2026-12-15.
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
vi.mock("@/lib/data/decisions", () => ({ fetchDecisions: async () => ({ decisions: [], isMock: false }) }));
vi.mock("@/lib/supabase/client", () => ({ supabaseEnabled: false, createClient: vi.fn() }));

import DecisionsPage from "../page";

const words = { situation: "Two tasks are blocked.", userDiagnosis: "One owner holds both.", userProposal: "Split the owners.", decision: null };

beforeEach(() => {
  draft.current = null;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Decision Dialogue — guidance off", () => {
  it("asking the System shows a plain message instead of crashing", async () => {
    draft.current = { ...words, phase: "elicit", response: null };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ suppressed: true, reason: "control" }), { status: 200 })));
    render(<DecisionsPage />);
    fireEvent.click(screen.getByRole("button", { name: /Ask the System/ }));
    expect((await screen.findByRole("alert")).textContent).toBe("The System isn't giving guidance on this account right now.");
    expect(screen.getByDisplayValue("Split the owners.")).toBeTruthy();
  });

  it("a saved draft holding a suppressed reply opens at the proposal step with the person's words", () => {
    draft.current = { ...words, phase: "respond", response: { suppressed: true, reason: "control" } };
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    render(<DecisionsPage />);
    expect((screen.getByRole("button", { name: /Ask the System/ }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByDisplayValue("One owner holds both.")).toBeTruthy();
  });
});
