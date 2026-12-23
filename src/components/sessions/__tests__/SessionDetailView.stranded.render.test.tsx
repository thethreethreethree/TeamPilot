// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";

/**
 * An in-person call opened in Remote Sales (cross-examination round 2, 2026-12-24, coverage gap for C1). Each module shows
 * only its own calls, so the page moves an in-person call to Sales Coach; a Remote-Sales-only account cannot open Sales
 * Coach, so that move bounced it back forever. Confined, it stays and is told why; with Sales Coach open, it moves.
 */
const nav = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useParams: () => ({ id: "s1" }), useRouter: () => ({ push: vi.fn(), replace: nav.replace }) }));
vi.mock("@/components/sales-coach/StageChips", () => ({ StageChips: () => null }));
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
vi.doMock("@/components/sales-coach/SessionRecordingUpload", () => ({ SessionRecordingUpload: () => <p>UPLOAD BOX</p> }));
vi.doMock("@/components/sales-coach/LiveCoachingPanel", () => ({ LiveCoachingPanel: () => <p>LIVE RECORDER</p> }));
vi.mock("@/components/remote-sales/RecordingConsent", () => ({ ConsentStatus: () => null }));


import { RemoteConfinedContext } from "@/components/remote-sales/RemoteConfined";

const IN_PERSON = { id: "s1", status: "ended", context: "in_person", sessionKind: "sales", agentId: "rep1", startedAt: "2026-12-18T10:00:00Z", endedAt: "2026-12-18T10:20:00Z", outcome: null, clientLabel: "Pat", audioAssetUrl: null };
function stub() {
  vi.stubGlobal("fetch", vi.fn((url: string) =>
    Promise.resolve(new Response(JSON.stringify(url === "/api/coach/sales-session/s1" ? { session: IN_PERSON, transcript: [] } : {}), { status: 200 })),
  ));
}
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  nav.replace.mockReset();
});

describe("an in-person call opened in Remote Sales", () => {
  it("in a Remote-Sales-only account it stays and says why, with the way back to recordings", async () => {
    stub();
    const { SessionDetailView } = await import("../SessionDetailView");
    render(
      <RemoteConfinedContext.Provider value={true}>
        <SessionDetailView module="remote_sales" />
      </RemoteConfinedContext.Provider>,
    );
    const notice = await screen.findByRole("status");
    expect(notice.textContent).toContain("recorded in person");
    expect(screen.getByRole("link", { name: /Back to recordings/ }).getAttribute("href")).toBe("/dashboard/remote-sales/recordings");
    expect(nav.replace).not.toHaveBeenCalled();
  });

  it("in an account that can open Sales Coach it moves there", async () => {
    stub();
    const { SessionDetailView } = await import("../SessionDetailView");
    render(<SessionDetailView module="remote_sales" />);
    await waitFor(() => expect(nav.replace).toHaveBeenCalled());
    expect(String(nav.replace.mock.calls[0]?.[0])).toContain("/dashboard/sales-coach/");
    expect(screen.queryByText(/recorded in person/)).toBeNull();
  });
});
