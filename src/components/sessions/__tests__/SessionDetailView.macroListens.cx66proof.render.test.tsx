// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, act } from "@testing-library/react";

/**
 * Cross-exam round 66, F2: "Its rep sees on this call that you listened" (LiveListen's own words; 0609's purpose, §A10).
 * In Macro Mode an ended remote call renders its own short page, which has no "Listened to live" line, so the rep who
 * opens their ended call never sees who listened to it live. The full page shows it; the Macro page must too.
 */
vi.mock("next/navigation", () => ({ useParams: () => ({ id: "s1" }), useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/components/experience/ExperienceModeProvider", () => ({ useExperienceMode: () => ({ isStandard: false, mode: "expert" }) }));
const macro = vi.hoisted(() => ({ on: true as boolean }));
vi.mock("@/lib/hooks/useRemoteMacroMode", () => ({ useRemoteMacroMode: () => ({ enabled: macro.on }) }));
vi.mock("@/lib/hooks/useCurrentUserId", () => ({ useCurrentUserId: () => "rep1" }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.doMock("@/components/remote-sales/CallLiveListens", () => ({ CallLiveListens: () => <p>LISTENED TO LIVE</p> }));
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
  ["@/components/remote-sales/MeetingDebrief", "MeetingDebrief"],
  ["@/components/remote-sales/HiddenCallNotice", "HiddenCallNotice"],
  ["@/components/remote-sales/CallPipelineLink", "CallPipelineLink"],
  ["@/components/remote-sales/CallNotes", "CallNotes"],
  ["@/components/sales-coach/TrackerHitChips", "TrackerHitChips"],
  ["@/components/sales-coach/StageChips", "StageChips"],
  ["@/components/remote-sales/ShareWithCustomer", "ShareWithCustomer"],
  ["@/components/remote-sales/TopicSections", "TopicSections"],
  ["@/components/remote-sales/CustomBriefs", "CustomBriefs"],
  ["@/components/remote-sales/CallContacts", "CallContacts"],
  ["@/components/sales-coach/FeedbackMark", "FeedbackMark"],
  ["@/components/sales-coach/SessionRecordingUpload", "SessionRecordingUpload"],
  ["@/components/sales-coach/LiveCoachingPanel", "LiveCoachingPanel"],
  ["@/components/remote-sales/LiveListen", "LiveListen"],
] as const) vi.doMock(path, () => ({ [name]: none }));
vi.mock("@/components/remote-sales/RecordingConsent", () => ({ ConsentStatus: () => null }));

const SESSION = { id: "s1", status: "ended", context: "phone", sessionKind: "sales", agentId: "rep1", startedAt: "2026-12-18T10:00:00Z", endedAt: "2026-12-18T10:30:00Z", outcome: null, clientLabel: "Pat", audioAssetUrl: null };
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
async function page() {
  vi.stubGlobal("fetch", vi.fn((url: string) => Promise.resolve(new Response(url === "/api/coach/sales-session/s1" ? JSON.stringify({ session: SESSION, transcript: [] }) : "{}"))));
  const { SessionDetailView } = await import("../SessionDetailView");
  render(<SessionDetailView module="remote_sales" />);
  await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
}

describe("cross-exam round 66 F2: the rep sees who listened live on their ended call", () => {
  it("full page (control): the line is there", async () => {
    macro.on = false;
    await page();
    expect(screen.queryByText("LISTENED TO LIVE")).toBeTruthy();
  });
  it("Macro Mode's ended-call page: the line is there too", async () => {
    macro.on = true;
    await page();
    expect(screen.queryByText("Start the next call")).toBeTruthy(); // the Macro page is the one drawn
    expect(screen.queryByText("LISTENED TO LIVE")).toBeTruthy();
  });
});
