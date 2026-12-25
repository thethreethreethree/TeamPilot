// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";

/**
 * 2026-11-23 sweep: on a call's page, a failed read of its review offered "Generate growth review" (a paid run) over a
 * review that existed, and a failed read of the rep's own "why" reopened the composer for a second permanent one.
 * Each part now says it couldn't load; the paid button is held until a refresh.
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

/** Sweep 2026-12-25: a growth review is a paid AI run that is saved. When its answer was lost, the page said "Couldn't
 *  reach the server" and offered the run again, so a second paid review could be written over the first. Now the saved
 *  review is read first. */
const SESSION = { id: "s1", status: "ended", context: "door", sessionKind: "sales", agentId: "rep1", startedAt: "2026-11-20T10:00:00Z", endedAt: "2026-11-20T10:10:00Z", outcome: "no_sale", clientLabel: null };
const R1 = { hasSignal: true, strengths: [{ point: "You named the street first.", example: "On Maple." }], growthAreas: [], closing: "Ask the price question sooner." };
const R2 = { hasSignal: true, strengths: [{ point: "You let the silence work.", example: "After the price." }], growthAreas: [], closing: "Keep the second question short." };
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function serve(opts: { first: unknown; post: () => Promise<Response>; reads: Array<() => Response> }) {
  const state = { posts: 0, reads: 0 };
  let loaded = false;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/coach/sales-session/s1") return json(200, { session: SESSION, transcript: [{ id: "t1", speaker: "agent", text: "hi", seq: 1 }] });
    if (url === "/api/coach/sales-session/review" && init?.method === "POST") { state.posts += 1; return opts.post(); }
    if (url.includes("/review?")) {
      if (!loaded) { loaded = true; return json(200, { review: opts.first }); }
      const r = opts.reads[Math.min(state.reads, opts.reads.length - 1)];
      state.reads += 1;
      return r!();
    }
    return json(200, {});
  }));
  return state;
}
const dropped = async () => { throw new TypeError("Failed to fetch"); };
const generateButton = () => screen.findByRole("button", { name: /(Re)?[Gg]enerate growth review/ });

describe("Generate growth review when its answer was lost", () => {
  it("no answer, and the review was saved: it is shown and nothing runs twice", async () => {
    const state = serve({ first: null, post: dropped, reads: [() => json(200, { review: R1 })] });
    const { SessionDetailView } = await import("../SessionDetailView");
    render(<SessionDetailView module="sales_coach" />);
    fireEvent.click(await generateButton());
    expect(await screen.findByText("You named the street first.")).toBeTruthy();
    expect(state.posts).toBe(1);
    expect(screen.queryByText(/reach the server/)).toBeNull();
  });

  it("a gateway timeout and a failed read: the button is held behind Try again, which shows the saved review", async () => {
    const state = serve({ first: null, post: async () => new Response("<html>timeout</html>", { status: 504 }), reads: [() => json(500, {}), () => json(200, { review: R1 })] });
    const { SessionDetailView } = await import("../SessionDetailView");
    render(<SessionDetailView module="sales_coach" />);
    fireEvent.click(await generateButton());
    expect(await screen.findByText(/may have been written\. Use Try again to read it/)).toBeTruthy();
    await waitFor(() => expect(((screen.getByRole("button", { name: /Generate growth review/ })) as HTMLButtonElement).disabled).toBe(true));
    const line = (await screen.findByText(/Couldn.t load this call.s review/)).closest('[role="alert"]') as HTMLElement;
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("You named the street first.")).toBeTruthy();
    expect(state.posts).toBe(1);
  });

  it("no answer, and the read shows no new review: says so and the button stays free", async () => {
    serve({ first: null, post: dropped, reads: [() => json(200, { review: null })] });
    const { SessionDetailView } = await import("../SessionDetailView");
    render(<SessionDetailView module="sales_coach" />);
    fireEvent.click(await generateButton());
    expect(await screen.findByText(/no new review was saved/)).toBeTruthy();
    expect(((await generateButton()) as HTMLButtonElement).disabled).toBe(false);
  });

  it("regenerating: reading back the same old review is not taken as a new one", async () => {
    serve({ first: R1, post: dropped, reads: [() => json(200, { review: R1 })] });
    const { SessionDetailView } = await import("../SessionDetailView");
    render(<SessionDetailView module="sales_coach" />);
    fireEvent.click(await screen.findByRole("button", { name: /Regenerate growth review/ }));
    expect(await screen.findByText(/no new review was saved/)).toBeTruthy();
  });

  it("regenerating: a different review read back is shown", async () => {
    serve({ first: R1, post: dropped, reads: [() => json(200, { review: R2 })] });
    const { SessionDetailView } = await import("../SessionDetailView");
    render(<SessionDetailView module="sales_coach" />);
    fireEvent.click(await screen.findByRole("button", { name: /Regenerate growth review/ }));
    expect(await screen.findByText("You let the silence work.")).toBeTruthy();
  });

  it("a refusal that says why shows the route's sentence and reads nothing back", async () => {
    const state = serve({ first: null, post: async () => json(422, { error: "This call has no transcript to review yet." }), reads: [() => json(200, { review: R1 })] });
    const { SessionDetailView } = await import("../SessionDetailView");
    render(<SessionDetailView module="sales_coach" />);
    fireEvent.click(await generateButton());
    expect(await screen.findByText("This call has no transcript to review yet.")).toBeTruthy();
    expect(state.reads).toBe(0);
  });
});
