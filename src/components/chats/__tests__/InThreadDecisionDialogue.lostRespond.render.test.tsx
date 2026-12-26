// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
import type { TopicDecision } from "@/lib/data/topicDecisions";

/**
 * Asking the System whose answer was lost (sweep 2026-12-26). The response is saved on the dialogue, so it is read back:
 * saved since the press → shown; nothing yet while the run may still be going → Ask the System held with a role="status"
 * line and a Check again that only reads; nothing once the route's minute plus the margin has passed → "Ask the System
 * again anyway" with one role="alert" sentence; a read that failed → the LoadFailedLine, whose Try again only reads and
 * says "It still did not load." on a second failure. A 504 says the platform stopped the run before it let go of its
 * claim (review round 48), so it stays held with the stopped line until that claim's window is up. The person's typed
 * read is never touched, and the paid route is asked once.
 */
const api = vi.hoisted(() => ({ ask: vi.fn(), read: vi.fn(), save: vi.fn() }));
vi.mock("@/lib/data/topicDecisions", () => ({
  askTopicDecisionSystem: api.ask,
  readTopicDecision: api.read,
  saveTopicDecision: api.save,
  decideTopicDecision: vi.fn(),
  SYSTEM_GUIDANCE_OFF: "The System isn't giving guidance on this account right now.",
}));
vi.mock("@/components/chats/CoachPanelV5", () => ({ CoachPanelV5: () => null }));
vi.mock("@/components/chats/AskCoachButton", () => ({ AskCoachButton: () => null }));
vi.mock("@/components/files/FileMentionAutocomplete", () => ({ FileMentionAutocomplete: () => null }));
import { InThreadDecisionDialogue, SYSTEM_STOPPED_LINE } from "../InThreadDecisionDialogue";
import { claimStaleMs, LOST_MARGIN_MS } from "@/lib/http/lostAnswer";

const decision: TopicDecision = {
  id: "d1", companyId: "co1", topicId: "t1", openedBy: "u1", openedAt: "2026-12-26T00:00:00Z", phase: "elicit",
  situation: "Churn is up", userDiagnosis: "Onboarding is slow", userProposal: "Shorten onboarding", systemResponse: null,
  chosenPath: null, chosenNote: "", decidedAt: null, persistedDecisionId: null, updatedAt: "2026-12-26T00:00:00Z",
};
const answered: TopicDecision = { ...decision, phase: "respond", systemResponse: { engagement: "e", addedPerspective: "", suggestion: { action: "a", why: "w" }, comparison: "c" } };
const HELD = "The System's response did not come back and may still be being written, so Ask the System stays off until that run has had time to finish, and nothing is paid for twice.";
const UNREAD = "Couldn't check whether the System's response was saved, so Ask the System stays off until it can be read, and nothing is paid for twice.";
const FREED = "The System's response did not come back, that run has had time to finish, and nothing was saved, so you can ask again.";
const DIAGNOSIS = "Diagnose in your own words. The underlying cause, not the symptom.";

let onChange = vi.fn();
const show = () => render(<InThreadDecisionDialogue decision={decision} coachOn={false} iAmAdmin={false} onChange={onChange} onOpenNew={() => {}} />);
const askButton = () => screen.getByRole("button", { name: /Ask the System|Asking the System/ }) as HTMLButtonElement;
const press = async () => {
  fireEvent.change(screen.getByRole("textbox", { name: DIAGNOSIS }), { target: { value: "Onboarding is slow, in my words" } });
  await act(async () => { fireEvent.click(askButton()); });
};

beforeEach(() => {
  onChange = vi.fn();
  api.ask.mockReset();
  api.read.mockReset();
  api.save.mockReset();
  api.save.mockImplementation(async () => decision);
});
afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 49): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.useRealTimers();
});

