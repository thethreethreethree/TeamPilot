// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

/**
 * Review 2026-12-15 of a call's page:
 * - a call that could not be read rendered as an EMPTY call ("No transcript yet", the upload box, the coach tools);
 * - reloads of the SAME call (a manager's page reloads at "processing" and again at "scored") were stamped with the
 *   call id, so a slower earlier answer could land last and overwrite the newer one;
 * - a failed reload's "Couldn't load the session." stayed after a later reload succeeded.
 */
vi.mock("next/navigation", () => ({ useParams: () => ({ id: "s1" }), useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/components/experience/ExperienceModeProvider", () => ({ useExperienceMode: () => ({ isStandard: false, mode: "expert" }) }));
vi.mock("@/lib/hooks/useRemoteMacroMode", () => ({ useRemoteMacroMode: () => ({ enabled: false }) }));
vi.mock("@/lib/hooks/useCurrentUserId", () => ({ useCurrentUserId: () => "mgr1" }));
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
  ["@/components/sales-coach/SessionRecordingUpload", "SessionRecordingUpload"],
  ["@/components/sales-coach/LiveCoachingPanel", "LiveCoachingPanel"],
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
  ["@/components/sales-coach/FeedbackMark", "FeedbackMark"],
] as const) vi.doMock(path, () => ({ [name]: none }));
vi.mock("@/components/remote-sales/RecordingConsent", () => ({ ConsentStatus: () => null }));

const SESSION = { id: "s1", status: "ended", context: "phone", sessionKind: "sales", agentId: "rep1", startedAt: "2026-11-20T10:00:00Z", endedAt: "2026-11-20T10:10:00Z", outcome: "no_sale", clientLabel: null };
type R = { ok: boolean; status: number; json: () => Promise<unknown> };
const res = (status: number, body: unknown): Promise<R> => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });
const withLine = (text: string) => ({ session: SESSION, transcript: [{ id: text, speaker: "agent", text, seq: 1 }] });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("a call's page when the call itself fails to load", () => {
  it("a failed read says so with Try again, and is not shown as an empty call", async () => {
    let fail = true;
    vi.stubGlobal("fetch", vi.fn((url: string) => {
      if (url === "/api/coach/sales-session/s1") return fail ? res(500, {}) : res(200, withLine("hello there"));
      return res(200, {});
    }));
    const { SessionDetailView } = await import("../SessionDetailView");
    render(<SessionDetailView module="sales_coach" />);
    expect(await screen.findByText("Couldn't load this call.")).toBeTruthy();
    expect(screen.queryByText(/No transcript yet/)).toBeNull();
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("hello there")).toBeTruthy();
    expect(screen.queryByText("Couldn't load the session.")).toBeNull();
  });

  it("a call that is gone or not shared says it isn't available, with no retry", async () => {
    vi.stubGlobal("fetch", vi.fn((url: string) => (url === "/api/coach/sales-session/s1" ? res(404, {}) : res(200, {}))));
    const { SessionDetailView } = await import("../SessionDetailView");
    render(<SessionDetailView module="sales_coach" />);
    expect(await screen.findByText("This call isn't available.")).toBeTruthy();
    expect(screen.queryByText(/No transcript yet/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("an earlier reload of the same call that answers last does not overwrite the newer one", async () => {
    let n = 0;
    let releaseSlow: (v: R) => void = () => {};
    vi.stubGlobal("fetch", vi.fn((url: string) => {
      if (url !== "/api/coach/sales-session/s1") return res(200, {});
      n += 1;
      if (n === 1) return res(200, withLine("first line"));
      if (n === 2) return new Promise<R>((r) => { releaseSlow = r; });
      return res(200, withLine("newest line"));
    }));
    const { SessionDetailView } = await import("../SessionDetailView");
    render(<SessionDetailView module="sales_coach" />);
    expect(await screen.findByText("first line")).toBeTruthy();
    await act(async () => { stage.fire?.(); });
    await act(async () => { stage.fire?.(); });
    expect(await screen.findByText("newest line")).toBeTruthy();
    await act(async () => { releaseSlow({ ok: true, status: 200, json: () => Promise.resolve(withLine("stale line")) }); });
    expect(screen.queryByText("stale line")).toBeNull();
    expect(screen.getByText("newest line")).toBeTruthy();
  });
});
