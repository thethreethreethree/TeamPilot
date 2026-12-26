// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { claimStaleMs, LOST_MARGIN_MS } from "@/lib/http/lostAnswer";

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

afterEach(() => { window.sessionStorage.clear(); cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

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
/** The connection dropped after the review route's whole time had passed (review round 41). */
const droppedLate = async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.now() + 10 * 60_000);
  throw new TypeError("Failed to fetch");
};
/**
 * A 2xx whose body was cut off: the function answered and released its claim, so a read is trusted at once. Since review
 * round 48 a 504 is held until the review's run claim goes stale, so tests that used a 504 for "it stopped" use this.
 */
const cutOff = async () => new Response('{"review":{"hasSig', { status: 200 });
const generateButton = () => screen.findByRole("button", { name: /(Re)?[Gg]enerate growth review/ });

describe("Generate growth review when its answer was lost", () => {
  // Review round 43: a review already being written answers 409 building. Generate again from there paid twice once that
  // review landed; the sentence now shows with a Check again that only reads, and Generate waits.
  it("a review already being written: its sentence, Check again that only reads, and the review once it lands", async () => {
    const BUSY = "This is still being worked on. Check again in a minute.";
    const state = serve({ first: null, post: async () => json(409, { error: BUSY, building: true }), reads: [() => json(200, { review: null }), () => json(200, { review: R1 })] });
    const { SessionDetailView } = await import("../SessionDetailView");
    render(<SessionDetailView module="sales_coach" />);
    fireEvent.click(await generateButton());
    const line = (await screen.findByText(BUSY)).closest('[role="status"]') as HTMLElement;
    expect(line).toBeTruthy();
    expect(state.reads).toBe(0);
    expect(screen.queryByText(/may still be being written|may have been written/)).toBeNull();
    expect(((screen.getByRole("button", { name: /Generate growth review/ })) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    await within(line).findByText(/Nothing new yet\./);
    expect(((screen.getByRole("button", { name: /Generate growth review/ })) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    expect(await screen.findByText("You named the street first.")).toBeTruthy();
    expect(screen.queryByText(BUSY)).toBeNull();
    // The other run wrote it, not this press: no note that the server wrote this press's review (review round 45).
    expect(screen.queryByText("The review the server wrote is shown below.")).toBeNull();
    expect(state.posts).toBe(1);
  });

  it("a review already being written whose check cannot read: the busy line's own Try again, and Generate waits", async () => {
    const BUSY = "This is still being worked on. Check again in a minute.";
    const state = serve({ first: null, post: async () => json(409, { error: BUSY, building: true }), reads: [() => json(500, {})] });
    const { SessionDetailView } = await import("../SessionDetailView");
    render(<SessionDetailView module="sales_coach" />);
    fireEvent.click(await generateButton());
    const line = (await screen.findByText(BUSY)).closest('[role="status"]') as HTMLElement;
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    const said = await screen.findByText(/^Couldn't check whether the run already going has saved anything\./);
    expect(said.closest('[role="alert"]')).toBeTruthy();
    expect(screen.queryByText(/may have been written\. Use Try again to read it/)).toBeNull();
    expect(((screen.getByRole("button", { name: /Generate growth review/ })) as HTMLButtonElement).disabled).toBe(true);
    expect(state.posts).toBe(1);
  });

  it("a review already being written, checked after its time is up with nothing new: Generate comes back with its own line", async () => {
    const BUSY = "This is still being worked on. Check again in a minute.";
    serve({ first: null, post: async () => json(409, { error: BUSY, building: true }), reads: [() => json(200, { review: null })] });
    const { SessionDetailView } = await import("../SessionDetailView");
    render(<SessionDetailView module="sales_coach" />);
    fireEvent.click(await generateButton());
    const line = (await screen.findByText(BUSY)).closest('[role="status"]') as HTMLElement;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 10 * 60_000);
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    expect((await screen.findByText("Nothing new has been saved yet. You can run it again; if the earlier run is still going, you will be told, and nothing is run twice.")).closest('[role="alert"]')).toBeTruthy();
    await waitFor(() => expect(((screen.getByRole("button", { name: /Generate growth review/ })) as HTMLButtonElement).disabled).toBe(false));
  });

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
    serve({ first: null, post: droppedLate, reads: [() => json(200, { review: null })] });
    const { SessionDetailView } = await import("../SessionDetailView");
    render(<SessionDetailView module="sales_coach" />);
    fireEvent.click(await generateButton());
    expect(await screen.findByText(/no new review was saved/)).toBeTruthy();
    expect(((await generateButton()) as HTMLButtonElement).disabled).toBe(false);
  });

  it("regenerating: reading back the same old review is not taken as a new one", async () => {
    serve({ first: R1, post: droppedLate, reads: [() => json(200, { review: R1 })] });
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

/**
 * Review round 41: the review route runs for up to 300 s, so a lost answer read straight away usually finds nothing yet:
 * that is "may still be being written", held behind Check again. After a failed read, the review's own Try again
 * replaces the page's "may have been written" line with what the read showed. A 2xx cut off keeps the review on screen
 * and reads it back. The saved review's reordered keys do not make the same review look new.
 */
describe("Generate growth review: a lost run that may still be going", () => {
  it("too soon: held behind Check again; after the route's time a read showing nothing frees the button", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const state = serve({ first: null, post: dropped, reads: [() => json(200, { review: null })] });
    const { SessionDetailView } = await import("../SessionDetailView");
    render(<SessionDetailView module="sales_coach" />);
    fireEvent.click(await generateButton());
    const line = (await screen.findByText(/the review may still be being written\. Use Check again/)).closest('[role="status"]') as HTMLElement;
    expect(screen.queryByText(/no new review was saved/)).toBeNull();
    await waitFor(() => expect(((screen.getByRole("button", { name: /Generate growth review/ })) as HTMLButtonElement).disabled).toBe(true));
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    await within(line).findByText(/Nothing new yet\./);
    vi.setSystemTime(Date.now() + 6 * 60_000);
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    expect(await screen.findByText(/no new review was saved/)).toBeTruthy();
    await waitFor(() => expect(((screen.getByRole("button", { name: /Generate growth review/ })) as HTMLButtonElement).disabled).toBe(false));
    expect(state.posts).toBe(1);
  });

  it("a 504 and a failed read: the review's Try again replaces the page line when it shows the review", async () => {
    serve({ first: null, post: async () => new Response("<html>timeout</html>", { status: 504 }), reads: [() => json(500, {}), () => json(200, { review: R1 })] });
    const { SessionDetailView } = await import("../SessionDetailView");
    render(<SessionDetailView module="sales_coach" />);
    fireEvent.click(await generateButton());
    await screen.findByText(/may have been written\. Use Try again to read it/);
    const line = (await screen.findByText(/Couldn.t load this call.s review/)).closest('[role="alert"]') as HTMLElement;
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("You named the street first.")).toBeTruthy();
    expect(screen.queryByText(/may have been written/)).toBeNull();
    expect(screen.getByText("The review the server wrote is shown below.").getAttribute("role")).toBe("status");
  });

  it("a 2xx cut off and a failed read: the review's Try again showing nothing says so plainly", async () => {
    serve({ first: null, post: cutOff, reads: [() => json(500, {}), () => json(200, { review: null })] });
    const { SessionDetailView } = await import("../SessionDetailView");
    render(<SessionDetailView module="sales_coach" />);
    fireEvent.click(await generateButton());
    await screen.findByText(/may have been written\. Use Try again to read it/);
    const line = (await screen.findByText(/Couldn.t load this call.s review/)).closest('[role="alert"]') as HTMLElement;
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/no new review was saved/)).toBeTruthy();
    expect(screen.queryByText(/may have been written/)).toBeNull();
  });

  it("a 2xx cut off keeps the review on screen and reads it back", async () => {
    const state = serve({ first: R1, post: async () => new Response('{"review":{"hasSig', { status: 200 }), reads: [() => json(200, { review: R1 })] });
    const { SessionDetailView } = await import("../SessionDetailView");
    render(<SessionDetailView module="sales_coach" />);
    fireEvent.click(await screen.findByRole("button", { name: /Regenerate growth review/ }));
    expect(await screen.findByText(/no new review was saved/)).toBeTruthy();
    expect(screen.getByText("You named the street first.")).toBeTruthy();
    expect(state.reads).toBe(1);
  });

  it("regenerating: the same review read back with its keys reordered is not a new one", async () => {
    const back = { closing: R1.closing, growthAreas: [], strengths: [{ example: "On Maple.", point: "You named the street first." }], hasSignal: true };
    serve({ first: R1, post: cutOff, reads: [() => json(200, { review: back })] });
    const { SessionDetailView } = await import("../SessionDetailView");
    render(<SessionDetailView module="sales_coach" />);
    fireEvent.click(await screen.findByRole("button", { name: /Regenerate growth review/ }));
    expect(await screen.findByText(/no new review was saved/)).toBeTruthy();
  });
});

/**
 * Review round 48: a 504 means the platform stopped the review at its maxDuration (300 s), so the function never released
 * its run claim, and a press before the claim goes stale (claimStaleMs) is refused as busy. Generate stays held, with a
 * line that says the review stopped, until that window plus the margin has passed since the press.
 */
describe("Generate growth review: a run the platform stopped", () => {
  const T0 = new Date("2026-12-26T10:00:00Z").getTime();
  const gateway = async () => new Response("<html>timeout</html>", { status: 504 });
  const genDisabled = () => ((screen.getByRole("button", { name: /Generate growth review/ })) as HTMLButtonElement).disabled;

  it("stays held with the stopped line past the route's time, and frees once the claim is stale", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    const state = serve({ first: null, post: gateway, reads: [() => json(200, { review: null })] });
    const { SessionDetailView, REVIEW_STOPPED } = await import("../SessionDetailView");
    render(<SessionDetailView module="sales_coach" />);
    fireEvent.click(await generateButton());
    const first = (await screen.findByText(REVIEW_STOPPED, { exact: false })).closest('[role="status"]') as HTMLElement;
    expect(first).toBeTruthy();
    expect(first.textContent).toContain(`${REVIEW_STOPPED} It comes back`);
    expect(screen.queryByText(/may still be being written/)).toBeNull();
    await waitFor(() => expect(genDisabled()).toBe(true));
    // A reload inside the hold (review round 49): still held with the stopped line, and nothing more is paid for.
    cleanup();
    render(<SessionDetailView module="sales_coach" />);
    const line = (await screen.findByText(REVIEW_STOPPED, { exact: false })).closest('[role="status"]') as HTMLElement;
    expect(line).toBeTruthy();
    await waitFor(() => expect(genDisabled()).toBe(true));
    for (const t of [300_000 + LOST_MARGIN_MS + 5_000, claimStaleMs(300) + LOST_MARGIN_MS - 1]) {
      vi.setSystemTime(T0 + t);
      fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
      await within(line).findByRole("button", { name: "Check again" });
      expect(line.textContent).toContain(`${REVIEW_STOPPED} It comes back`);
      expect(line.textContent).toContain("Nothing new yet.");
      expect(genDisabled()).toBe(true);
    }
    vi.setSystemTime(T0 + claimStaleMs(300) + LOST_MARGIN_MS);
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    expect(await screen.findByText(/no new review was saved/)).toBeTruthy();
    await waitFor(() => expect(genDisabled()).toBe(false));
    expect(screen.queryByText(REVIEW_STOPPED, { exact: false })).toBeNull();
    expect(state.posts).toBe(1);
  });

  it("a 504 and a failed read: the review's Try again showing nothing holds with the stopped line, not a free button", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    serve({ first: null, post: gateway, reads: [() => json(500, {}), () => json(200, { review: null })] });
    const { SessionDetailView, REVIEW_STOPPED } = await import("../SessionDetailView");
    render(<SessionDetailView module="sales_coach" />);
    fireEvent.click(await generateButton());
    await screen.findByText(/may have been written\. Use Try again to read it/);
    const line = (await screen.findByText(/Couldn.t load this call.s review/)).closest('[role="alert"]') as HTMLElement;
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect((await screen.findByText(REVIEW_STOPPED, { exact: false })).closest('[role="status"]')).toBeTruthy();
    expect(screen.queryByText(/no new review was saved/)).toBeNull();
    expect(genDisabled()).toBe(true);
  });
});
