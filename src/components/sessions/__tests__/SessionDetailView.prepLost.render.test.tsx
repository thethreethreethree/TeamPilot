// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
import { freedRunLine, heldRunLine } from "@/lib/http/usePaidRunHold";
import { claimStaleMs, LOST_MARGIN_MS, stoppedRunLine } from "@/lib/http/lostAnswer";

/**
 * Sweep 2026-12-26: Prep me is a paid AI run that is never stored. A lost answer said "Couldn't build the prep." and the
 * button was free again at once, so a second press paid again while the first was still being written. Now a lost
 * answer, or the route's 409 busy answer, holds Prep me with a role="status" line until the route's minute plus the
 * margin has passed, then frees it with one role="alert" sentence; a refusal with a sentence is said with role="alert".
 */
vi.mock("next/navigation", () => ({ useParams: () => ({ id: "s1" }), useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/components/experience/ExperienceModeProvider", () => ({ useExperienceMode: () => ({ isStandard: false, mode: "expert" }) }));
vi.mock("@/lib/hooks/useRemoteMacroMode", () => ({ useRemoteMacroMode: () => ({ enabled: false }) }));
vi.mock("@/lib/hooks/useCurrentUserId", () => ({ useCurrentUserId: () => "rep1" }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
const none = () => null;
for (const [path, name] of [
  ["@/components/layout/TopBar", "default"],
  ["@/components/sales-coach/SessionCoachTools", "SessionCoachTools"],
  ["@/components/sales-coach/SessionTranscript", "SessionTranscript"],
  ["@/components/sales-coach/PitchScorePanel", "PitchScorePanel"],
  ["@/components/sales-coach/SessionRecordingUpload", "SessionRecordingUpload"],
  ["@/components/sales-coach/LiveCoachingPanel", "LiveCoachingPanel"],
  ["@/components/sales-coach/RemoteCallPanel", "RemoteCallPanel"],
  ["@/components/sales-coach/FeedbackRequest", "FeedbackRequest"],
  ["@/components/sales-coach/FollowThroughPanel", "FollowThroughPanel"],
  ["@/components/remote-sales/RemoteCallComments", "RemoteCallComments"],
  ["@/components/remote-sales/MacroCallView", "MacroCallView"],
  ["@/components/remote-sales/CallPipelineLink", "CallPipelineLink"],
  ["@/components/remote-sales/CallNotes", "CallNotes"],
  ["@/components/sales-coach/StageChips", "StageChips"],
  ["@/components/sales-coach/TrackerHitChips", "TrackerHitChips"],
] as const) vi.doMock(path, () => ({ [name]: none }));

const SESSION = { id: "s1", status: "ended", context: "door", sessionKind: "sales", agentId: "rep1", startedAt: "2026-11-20T10:00:00Z", endedAt: "2026-11-20T10:10:00Z", outcome: "no_sale", clientLabel: null };
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const WHAT = "The prep";
const PREP = { hasContent: true, opening: "Start with the street.", likelyObjections: [], keyValue: "Speed.", failed: false };

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

function serve(post: () => Promise<Response>) {
  const state = { posts: 0 };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/coach/sales-session/s1") return json(200, { session: SESSION, transcript: [{ id: "t1", speaker: "agent", text: "hi", seq: 1 }] });
    if (url === "/api/coach/sales-session/s1/prep" && init?.method === "POST") { state.posts += 1; return post(); }
    if (url.includes("/review?")) return json(200, { review: null });
    return json(200, {});
  }));
  return state;
}
const prepButton = () => screen.findByRole("button", { name: /Prep me|Re-prep/ }) as Promise<HTMLButtonElement>;
async function show() {
  const { SessionDetailView } = await import("../SessionDetailView");
  render(<SessionDetailView module="sales_coach" />);
}

describe("Prep me when its answer was lost", () => {
  it("no answer holds Prep me with a status line until the route's minute plus the margin, then frees it with one alert; a typed question stays", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const state = serve(async () => { throw new TypeError("Failed to fetch"); });
    await show();
    fireEvent.change(await screen.findByLabelText("Your question"), { target: { value: "What am I selling?" } });
    fireEvent.click(await prepButton());
    const line = await screen.findByText(heldRunLine({ busy: false }, WHAT));
    expect(line.getAttribute("role")).toBe("status");
    await waitFor(async () => expect((await prepButton()).disabled).toBe(true));
    fireEvent.click(await prepButton());
    await act(async () => { vi.advanceTimersByTime(70_000); });
    expect((await prepButton()).disabled).toBe(true);
    expect(screen.queryByText(freedRunLine(WHAT))).toBeNull();
    await act(async () => { vi.advanceTimersByTime(6_000); });
    const freed = await screen.findByText(freedRunLine(WHAT));
    expect(freed.getAttribute("role")).toBe("alert");
    expect(screen.getAllByRole("alert").filter((n) => n.textContent === freedRunLine(WHAT))).toHaveLength(1);
    expect((await prepButton()).disabled).toBe(false);
    expect(state.posts).toBe(1);
    expect(screen.queryByText("Couldn't build the prep.")).toBeNull();
    expect((screen.getByLabelText("Your question") as HTMLInputElement).value).toBe("What am I selling?");
  });
  // Review round 48: a 504 is the platform stopping the run, which never released its claim, so Prep me stays held with
  // the stopped line until the claim is stale (claimStaleMs) plus the margin, not the route's minute.
  it("a 504 holds Prep me with the stopped line until the run claim is stale, then frees it", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const state = serve(async () => new Response("<html>timeout</html>", { status: 504 }));
    await show();
    fireEvent.click(await prepButton());
    // Built from lostAnswer's sentence, not heldRunLine, so a held line that lost its stopped words fails here.
    const stopped = stoppedRunLine(WHAT, "the button stays off");
    expect((await screen.findByText(stopped, { exact: false })).getAttribute("role")).toBe("status");
    await act(async () => { vi.advanceTimersByTime(60_000 + LOST_MARGIN_MS + 5_000); });
    expect((await prepButton()).disabled).toBe(true);
    expect(screen.getByText(stopped, { exact: false })).toBeTruthy();
    await act(async () => { vi.advanceTimersByTime(claimStaleMs(60) - 60_000 - 5_000 + 1_000); });
    expect((await screen.findByText(freedRunLine(WHAT))).getAttribute("role")).toBe("alert");
    expect((await prepButton()).disabled).toBe(false);
    expect(state.posts).toBe(1);
  });
  it("a gateway's error with no sentence holds it the same way", async () => {
    serve(async () => json(502, {}));
    await show();
    fireEvent.click(await prepButton());
    expect(await screen.findByText(heldRunLine({ busy: false }, WHAT))).toBeTruthy();
    expect((await prepButton()).disabled).toBe(true);
  });
  it("the route's busy answer holds it with the busy line, and pays for nothing more", async () => {
    const state = serve(async () => json(409, { error: "This is still being worked on. Check again in a minute.", building: true }));
    await show();
    fireEvent.click(await prepButton());
    expect((await screen.findByText(heldRunLine({ busy: true }, WHAT))).getAttribute("role")).toBe("status");
    expect((await prepButton()).disabled).toBe(true);
    fireEvent.click(await prepButton());
    expect(state.posts).toBe(1);
  });
  it("a refusal with a sentence is said as an alert and Prep me is free; an answer shows the prep", async () => {
    let answer = () => json(404, { error: "Session not found or not accessible." });
    serve(async () => answer());
    await show();
    fireEvent.click(await prepButton());
    expect((await screen.findByText("Session not found or not accessible.")).getAttribute("role")).toBe("alert");
    await waitFor(async () => expect((await prepButton()).disabled).toBe(false));
    answer = () => json(200, { prep: PREP });
    fireEvent.click(await prepButton());
    expect(await screen.findByText(/Start with the street\./)).toBeTruthy();
  });
});
