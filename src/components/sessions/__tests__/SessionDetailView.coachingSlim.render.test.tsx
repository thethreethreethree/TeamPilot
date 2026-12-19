// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

/**
 * Coaching mode's call page, to the founder's "Coaching mode edits" (2026-12-18): kept in view — the player, the feedback
 * request, the summary, Share with a colleague, the transcript, the Pitch Score and, at the bottom, the comments. Every
 * crossed-out tool is not deleted: it sits in "More tools for this call", collapsed on every visit. The same for every
 * role (Coaching is everyone's since 2026-12-16). The 2026-12-20 PDF moves the Pitch Score to the very top and the
 * player with its call stats to the bottom, just before the comments.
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

const HIDDEN = ["FOLLOW-THROUGH", "NOTES", "PIPELINE-LINK", "LIVE-COACHING", "ACCESS-GRANTS", "PRIVATE-TOGGLE", "TRACKER-CHIPS"];
const KEPT = ["PLAYER", "FEEDBACK-REQUEST", "SHARE-COLLEAGUE", "TRANSCRIPT", "PITCH-SCORE", "COMMENTS"];
const before = (a: string, b: string) =>
  !!(screen.getByText(a).compareDocumentPosition(screen.getByText(b)) & Node.DOCUMENT_POSITION_FOLLOWING);

describe("Coaching: a finished call", () => {
  it("keeps the marked sections in view, comments at the bottom, and the crossed-out tools collapsed — for a rep and a manager", async () => {
    for (const who of ["rep1", "mgr1"]) {
      viewer.id = who;
      stub("ended");
      const { SessionDetailView } = await import("../SessionDetailView");
      render(<SessionDetailView module="remote_sales" />);
      expect(await screen.findByText("PLAYER")).toBeTruthy();
      for (const k of KEPT) expect(screen.getByText(k)).toBeTruthy();
      for (const h of HIDDEN) expect(screen.queryByText(h)).toBeNull();
      expect(before("PITCH-SCORE", "COMMENTS")).toBe(true);
      expect(before("TRANSCRIPT", "COMMENTS")).toBe(true);
      // Coaching mode edits 2026-12-20: the Pitch Score at the very top; the player and call stats last before comments.
      for (const k of ["FEEDBACK-REQUEST", "SHARE-COLLEAGUE", "TRANSCRIPT", "PLAYER"]) expect(before("PITCH-SCORE", k)).toBe(true);
      for (const k of ["FEEDBACK-REQUEST", "SHARE-COLLEAGUE", "TRANSCRIPT"]) expect(before(k, "PLAYER")).toBe(true);
      expect(before("PLAYER", "COMMENTS")).toBe(true);
      expect(screen.getAllByText("PITCH-SCORE")).toHaveLength(1);
      expect(screen.getAllByText("PLAYER")).toHaveLength(1);
      expect(screen.getByRole("button", { name: "More tools for this call" }).getAttribute("aria-expanded")).toBe("false");
      cleanup();
    }
    viewer.id = "rep1";
  });
  it("opening More tools shows every hidden tool once, below the comments", async () => {
    stub("ended");
    const { SessionDetailView } = await import("../SessionDetailView");
    render(<SessionDetailView module="remote_sales" />);
    const { fireEvent } = await import("@testing-library/react");
    fireEvent.click(await screen.findByRole("button", { name: "More tools for this call" }));
    for (const h of HIDDEN) expect(screen.getAllByText(h)).toHaveLength(1);
    expect(before("COMMENTS", "FOLLOW-THROUGH")).toBe(true);
    expect(screen.getAllByText("COMMENTS")).toHaveLength(1);
  });
  it("a live call is never collapsed", async () => {
    stub("active");
    const { SessionDetailView } = await import("../SessionDetailView");
    render(<SessionDetailView module="remote_sales" />);
    expect(await screen.findByText("LIVE-COACHING")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "More tools for this call" })).toBeNull();
  });
});
