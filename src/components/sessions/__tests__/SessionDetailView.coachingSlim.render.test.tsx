// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

/**
 * Coaching vs Action (founder revision 2026-12-13; picker decision the same day): a rep in Coaching opening a finished
 * call sees the player, transcript, Pitch Score and the comments they received; Make private is in a More menu; the
 * other tools are hidden, and "Show all tools" opens them. A manager, or a rep whose role is still loading, is unchanged.
 */
const macro = vi.hoisted(() => ({ on: false }));
const lead = vi.hoisted(() => ({ state: false as boolean | null }));
vi.mock("@/lib/hooks/useCurrentUserRole", async (orig) => ({ ...(await orig<object>()), useRemoteLeadState: () => lead.state }));
vi.mock("next/navigation", () => ({ useParams: () => ({ id: "s1" }), useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/components/experience/ExperienceModeProvider", () => ({ useExperienceMode: () => ({ isStandard: false, mode: "expert" }) }));
vi.mock("@/lib/hooks/useRemoteMacroMode", () => ({ useRemoteMacroMode: () => ({ enabled: macro.on }) }));
const viewer = vi.hoisted(() => ({ id: "rep1" }));
vi.mock("@/lib/hooks/useCurrentUserId", () => ({ useCurrentUserId: () => viewer.id }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
const marker = (text: string) => {
  const Marker = () => <p>{text}</p>;
  Marker.displayName = `Marker(${text})`;
  return Marker;
};
const none = () => null;
vi.mock("@/components/sales-coach/SessionTranscript", () => ({ SessionTranscript: marker("TRANSCRIPT") }));
vi.mock("@/components/remote-sales/CallAccessGrants", () => ({ CallAccessGrants: marker("ACCESS-GRANTS") }));
vi.mock("@/components/remote-sales/ShareWithColleague", () => ({ ShareWithColleague: marker("SHARE-COLLEAGUE") }));
vi.mock("@/components/remote-sales/PrivateCallToggle", () => ({ PrivateCallToggle: marker("PRIVATE-TOGGLE") }));
vi.mock("@/components/sales-coach/TrackerHitChips", () => ({ TrackerHitChips: marker("TRACKER-CHIPS") }));
vi.mock("@/components/remote-sales/MacroCallView", () => ({ MacroCallView: marker("MACRO-TABS") }));
vi.mock("@/components/sales-coach/PitchScorePanel", () => ({ PitchScorePanel: marker("PITCH-SCORE") }));
vi.mock("@/components/sales-coach/RemoteCallPanel", () => ({ RemoteCallPanel: marker("PLAYER") }));
vi.mock("@/components/remote-sales/RemoteCallComments", () => ({ RemoteCallComments: marker("COMMENTS") }));
vi.mock("@/components/sales-coach/FollowThroughPanel", () => ({ FollowThroughPanel: marker("FOLLOW-THROUGH") }));
vi.mock("@/components/sales-coach/FeedbackRequest", () => ({ FeedbackRequest: marker("FEEDBACK-REQUEST") }));
vi.mock("@/components/remote-sales/CallNotes", () => ({ CallNotes: marker("NOTES") }));
vi.mock("@/components/remote-sales/CallPipelineLink", () => ({ CallPipelineLink: marker("PIPELINE-LINK") }));
vi.mock("@/components/sales-coach/LiveCoachingPanel", () => ({ LiveCoachingPanel: marker("LIVE-COACHING") }));
for (const [path, name] of [
  ["@/components/layout/TopBar", "default"],
  ["@/components/sales-coach/SessionCoachTools", "SessionCoachTools"],
  ["@/components/sales-coach/SessionRecordingUpload", "SessionRecordingUpload"],
  ["@/components/remote-sales/CallContacts", "CallContacts"],
  ["@/components/sales-coach/StageChips", "StageChips"],
] as const) vi.doMock(path, () => ({ [name]: none }));
vi.mock("@/components/remote-sales/RecordingConsent", () => ({ ConsentStatus: () => null }));
for (const [path, name] of [
  ["@/components/remote-sales/ShareWithCustomer", "ShareWithCustomer"],
  ["@/components/remote-sales/TopicSections", "TopicSections"],
  ["@/components/remote-sales/CustomBriefs", "CustomBriefs"],
  ["@/components/remote-sales/ScenarioFromCallLink", "ScenarioFromCallLink"],
  ["@/components/remote-sales/CallCategoryPicker", "CallCategoryPicker"],
  ["@/components/remote-sales/HiddenCallNotice", "HiddenCallNotice"],
  ["@/components/remote-sales/PickYourVoice", "PickYourVoice"],
  ["@/components/remote-sales/RenameCall", "RenameCall"],
] as const) vi.doMock(path, () => ({ [name]: none }));

const session = (status: string) => ({ id: "s1", status, context: "video", sessionKind: "sales", agentId: "rep1", startedAt: "2026-11-30T10:00:00Z", endedAt: null, outcome: null, clientLabel: "Lead" });
const res = (body: unknown) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });
const stub = (status: string) =>
  vi.stubGlobal("fetch", vi.fn((url: string) => (url === "/api/coach/sales-session/s1" ? res({ session: session(status), transcript: [] }) : res({}))));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  lead.state = false;
});

const HIDDEN = ["FOLLOW-THROUGH", "FEEDBACK-REQUEST", "NOTES", "PIPELINE-LINK", "LIVE-COACHING", "ACCESS-GRANTS", "SHARE-COLLEAGUE", "TRACKER-CHIPS"];

describe("Coaching: a rep's finished call", () => {
  it("keeps the player, transcript, Pitch Score and comments; Make private is under More; the rest is hidden", async () => {
    stub("ended");
    const { SessionDetailView } = await import("../SessionDetailView");
    render(<SessionDetailView module="remote_sales" />);
    expect(await screen.findByText("PLAYER")).toBeTruthy();
    for (const k of ["TRANSCRIPT", "PITCH-SCORE", "COMMENTS"]) expect(screen.getByText(k)).toBeTruthy();
    for (const h of HIDDEN) expect(screen.queryByText(h)).toBeNull();
    expect(screen.getByText("PRIVATE-TOGGLE").closest("details")).toBeTruthy();
  });
  it("Show all tools opens everything for this visit", async () => {
    stub("ended");
    const { SessionDetailView } = await import("../SessionDetailView");
    render(<SessionDetailView module="remote_sales" />);
    const { fireEvent } = await import("@testing-library/react");
    fireEvent.click(await screen.findByText("Show all tools for this call"));
    for (const h of ["FOLLOW-THROUGH", "NOTES", "PIPELINE-LINK", "LIVE-COACHING", "ACCESS-GRANTS"]) expect(screen.getByText(h)).toBeTruthy();
    expect(screen.getByText("PRIVATE-TOGGLE").closest("details")).toBeNull();
  });
  it("a manager, or a rep whose role is still loading, sees the full page", async () => {
    for (const s of [true, null]) {
      lead.state = s;
      stub("ended");
      const { SessionDetailView } = await import("../SessionDetailView");
      render(<SessionDetailView module="remote_sales" />);
      expect(await screen.findByText("FOLLOW-THROUGH")).toBeTruthy();
      expect(screen.queryByText("Show all tools for this call")).toBeNull();
      cleanup();
    }
  });
  it("a live call is never slimmed", async () => {
    stub("active");
    const { SessionDetailView } = await import("../SessionDetailView");
    render(<SessionDetailView module="remote_sales" />);
    expect(await screen.findByText("LIVE-COACHING")).toBeTruthy();
    expect(screen.queryByText("Show all tools for this call")).toBeNull();
  });
});
