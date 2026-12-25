// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, act } from "@testing-library/react";

/**
 * Dial from EloState (D13): the Call panel opens the call's page with ?dialed=1 as the call ends, seconds before the
 * phone line delivers the recording. The page waits for it (no upload, no live recorder that would add a second
 * transcript), checks every 10 seconds, shows the transcript when it lands, and after 5 minutes offers the upload.
 */
vi.mock("next/navigation", () => ({ useParams: () => ({ id: "s1" }), useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/components/experience/ExperienceModeProvider", () => ({ useExperienceMode: () => ({ isStandard: false, mode: "expert" }) }));
vi.mock("@/lib/hooks/useRemoteMacroMode", () => ({ useRemoteMacroMode: () => ({ enabled: false }) }));
vi.mock("@/lib/hooks/useCurrentUserId", () => ({ useCurrentUserId: () => "rep1" }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
const stage: { fire: null | (() => void) } = { fire: null };
vi.mock("@/components/sales-coach/StageChips", () => ({
  StageChips: ({ onChange }: { onChange?: () => void }) => {
    stage.fire = onChange ?? null;
    return null;
  },
}));
const none = () => null;
for (const [path, name] of [
  ["@/components/layout/TopBar", "default"],
  ["@/components/sales-coach/SessionCoachTools", "SessionCoachTools"],
  ["@/components/sales-coach/SessionTranscript", "SessionTranscript"],
  ["@/components/sales-coach/PitchScorePanel", "PitchScorePanel"],
  ["@/components/sales-coach/RemoteCallPanel", "RemoteCallPanel"],
  ["@/components/sales-coach/FeedbackRequest", "FeedbackRequest"],
  ["@/components/sales-coach/FollowThroughPanel", "FollowThroughPanel"],
  ["@/components/remote-sales/RemoteCallComments", "RemoteCallComments"],
  ["@/components/remote-sales/MacroCallView", "MacroCallView"],
  ["@/components/remote-sales/CallPipelineLink", "CallPipelineLink"],
  ["@/components/remote-sales/CallNotes", "CallNotes"],
  ["@/components/sales-coach/TrackerHitChips", "TrackerHitChips"],
  ["@/components/remote-sales/ShareWithCustomer", "ShareWithCustomer"],
  ["@/components/remote-sales/TopicSections", "TopicSections"],
  ["@/components/remote-sales/CustomBriefs", "CustomBriefs"],
  ["@/components/remote-sales/CallContacts", "CallContacts"],
  ["@/components/sales-coach/FeedbackMark", "FeedbackMark"],
] as const) vi.doMock(path, () => ({ [name]: none }));
// The re-reads each panel is given, so a test can call them as the panel does when a lost transcript arrives.
const given: { upload: null | (() => unknown); live: null | (() => unknown) } = { upload: null, live: null };
vi.doMock("@/components/sales-coach/SessionRecordingUpload", () => ({
  SessionRecordingUpload: ({ onTranscriptArrived }: { onTranscriptArrived?: () => unknown }) => {
    given.upload = onTranscriptArrived ?? null;
    return <p>UPLOAD BOX</p>;
  },
}));
vi.doMock("@/components/sales-coach/LiveCoachingPanel", () => ({
  LiveCoachingPanel: ({ onTranscriptArrived }: { onTranscriptArrived?: () => unknown }) => {
    given.live = onTranscriptArrived ?? null;
    return <p>LIVE RECORDER</p>;
  },
}));
vi.mock("@/components/remote-sales/RecordingConsent", () => ({ ConsentStatus: () => null }));

const SESSION = { id: "s1", status: "active", context: "phone", sessionKind: "sales", agentId: "rep1", startedAt: "2026-12-18T10:00:00Z", endedAt: null, outcome: null, clientLabel: "Pat", audioAssetUrl: null };
const res = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status }));
let lines: unknown[] = [];
let sessionReads = 0;
function stub() {
  vi.stubGlobal("fetch", vi.fn((url: string) => {
    if (url === "/api/coach/sales-session/s1") {
      sessionReads++;
      return res(200, { session: SESSION, transcript: lines });
    }
    return res(200, {});
  }));
}
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  window.history.replaceState(null, "", "/");
  lines = [];
  sessionReads = 0;
});

