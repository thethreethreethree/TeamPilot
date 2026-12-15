// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/**
 * Review 2026-12-15: after the rep corrected a call's outcome, "Why this outcome?" kept showing the coach's read
 * written for the OLD outcome, with no way to ask again. The page now re-reads the why for the new outcome.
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

const SESSION = { id: "s1", status: "ended", context: "door", sessionKind: "sales", agentId: "rep1", startedAt: "2026-11-20T10:00:00Z", endedAt: "2026-11-20T10:10:00Z", outcome: "no_sale", clientLabel: null };
const res = (ok: boolean, body: unknown) => Promise.resolve({ ok, status: ok ? 200 : 500, json: () => Promise.resolve(body) });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("correcting a call's outcome", () => {
  it("re-reads the why, so a coach read written for the old outcome is no longer shown", async () => {
    let outcome = "no_sale";
    vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
      if (url === "/api/coach/sales-session/s1") return res(true, { session: { ...SESSION, outcome }, transcript: [{ id: "t1", speaker: "agent", text: "hi", seq: 1 }] });
      if (url.endsWith("/outcome") && init?.method === "POST") {
        outcome = "sold";
        return res(true, { session: { ...SESSION, outcome } });
      }
      if (url.endsWith("/why"))
        return outcome === "no_sale"
          ? res(true, { repHypothesis: "They were not the decision maker.", systemWhy: { hasSignal: true, primaryDriver: "Read for the lost call", evidence: [], repInputReflection: "", alternativeRead: null, failed: false } })
          : res(true, { repHypothesis: null, systemWhy: null });
      return res(true, {});
    }));
    const { SessionDetailView } = await import("../SessionDetailView");
    render(<SessionDetailView module="sales_coach" />);
    expect(await screen.findByText("Read for the lost call")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Sold" }));
    expect(await screen.findByPlaceholderText("Your honest read — even a hunch.")).toBeTruthy();
    expect(screen.queryByText("Read for the lost call")).toBeNull();
  });
});
