// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";

/**
 * (sweep 2026-12-26) the coach's read of a call's why is a paid AI run, saved once per outcome. When its answer was lost
 * the page said "Couldn't generate the why." and the button asked again, paying twice. Now the saved read is read back
 * first, and every "Get the coach's read" is held until it shows or the route's time is up. What was typed stays.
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
vi.mock("@/components/remote-sales/RecordingConsent", () => ({ ConsentStatus: () => null }));

const PRESS = Date.parse("2026-12-26T12:00:00Z");
const SESSION = { id: "s1", status: "ended", context: "door", sessionKind: "sales", agentId: "rep1", startedAt: "2026-11-20T10:00:00Z", endedAt: "2026-11-20T10:10:00Z", outcome: "no_sale", clientLabel: null };
const READ = { hasSignal: true, primaryDriver: "Price came before value.", evidence: [], repInputReflection: "", alternativeRead: null, failed: false };
const HYP = "They were not the decision maker.";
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
function serve(opts: { posts: Answer[]; reads: Answer[] }) {
  const state = { posts: 0, reads: 0 };
  let loaded = false;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/coach/sales-session/s1") return json({ session: SESSION, transcript: [{ id: "t1", speaker: "agent", text: "hi", seq: 1 }] });
    if (url.endsWith("/why") && init?.method === "POST") return opts.posts[Math.min(state.posts++, opts.posts.length - 1)]!();
    if (url.endsWith("/why")) {
      if (!loaded) {
        loaded = true;
        return json({ outcome: "no_sale", repHypothesis: null, systemWhy: null });
      }
      return opts.reads[Math.min(state.reads++, opts.reads.length - 1)]!();
    }
    return json({});
  }));
  return state;
}
const askButton = () => screen.getByRole("button", { name: /Get the coach.s read/ }) as HTMLButtonElement;

async function ask() {
  const { SessionDetailView } = await import("../SessionDetailView");
  render(<SessionDetailView module="sales_coach" />);
  fireEvent.change(await screen.findByPlaceholderText("Your honest read — even a hunch."), { target: { value: HYP } });
  fireEvent.click(askButton());
}

describe("the coach's read of a call's why, when the answer was lost", () => {
  it("is held behind a read-only Check again; the typed read stays", async () => {
    vi.spyOn(Date, "now").mockImplementation(() => PRESS);
    const { WHY_RUNNING } = await import("../SessionDetailView");
    const st = serve({ posts: [dropped], reads: [() => json({ outcome: "no_sale", repHypothesis: null, systemWhy: null })] });
    await ask();
    expect((await screen.findByText(WHY_RUNNING)).closest("[role=status]")).toBeTruthy();
    expect(askButton().disabled).toBe(true);
    expect((screen.getByPlaceholderText("Your honest read — even a hunch.") as HTMLTextAreaElement).value).toBe(HYP);
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText(/Nothing new yet\./)).toBeTruthy();
    expect(st.posts).toBe(1);
    expect(screen.queryByText("Couldn't generate the why.")).toBeNull();
  });

  it("a read saved since the press is shown", async () => {
    vi.spyOn(Date, "now").mockImplementation(() => PRESS);
    serve({ posts: [() => new Response("", { status: 504 })], reads: [() => json({ outcome: "no_sale", repHypothesis: HYP, systemWhy: READ, systemWhyAt: "2026-12-26T12:00:20Z" })] });
    await ask();
    expect(await screen.findByText("Price came before value.")).toBeTruthy();
    expect(screen.getByText(HYP)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Get the coach.s read/ })).toBeNull();
  });

  it("past the route's time with a clean read and none saved, the ask is offered again anyway and sends once more", async () => {
    let now = PRESS;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const { WHY_FREED, WHY_RUNNING } = await import("../SessionDetailView");
    const st = serve({ posts: [dropped, () => json({ repHypothesis: HYP, systemWhy: READ })], reads: [() => json({ outcome: "no_sale", repHypothesis: HYP, systemWhy: null })] });
    await ask();
    expect(await screen.findByText(WHY_RUNNING)).toBeTruthy();
    now += 75_001;
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect((await screen.findByText(WHY_FREED)).closest("[role=status]")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Get the coach's read again anyway" }));
    expect(await screen.findByText("Price came before value.")).toBeTruthy();
    expect(st.posts).toBe(2);
  });

  it("a read that fails holds the ask behind Try again, which only reads; a second failure says it still did not load", async () => {
    vi.spyOn(Date, "now").mockImplementation(() => PRESS + 100_000);
    const { WHY_UNREAD } = await import("../SessionDetailView");
    const st = serve({ posts: [dropped], reads: [() => json({}, 500)] });
    await ask();
    const line = (await screen.findByText(WHY_UNREAD)).closest("[role=alert]") as HTMLElement;
    expect(askButton().disabled).toBe(true);
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/It still did not load\./)).toBeTruthy();
    await waitFor(() => expect(st.reads).toBe(2));
    expect(st.posts).toBe(1);
  });
});

// Review round 48: a 504 says the platform stopped the run before it let go of its claim, so the button stays held,
// saying it stopped, until the claim has gone stale (maxDuration + 60 s + 15 s from the press), not just the route's time.
describe("the coach's read of a call's why that the platform stopped (504)", () => {
  it("says it stopped and stays held past the route's time, until the server has let go of the run", async () => {
    let now = PRESS;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const { WHY_FREED, WHY_STOPPED } = await import("../SessionDetailView");
    const st = serve({ posts: [() => new Response("", { status: 504 }), () => json({ repHypothesis: HYP, systemWhy: READ })], reads: [() => json({ outcome: "no_sale", repHypothesis: HYP, systemWhy: null })] });
    await ask();
    expect((await screen.findByText(WHY_STOPPED, { exact: false })).closest("[role=status]")).toBeTruthy();
    expect(askButton().disabled).toBe(true);
    // A reload inside the hold (review round 49): still held, saying when it comes back, and judged from the real press.
    expect(document.body.textContent).toContain(`${WHY_STOPPED} It comes back`);
    cleanup();
    const { SessionDetailView } = await import("../SessionDetailView");
    render(<SessionDetailView module="sales_coach" />);
    expect((await screen.findByText(WHY_STOPPED, { exact: false })).closest("[role=status]")).toBeTruthy();
    expect(askButton().disabled).toBe(true);
    now = PRESS + (60 + 15 + 5) * 1000;
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText(/Nothing new yet\./)).toBeTruthy();
    expect(document.body.textContent).toContain(WHY_STOPPED);
    expect(screen.queryByText(WHY_FREED)).toBeNull();
    expect(askButton().disabled).toBe(true);
    now = PRESS + (60 + 60 + 15) * 1000 + 1;
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect((await screen.findByText(WHY_FREED)).closest("[role=status]")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Get the coach's read again anyway" }));
    expect(await screen.findByText("Price came before value.")).toBeTruthy();
    expect(st.posts).toBe(2);
  });
});
