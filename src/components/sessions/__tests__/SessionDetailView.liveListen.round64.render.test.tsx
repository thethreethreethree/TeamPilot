// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, act } from "@testing-library/react";

/**
 * Cross-exam round 64 (mutations S1, S2): Listen is on the page only for someone watching another rep's remote call
 * while it is live: not for the rep on it, not on an ended call, not on a door call.
 */
vi.mock("next/navigation", () => ({ useParams: () => ({ id: "s1" }), useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/components/experience/ExperienceModeProvider", () => ({ useExperienceMode: () => ({ isStandard: false, mode: "expert" }) }));
vi.mock("@/lib/hooks/useRemoteMacroMode", () => ({ useRemoteMacroMode: () => ({ enabled: false }) }));
const who = vi.hoisted(() => ({ id: "mgr1" }));
vi.mock("@/lib/hooks/useCurrentUserId", () => ({ useCurrentUserId: () => who.id }));
vi.doMock("@/components/remote-sales/LiveListen", () => ({ LiveListen: () => <p>LISTEN PANEL</p> }));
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

let session: Record<string, unknown> = {};
function stub() {
  vi.stubGlobal("fetch", vi.fn((url: string) => (url === "/api/coach/sales-session/s1" ? Promise.resolve(new Response(JSON.stringify({ session, transcript: [] }))) : Promise.resolve(new Response("{}")))));
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const BASE = { id: "s1", status: "active", context: "phone", sessionKind: "sales", agentId: "rep1", startedAt: "2026-12-18T10:00:00Z", endedAt: null, outcome: null, clientLabel: "Pat", audioAssetUrl: null };
async function page(over: Record<string, unknown>, me: string) {
  who.id = me;
  session = { ...BASE, ...over };
  stub();
  const { SessionDetailView } = await import("../SessionDetailView");
  render(<SessionDetailView module="remote_sales" />);
  await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
}

describe("Listen on a call's page", () => {
  it("a manager watching a rep's live remote call has it", async () => {
    await page({}, "mgr1");
    expect(screen.getByText("LISTEN PANEL")).toBeTruthy();
  });
  it("the rep on the call does not", async () => {
    await page({}, "rep1");
    expect(screen.queryByText("LISTEN PANEL")).toBeNull();
  });
  it("an ended call does not", async () => {
    await page({ status: "ended", endedAt: "2026-12-18T10:30:00Z" }, "mgr1");
    expect(screen.queryByText("LISTEN PANEL")).toBeNull();
  });
  it("a door call does not", async () => {
    await page({ context: "door" }, "mgr1");
    expect(screen.queryByText("LISTEN PANEL")).toBeNull();
  });
});