describe("InThreadDecisionDialogue: a lost answer from Ask the System", () => {
  it("nothing saved yet: held with a status line and a Check again that only reads; freed as 'again anyway' after the minute plus the margin", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.ask.mockResolvedValue({ kind: "lost", status: null });
    api.read.mockResolvedValue(decision);
    show();
    await press();
    const line = await screen.findByText(HELD);
    expect(line.getAttribute("role")).toBe("status");
    expect(screen.queryByText(/System didn't respond/)).toBeNull();
    expect(askButton().disabled).toBe(true);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Check again" })); });
    expect(api.read).toHaveBeenCalledTimes(2);
    expect(screen.getByText(HELD)).toBeTruthy();
    await act(async () => { vi.advanceTimersByTime(70_000); });
    expect(askButton().disabled).toBe(true);
    await act(async () => { vi.advanceTimersByTime(6_000); });
    const freed = await screen.findByText(FREED);
    expect(freed.getAttribute("role")).toBe("alert");
    expect(askButton().textContent).toContain("Ask the System again anyway");
    expect(askButton().disabled).toBe(false);
    expect((screen.getByRole("textbox", { name: DIAGNOSIS }) as HTMLTextAreaElement).value).toBe("Onboarding is slow, in my words");
    expect(api.ask).toHaveBeenCalledTimes(1);
  });

  it("a response saved since the press is read back and shown", async () => {
    api.ask.mockResolvedValue({ kind: "lost", status: 502 });
    api.read.mockResolvedValue(answered);
    show();
    await press();
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(answered));
    expect(screen.queryByText(HELD)).toBeNull();
    expect(screen.queryByText(FREED)).toBeNull();
  });

  it("a read that failed holds the button behind a Try again that only reads; a second failure says it still did not load", async () => {
    api.ask.mockResolvedValue({ kind: "lost", status: null });
    api.read.mockRejectedValue(new Error("offline"));
    show();
    await press();
    const line = await screen.findByText(UNREAD);
    expect(line.closest("[role]")!.getAttribute("role")).toBe("alert");
    expect(askButton().disabled).toBe(true);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Try again" })); });
    expect(await screen.findByText(/It still did not load\./)).toBeTruthy();
    expect(askButton().disabled).toBe(true);
    expect(api.ask).toHaveBeenCalledTimes(1);
  });

  // Review round 48: this used to free the button at once; the run's claim stays until its window is up, so it is held.
  it("a 504: held with the stopped line past the minute plus the margin, and freed only after the claim's window", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"], shouldAdvanceTime: true });
    api.ask.mockResolvedValue({ kind: "lost", status: 504 });
    api.read.mockResolvedValue(decision);
    show();
    const pressedAt = Date.now();
    await press();
    const advanceTo = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(Math.max(0, pressedAt + ms - Date.now())); });
    expect((await screen.findByText(SYSTEM_STOPPED_LINE, { exact: false })).getAttribute("role")).toBe("status");
    expect(screen.queryByText(HELD)).toBeNull();
    await advanceTo(60_000 + LOST_MARGIN_MS + 5_000);
    expect(screen.getByText(SYSTEM_STOPPED_LINE, { exact: false })).toBeTruthy();
    expect(askButton().disabled).toBe(true);
    await advanceTo(claimStaleMs(60) + LOST_MARGIN_MS - 1_000);
    expect(askButton().disabled).toBe(true);
    await advanceTo(claimStaleMs(60) + LOST_MARGIN_MS + 1_000);
    expect((await screen.findByText(FREED)).getAttribute("role")).toBe("alert");
    expect(askButton().disabled).toBe(false);
    expect(api.ask).toHaveBeenCalledTimes(1);
  });

  // Review round 49: the hold is kept in this tab per dialogue, so a reload inside it keeps Ask the System off and says when
  // it comes back.
  it("a 504 is still held after a reload, with the line that says when it comes back", async () => {
    api.ask.mockResolvedValue({ kind: "lost", status: 504 });
    api.read.mockResolvedValue(decision);
    show();
    await press();
    await screen.findByText(SYSTEM_STOPPED_LINE, { exact: false });
    cleanup();
    show();
    const line = await screen.findByText(SYSTEM_STOPPED_LINE, { exact: false });
    expect(line.textContent).toContain("It comes back");
    expect(askButton().disabled).toBe(true);
    expect(api.ask).toHaveBeenCalledTimes(1);
  });

  it("the route's busy answer holds it with the route's sentence", async () => {
    api.ask.mockResolvedValue({ kind: "busy", sentence: "This is still being worked on. Check again in a minute." });
    api.read.mockResolvedValue(decision);
    show();
    await press();
    expect((await screen.findByText("This is still being worked on. Check again in a minute.")).getAttribute("role")).toBe("status");
    expect(askButton().disabled).toBe(true);
  });

  it("a refusal with a sentence is said with role=alert and the button is free; an answer is shown", async () => {
    api.ask.mockResolvedValueOnce({ kind: "refused", error: "Situation, diagnosis, and proposal must all be filled before the System will respond." });
    show();
    await press();
    expect((await screen.findByText(/must all be filled/)).getAttribute("role")).toBe("alert");
    expect(askButton().disabled).toBe(false);
    expect(api.read).not.toHaveBeenCalled();
    api.ask.mockResolvedValueOnce({ kind: "row", row: answered });
    await act(async () => { fireEvent.click(askButton()); });
    expect(onChange).toHaveBeenCalledWith(answered);
  });
});
