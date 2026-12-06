// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

/**
 * Founder edits 2026-11-30 ("Macro Mode ON edits.pdf"): with Macro Mode on, a LIVE call shows no transcript and no
 * access panels (E1, E2); a finished call's Macro page carries the transcript under the three tabs (E2) and goes back to
 * Recordings (E5). With Macro Mode off nothing changes.
 */
const macro = vi.hoisted(() => ({ on: true }));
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
for (const [path, name] of [
  ["@/components/layout/TopBar", "default"],
  ["@/components/sales-coach/SessionCoachTools", "SessionCoachTools"],
  ["@/components/sales-coach/PitchScorePanel", "PitchScorePanel"],
  ["@/components/sales-coach/SessionRecordingUpload", "SessionRecordingUpload"],
  ["@/components/sales-coach/LiveCoachingPanel", "LiveCoachingPanel"],
  ["@/components/sales-coach/RemoteCallPanel", "RemoteCallPanel"],
  ["@/components/sales-coach/FeedbackRequest", "FeedbackRequest"],
  ["@/components/sales-coach/FollowThroughPanel", "FollowThroughPanel"],
  ["@/components/remote-sales/RemoteCallComments", "RemoteCallComments"],
  ["@/components/remote-sales/CallPipelineLink", "CallPipelineLink"],
  ["@/components/remote-sales/CallNotes", "CallNotes"],
  ["@/components/remote-sales/CallContacts", "CallContacts"],
  ["@/components/sales-coach/StageChips", "StageChips"],
] as const) vi.doMock(path, () => ({ [name]: none }));
vi.mock("@/components/remote-sales/RecordingConsent", () => ({ ConsentStatus: () => null }));

const session = (status: string) => ({ id: "s1", status, context: "video", sessionKind: "sales", agentId: "rep1", startedAt: "2026-11-30T10:00:00Z", endedAt: null, outcome: null, clientLabel: "Lead" });
const res = (body: unknown) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });
const stub = (status: string) =>
  vi.stubGlobal("fetch", vi.fn((url: string) => (url === "/api/coach/sales-session/s1" ? res({ session: session(status), transcript: [] }) : res({}))));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  macro.on = true;
  viewer.id = "rep1";
});

describe("Macro Mode on: the call page (founder edits 2026-11-30)", () => {
  it("a live call: no transcript, no tracker chips, no access panels", async () => {
    stub("active");
    const { SessionDetailView } = await import("../SessionDetailView");
    render(<SessionDetailView module="remote_sales" />);
    // 2026-12-01 (M2): no Calls tab in Macro Mode — the rep's live call goes back to Today.
    expect((await screen.findByText("Back to Today")).closest("a")?.getAttribute("href")).toBe("/dashboard/remote-sales/today");
    expect(screen.queryByText("TRANSCRIPT")).toBeNull();
    expect(screen.queryByText("TRACKER-CHIPS")).toBeNull();
    for (const p of ["ACCESS-GRANTS", "SHARE-COLLEAGUE", "PRIVATE-TOGGLE"]) expect(screen.queryByText(p)).toBeNull();
  });
  it("a finished call: the three tabs, then the transcript; back goes to Recordings", async () => {
    stub("ended");
    const { SessionDetailView } = await import("../SessionDetailView");
    render(<SessionDetailView module="remote_sales" />);
    expect(await screen.findByText("MACRO-TABS")).toBeTruthy();
    expect(screen.getByText("TRANSCRIPT")).toBeTruthy();
    expect(screen.getByText("Back to recordings").closest("a")?.getAttribute("href")).toBe("/dashboard/remote-sales/recordings");
  });
  it("a finished call: its rep gets a direct way to the next call; a manager reviewing it doesn't (pre-Zoom audit)", async () => {
    stub("ended");
    const { SessionDetailView } = await import("../SessionDetailView");
    const { unmount } = render(<SessionDetailView module="remote_sales" />);
    expect((await screen.findByText("Start the next call")).closest("a")?.getAttribute("href")).toBe("/dashboard/remote-sales/today");
    unmount();
    viewer.id = "mgr1";
    render(<SessionDetailView module="remote_sales" />);
    expect(await screen.findByText("MACRO-TABS")).toBeTruthy();
    expect(screen.queryByText("Start the next call")).toBeNull();
  });
  it("Macro Mode off: a live call keeps the transcript and the panels as before", async () => {
    macro.on = false;
    stub("active");
    const { SessionDetailView } = await import("../SessionDetailView");
    render(<SessionDetailView module="remote_sales" />);
    expect(await screen.findByText("TRANSCRIPT")).toBeTruthy();
    expect(await screen.findByText("ACCESS-GRANTS")).toBeTruthy();
  });
  it("a manager watching a rep's live call in Macro Mode keeps the transcript (review 2026-12-01)", async () => {
    viewer.id = "mgr1";
    stub("active");
    const { SessionDetailView } = await import("../SessionDetailView");
    render(<SessionDetailView module="remote_sales" />);
    expect(await screen.findByText("TRANSCRIPT")).toBeTruthy();
    expect(screen.queryByText("ACCESS-GRANTS")).toBeNull(); // the access panels stay out in Macro Mode for everyone
  });

  it("End session is the rep's alone — a manager on a live call isn't offered a naming step they can't save (pre-Zoom review)", async () => {
    macro.on = false;
    stub("active");
    const { SessionDetailView } = await import("../SessionDetailView");
    const { unmount } = render(<SessionDetailView module="remote_sales" />);
    expect(await screen.findByRole("button", { name: /end session/i })).toBeTruthy(); // the rep
    unmount();
    viewer.id = "mgr1";
    stub("active");
    render(<SessionDetailView module="remote_sales" />);
    await screen.findByText("TRANSCRIPT");
    expect(screen.queryByRole("button", { name: /end session/i })).toBeNull();
  });
});