// Review round 42, SDV1: a transcript that arrives after a lost answer is shown by reading the call again in place.
describe("a transcript that arrives after a lost answer", () => {
  it.each(["live", "upload"] as const)("the %s panel's Show the transcript reads the call again and shows it", async (panel) => {
    given.upload = null;
    given.live = null;
    stub();
    const { SessionDetailView } = await import("../SessionDetailView");
    render(<SessionDetailView module="remote_sales" />);
    expect(await screen.findByText("UPLOAD BOX")).toBeTruthy();
    const reread = given[panel];
    expect(typeof reread).toBe("function");
    const before = sessionReads;
    lines = [{ id: "l1", seq: 0, speaker: "agent", text: "Hello there" }];
    await act(async () => { await reread!(); });
    expect(sessionReads).toBe(before + 1);
    expect(screen.queryByText("UPLOAD BOX")).toBeNull();
  });
});

describe("a call dialed from EloState, before its recording lands", () => {
  it("without ?dialed the page offers the upload and the live recorder as before", async () => {
    stub();
    const { SessionDetailView } = await import("../SessionDetailView");
    render(<SessionDetailView module="remote_sales" />);
    expect(await screen.findByText("UPLOAD BOX")).toBeTruthy();
    expect(screen.queryByText(/on its way from the phone line/)).toBeNull();
  });

  it("with ?dialed=1 it waits, hides the upload and the recorder, and shows the transcript once it lands", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    window.history.replaceState(null, "", "/dashboard/remote-sales/calls/s1?dialed=1");
    stub();
    const { SessionDetailView } = await import("../SessionDetailView");
    render(<SessionDetailView module="remote_sales" />);
    expect(await screen.findByText(/on its way from the phone line/)).toBeTruthy();
    expect(screen.queryByText("UPLOAD BOX")).toBeNull();
    expect(screen.queryByText("LIVE RECORDER")).toBeNull();
    lines = [{ id: "l1", speaker: "agent", text: "hello from the line", seq: 1 }];
    const before = sessionReads;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(sessionReads).toBeGreaterThan(before);
    // Date is faked here, so flush the reload's promises directly rather than through waitFor's clock.
    for (let i = 0; i < 5; i++) await act(async () => { await Promise.resolve(); });
    expect(screen.queryByText(/on its way from the phone line/)).toBeNull();
    expect(sessionReads).toBeGreaterThanOrEqual(before + 2);
  });

  it("after 5 minutes with nothing, it says the recording hasn't arrived and offers the upload", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    window.history.replaceState(null, "", "/dashboard/remote-sales/calls/s1?dialed=1");
    stub();
    const { SessionDetailView } = await import("../SessionDetailView");
    render(<SessionDetailView module="remote_sales" />);
    expect(await screen.findByText(/on its way from the phone line/)).toBeTruthy();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5 * 60_000 + 10_000);
    });
    expect(await screen.findByText(/hasn.t arrived from the phone line/)).toBeTruthy();
    expect(screen.getByText("UPLOAD BOX")).toBeTruthy();
  });

  it("when the recording is saved but its transcript is slow, the timeout says so rather than that nothing arrived", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    window.history.replaceState(null, "", "/dashboard/remote-sales/calls/s1?dialed=1");
    vi.stubGlobal("fetch", vi.fn((url: string) => {
      if (url === "/api/coach/sales-session/s1") {
        sessionReads++;
        // Saved after the page opened: the first read has no audio, later checks do.
        return res(200, { session: { ...SESSION, audioAssetUrl: sessionReads > 1 ? "assets-v1/c/2026/12/a.mp3" : null }, transcript: [] });
      }
      return res(200, {});
    }));
    const { SessionDetailView } = await import("../SessionDetailView");
    render(<SessionDetailView module="remote_sales" />);
    expect(await screen.findByText(/on its way from the phone line/)).toBeTruthy();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5 * 60_000 + 10_000);
    });
    for (let i = 0; i < 5; i++) await act(async () => { await Promise.resolve(); });
    expect(screen.getByRole("alert").textContent).toMatch(/recording is saved; its transcript is taking longer/);
    expect(screen.queryByText(/hasn.t arrived/)).toBeNull();
  });
});
