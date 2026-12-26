// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, act, fireEvent } from "@testing-library/react";
import type { ReactNode } from "react";
import { stubBrowserApis } from "@/test/visual";

/**
 * Review round 44. The automatic paid runs are decided by the first read of the call, but that "first look" was used up
 * even when the read of the call itself failed: the later read that did see the saved recording and the one-sided
 * transcript could then never recover it. The first look is now spent only on a read where the call and its stored
 * review were both read. Each test counts the auto-recover POSTs.
 */
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ error: vi.fn(), success: vi.fn(), info: vi.fn() }) }));
vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "sess-1" }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/dashboard/sales-coach/sess-1/after-pitch",
}));
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children?: ReactNode }) => <>{children}</> }));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({ storage: { from: () => ({ uploadToSignedUrl: async () => ({ error: null }) }) } }),
}));
const mode = { isStandard: true };
vi.mock("@/components/experience/ExperienceModeProvider", () => ({
  useExperienceMode: () => ({ isStandard: mode.isStandard, isExpert: !mode.isStandard, loaded: true }),
}));
import AfterPitchPage from "../page";

afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 49): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
  mode.isStandard = true;
});

const SESSION = {
  id: "sess-1", context: "in_person", clientLabel: "Door 17", audioDurationSeconds: 163, audioAssetUrl: "https://example.test/rec.m4a", territory: null,
  approach: null, offer: null, startedAt: "2026-09-20T15:02:00.000Z", endedAt: "2026-09-20T15:05:43.000Z", outcome: null, dealValue: null,
};
// The customer's side was not captured (talk_ratio caveat): the recoverable gap auto-recover re-diarizes.
const ONE_SIDED = {
  hasSignal: true,
  narrative: { hasSignal: true, strengths: [{ point: "A clear opener.", example: "Hi there." }], growthAreas: [], closing: "" },
  moments: [],
  scores: [{ key: "talk_ratio", label: "Talk ratio", score: 0, display: "—", rationale: "", citation: null, computed: true, caveat: "Only your side was captured." }],
  cueLoop: [], focus: null,
};

function serve(sessionFails: { left: number }, reviewCutOff = { left: 0 }) {
  const st = { builds: 0, retranscribes: 0, recovers: 0, sessionReads: 0 };
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
    if (url.endsWith("/after-pitch") && method === "POST") {
      st.builds += 1;
      return json({ summary: ONE_SIDED, isOwner: true });
    }
    if (url.endsWith("/after-pitch")) {
      if (reviewCutOff.left > 0) {
        reviewCutOff.left -= 1;
        return new Response('{"summary": {"hasSig', { status: 200 });
      }
      return json({ summary: ONE_SIDED, isOwner: true });
    }
    if (url.endsWith("/retranscribe")) {
      st.retranscribes += 1;
      return json({ segments: [], speakers: [] });
    }
    if (url.endsWith("/auto-recover")) {
      st.recovers += 1;
      return json({ status: "failed" });
    }
    if (url.endsWith("/segments")) return json({ segments: [] });
    if (url.endsWith("/sales-session/sess-1")) {
      st.sessionReads += 1;
      if (sessionFails.left > 0) {
        sessionFails.left -= 1;
        return json({ error: "Server error." }, 500);
      }
      return json({ session: SESSION });
    }
    return json({});
  }));
  return st;
}

describe("After Pitch: the first look is spent only on a read of the call that worked", () => {
  it("first read of the call fails; the re-read sees the saved recording and the gap, and recovery runs once", async () => {
    stubBrowserApis();
    const st = serve({ left: 1 });
    const { rerender } = render(<AfterPitchPage />);
    await screen.findByText(/A clear opener/, undefined, { timeout: 8000 });
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    // Nothing paid started from a read that did not see the call.
    expect(st.recovers).toBe(0);
    // A mode reconcile reads the call again; this read works.
    mode.isStandard = false;
    const reads = st.sessionReads;
    rerender(<AfterPitchPage />);
    await vi.waitFor(() => expect(st.sessionReads).toBeGreaterThan(reads));
    await vi.waitFor(() => expect(st.recovers).toBe(1));
    // And once only: another reconcile does not start it again.
    mode.isStandard = true;
    const reads2 = st.sessionReads;
    rerender(<AfterPitchPage />);
    await vi.waitFor(() => expect(st.sessionReads).toBeGreaterThan(reads2));
    await act(async () => { await new Promise((r) => setTimeout(r, 100)); });
    expect(st.recovers).toBe(1);
    expect(st.builds).toBe(0);
  });

  it("first read of the call works: recovery runs once from it", async () => {
    stubBrowserApis();
    const st = serve({ left: 0 });
    render(<AfterPitchPage />);
    await vi.waitFor(() => expect(st.recovers).toBe(1), { timeout: 8000 });
    await act(async () => { await new Promise((r) => setTimeout(r, 100)); });
    expect(st.recovers).toBe(1);
  });
});

/*
  Review round 45 (mutation survivor, repointed: the cut-off read used to clear a latch it had set, and now never sets it).
  A stored review whose answer was cut off on the way back is a failed read: it must not spend the first look, so the
  read that works afterwards still starts the recovery, once.
*/
describe("After Pitch: a cut-off read of the stored review does not spend the first look", () => {
  it("the first read of the review is cut off; Try again reads it, and recovery runs once", async () => {
    stubBrowserApis();
    const st = serve({ left: 0 }, { left: 1 });
    render(<AfterPitchPage />);
    const said = await screen.findByText("Couldn't load your review, so building one waits until it loads.", undefined, { timeout: 8000 });
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(st.recovers).toBe(0);
    fireEvent.click(said.closest('[role="alert"]')!.querySelector("button")!);
    await vi.waitFor(() => expect(st.recovers).toBe(1), { timeout: 8000 });
    await act(async () => { await new Promise((r) => setTimeout(r, 100)); });
    expect(st.recovers).toBe(1);
    expect(st.builds).toBe(0);
  });
});
