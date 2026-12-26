// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
import { freedRunLine, heldRunLine } from "@/lib/http/usePaidRunHold";
import { readFileSync } from "node:fs";

/**
 * Sweep 2026-12-26 (Ask the coach, the same as Prep me below): Prep me is a paid AI run that is never stored. A lost answer said "Couldn't build the prep." and the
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
const WHAT = "The coach's answer";

afterEach(() => { window.sessionStorage.clear(); cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

function serve(post: () => Promise<Response>) {
  const state = { posts: 0 };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/coach/sales-session/s1") return json(200, { session: SESSION, transcript: [{ id: "t1", speaker: "agent", text: "hi", seq: 1 }] });
    if (url === "/api/coach/sales-session/s1/prep-qa" && init?.method === "POST") { state.posts += 1; return post(); }
    if (url.includes("/review?")) return json(200, { review: null });
    return json(200, {});
  }));
  return state;
}
async function show() {
  const { SessionDetailView } = await import("../SessionDetailView");
  render(<SessionDetailView module="sales_coach" />);
}

const askButton = () => screen.findByRole("button", { name: /^Ask$/ }) as Promise<HTMLButtonElement>;
async function type(q: string) {
  fireEvent.change(await screen.findByLabelText("Your question"), { target: { value: q } });
}

describe("Ask the coach when its answer was lost", () => {
  it("no answer holds Ask for that question with a status line, then frees it with one alert; the question stays", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const state = serve(async () => { throw new TypeError("Failed to fetch"); });
    await show();
    await type("What am I selling?");
    fireEvent.click(await askButton());
    const line = await screen.findByText(heldRunLine({ busy: false }, WHAT, "asking this again stays off"));
    expect(line.getAttribute("role")).toBe("status");
    await waitFor(async () => expect((await askButton()).disabled).toBe(true));
    fireEvent.click(await askButton());
    expect(state.posts).toBe(1);
    expect(screen.queryByText(/Couldn.t answer right now/)).toBeNull();
    await act(async () => { vi.advanceTimersByTime(80_000); });
    expect((await screen.findByText(freedRunLine(WHAT))).getAttribute("role")).toBe("alert");
    expect((await askButton()).disabled).toBe(false);
    expect((screen.getByLabelText("Your question") as HTMLInputElement).value).toBe("What am I selling?");
  });

  it("a 409 busy answer holds it, and another question is not held", async () => {
    serve(async () => json(409, { error: "This is still being worked on. Check again in a minute.", building: true }));
    await show();
    await type("What am I selling?");
    fireEvent.click(await askButton());
    expect((await screen.findByRole("status")).textContent).toContain("is already being written");
    await waitFor(async () => expect((await askButton()).disabled).toBe(true));
    await type("How do I open?");
    expect((await askButton()).disabled).toBe(false);
  });

  it("a refusal says the route's sentence with role alert", async () => {
    serve(async () => json(404, { error: "Session not found or not accessible." }));
    await show();
    await type("What am I selling?");
    fireEvent.click(await askButton());
    expect((await screen.findByText("Session not found or not accessible.")).getAttribute("role")).toBe("alert");
  });

  it("an answer shows as before", async () => {
    serve(async () => json(200, { result: { answer: "You sell fiber.", hasAnswer: true, failed: false } }));
    await show();
    await type("What am I selling?");
    fireEvent.click(await askButton());
    expect(await screen.findByText("You sell fiber.")).toBeTruthy();
  });

  it("the hold's window is the prep-qa route's own maxDuration", () => {
    const view = readFileSync("src/components/sessions/SessionDetailView.tsx", "utf8");
    const route = readFileSync("src/app/api/coach/sales-session/[id]/prep-qa/route.ts", "utf8");
    expect(Number(view.match(/const PREP_QA_MAX_S = (\d+);/)?.[1])).toBe(Number(route.match(/export const maxDuration = (\d+);/)?.[1]));
  });
});
