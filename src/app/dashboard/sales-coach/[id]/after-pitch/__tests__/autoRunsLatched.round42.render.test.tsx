// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import type { ReactNode } from "react";
import { stubBrowserApis } from "@/test/visual";

/**
 * Review round 42. On After Pitch, lines that arrived after a lost upload offered "Show the lines", which re-read the
 * call: that read now saw the saved recording, so the upload card's automatic re-transcription fired (a second paid
 * transcription nobody asked for), and the stored review it re-read was still the empty one. The automatic paid runs
 * (re-transcribe, auto-recover, the heal build) are now decided by the FIRST read of the call only, and the arrived
 * lines offer "Build my review", which builds it once. Each test counts the paid POSTs.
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
  id: "sess-1", context: "in_person", clientLabel: "Door 17", audioDurationSeconds: 163, audioAssetUrl: null as string | null, territory: null,
  approach: null, offer: null, startedAt: "2026-09-20T15:02:00.000Z", endedAt: "2026-09-20T15:05:43.000Z", outcome: null, dealValue: null,
};
const BLANK = { hasSignal: false, narrative: { hasSignal: false, strengths: [], growthAreas: [], closing: "" }, moments: [], scores: [], cueLoop: [], focus: null };
const BUILT = {
  hasSignal: true,
  narrative: { hasSignal: true, strengths: [{ point: "You opened with the street.", example: "On Maple this week." }], growthAreas: [], closing: "Attach a reason to the question." },
  moments: [], scores: [], cueLoop: [], focus: null,
};
// The customer's side was not captured (talk_ratio caveat): the recoverable gap auto-recover re-diarizes.
const ONE_SIDED = {
  hasSignal: true,
  narrative: { hasSignal: true, strengths: [{ point: "A clear opener.", example: "Hi there." }], growthAreas: [], closing: "" },
  moments: [],
  scores: [{ key: "talk_ratio", label: "Talk ratio", score: 0, display: "—", rationale: "", citation: null, computed: true, caveat: "Only your side was captured." }],
  cueLoop: [], focus: null,
};

type World = { audio: string | null; firstSummary: unknown; postSummary: unknown; segments: "fail" | "none" | "some" };
function serve(w: World) {
  const st = { builds: 0, retranscribes: 0, recovers: 0, sessionReads: 0, w };
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
    if (url.endsWith("/after-pitch") && method === "POST") {
      st.builds += 1;
      return json({ summary: w.postSummary, isOwner: true });
    }
    if (url.endsWith("/after-pitch")) return json({ summary: w.firstSummary, isOwner: true });
    if (url.endsWith("/retranscribe")) {
      st.retranscribes += 1;
      return json({ segments: [{ speakerId: "s0", text: "hi", seq: 0 }], speakers: [{ speakerId: "s0", sample: "hi" }] });
    }
    if (url.endsWith("/auto-recover")) {
      st.recovers += 1;
      return json({ status: "failed" });
    }
    if (url.endsWith("/upload-recording/sign")) return json({ bucket: "b", storagePath: "p", token: "t" });
    if (url.endsWith("/upload-recording")) {
      // The transcription got no answer; the server saved the recording on the call meanwhile.
      w.audio = "https://example.test/rec.m4a";
      throw new TypeError("Failed to fetch");
    }
    if (url.endsWith("/segments")) {
      if (w.segments === "fail") return json({}, 500);
      return json({ segments: w.segments === "none" ? [] : [{ id: "b1", seq: 0, text: "hello" }] });
    }
    if (url.endsWith("/sales-session/sess-1")) {
      st.sessionReads += 1;
      return json({ session: { ...SESSION, audioAssetUrl: w.audio } });
    }
    return json({});
  }));
  return st;
}

describe("After Pitch: arrived lines build the review, and never start a paid run by themselves", () => {
  it("a lost upload whose lines arrived: Build my review builds once; no re-transcription, no auto-recover", async () => {
    stubBrowserApis();
    const w: World = { audio: null, firstSummary: BLANK, postSummary: BLANK, segments: "fail" };
    const st = serve(w);
    const { container } = render(<AfterPitchPage />);
    await screen.findByText(/No conversation was captured for this call yet/, undefined, { timeout: 8000 });
    expect(st.builds).toBe(1); // the heal build the first read asked for
    fireEvent.change(container.querySelector('input[type="file"]') as HTMLInputElement, {
      target: { files: [new File(["x"], "call.m4a", { type: "audio/mp4" })] },
    });
    // The line read before the transcription failed, and the transcription got no answer.
    fireEvent.click(await screen.findByRole("button", { name: "Check for the transcript" }));
    w.segments = "some";
    fireEvent.click(await screen.findByRole("button", { name: "Check for the transcript" }));
    const build = await screen.findByRole("button", { name: "Build my review" });
    expect(screen.queryByRole("button", { name: /Show the (lines|transcript)/ })).toBeNull();
    w.postSummary = BUILT;
    fireEvent.click(build);
    expect(await screen.findByText(/You opened with the street/)).toBeTruthy();
    expect(st.builds).toBe(2);
    expect(st.retranscribes).toBe(0);
    expect(st.recovers).toBe(0);
  });

  it("a later read that finds a recording the first read did not: no auto-recover, no auto re-transcription", async () => {
    stubBrowserApis();
    const w: World = { audio: null, firstSummary: ONE_SIDED, postSummary: ONE_SIDED, segments: "none" };
    const st = serve(w);
    const { rerender } = render(<AfterPitchPage />);
    await screen.findByText(/A clear opener/, undefined, { timeout: 8000 });
    // The recording turns up (an upload elsewhere), and a mode reconcile reads the call again.
    w.audio = "https://example.test/rec.m4a";
    mode.isStandard = false;
    const reads = st.sessionReads;
    rerender(<AfterPitchPage />);
    // The second read happened and saw the recording; nothing paid starts by itself.
    await vi.waitFor(() => expect(st.sessionReads).toBeGreaterThan(reads));
    await act(async () => { await new Promise((r) => setTimeout(r, 100)); });
    expect(st.recovers).toBe(0);
    expect(st.retranscribes).toBe(0);
    expect(st.builds).toBe(0);
  });

  it("a later read that finds no stored review where the first found one: no heal build starts by itself", async () => {
    stubBrowserApis();
    const w: World = { audio: null, firstSummary: BUILT, postSummary: BUILT, segments: "none" };
    const st = serve(w);
    const { rerender } = render(<AfterPitchPage />);
    await screen.findByText(/You opened with the street/, undefined, { timeout: 8000 });
    // The re-read comes back with no review (as a read that lost its answer does), on a mode reconcile.
    w.firstSummary = null;
    mode.isStandard = false;
    const reads = st.sessionReads;
    rerender(<AfterPitchPage />);
    await vi.waitFor(() => expect(st.sessionReads).toBeGreaterThan(reads));
    await act(async () => { await new Promise((r) => setTimeout(r, 100)); });
    expect(st.builds).toBe(0);
    expect(st.recovers).toBe(0);
  });

  it.each([
    ["the empty review's upload card", BLANK, /Upload a recording or voice memo/],
    ["the recover card", { ...BLANK, hasSignal: true }, /Your written read didn.t generate for this call/],
  ] as const)("%s: a recording found only by a later read is offered, not re-transcribed by itself", async (_name, first, card) => {
    stubBrowserApis();
    const w: World = { audio: null, firstSummary: first, postSummary: first, segments: "none" };
    const st = serve(w);
    const { rerender } = render(<AfterPitchPage />);
    await screen.findByText("Start Next Door", undefined, { timeout: 8000 });
    w.audio = "https://example.test/rec.m4a";
    mode.isStandard = false;
    const reads = st.sessionReads;
    rerender(<AfterPitchPage />);
    await vi.waitFor(() => expect(st.sessionReads).toBeGreaterThan(reads));
    expect(await screen.findByText(card)).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Re-transcribe from saved recording" })).toBeTruthy();
    await act(async () => { await new Promise((r) => setTimeout(r, 100)); });
    expect(st.retranscribes).toBe(0);
  });

  it("the first read found the recording: the re-transcription runs once, and not again when the card comes back", async () => {
    stubBrowserApis();
    const w: World = { audio: "https://example.test/rec.m4a", firstSummary: BLANK, postSummary: BLANK, segments: "none" };
    const st = serve(w);
    render(<AfterPitchPage />);
    await screen.findByText(/Which voice is you/, undefined, { timeout: 8000 });
    expect(st.retranscribes).toBe(1);
    const builds = st.builds;
    // Rebuild swaps the card for a spinner and back: the card mounts again with the same saved recording.
    fireEvent.click(screen.getByRole("button", { name: "Rebuild summary" }));
    await screen.findByRole("button", { name: "Rebuild summary" });
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(st.builds).toBe(builds + 1);
    expect(st.retranscribes).toBe(1);
  });
});
