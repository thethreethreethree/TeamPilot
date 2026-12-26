// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
import type { ReactNode } from "react";
import { stubBrowserApis } from "@/test/visual";
import { AFTER_PITCH_STOPPED } from "@/lib/coach/v5/afterPitchDiagnosis";
import { claimStaleMs, LOST_MARGIN_MS } from "@/lib/http/lostAnswer";

/**
 * Sweep 2026-12-25: building the review runs a paid AI call. When its answer was lost (no answer, an answer cut off,
 * a gateway page or a timeout), the panel offered "Try again", which builds and pays again even when the first
 * review was saved. Now the saved review is read first: a new one is shown; if the read fails the button reads
 * again instead of building; only a read that shows nothing new offers another build.
 */
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ error: vi.fn(), success: vi.fn(), info: vi.fn() }) }));
vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "sess-1" }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/dashboard/sales-coach/sess-1/after-pitch",
}));
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children?: ReactNode }) => <>{children}</> }));
vi.mock("@/components/experience/ExperienceModeProvider", () => ({
  useExperienceMode: () => ({ isStandard: true, isExpert: false, loaded: true }),
}));
import AfterPitchPage from "../page";

afterEach(() => { window.sessionStorage.clear(); cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const SESSION = {
  id: "sess-1", context: "in_person", clientLabel: "Door 17", audioDurationSeconds: 163, audioAssetUrl: null, territory: null,
  approach: null, offer: null, startedAt: "2026-09-20T15:02:00.000Z", endedAt: "2026-09-20T15:05:43.000Z", outcome: null, dealValue: null,
};
const SUMMARY = {
  hasSignal: true,
  narrative: { hasSignal: true, strengths: [{ point: "You opened with the street.", example: "On Maple this week." }], growthAreas: [], closing: "Attach a reason to the question." },
  moments: [], scores: [], cueLoop: [], focus: null,
};

type Post = () => Promise<Response>;
type Read = () => Promise<Response>;
/** The first after-pitch GET (the page's load) finds no review; later GETs answer from `reads` in order. */
function serve(posts: Post[], reads: Read[], first: unknown = null) {
  const state = { posts: 0, readsAfterLoad: 0 };
  let loaded = false;
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    if (url.endsWith("/after-pitch") && method === "POST") {
      const p = posts[Math.min(state.posts, posts.length - 1)];
      state.posts += 1;
      return p!();
    }
    if (url.endsWith("/after-pitch")) {
      if (!loaded) { loaded = true; return new Response(JSON.stringify({ summary: first, isOwner: true }), { status: 200 }); }
      const r = reads[Math.min(state.readsAfterLoad, reads.length - 1)];
      state.readsAfterLoad += 1;
      return r!();
    }
    if (url.includes("/segments")) return new Response(JSON.stringify({ segments: [] }), { status: 200 });
    if (url.endsWith("/sales-session/sess-1")) return new Response(JSON.stringify({ session: SESSION }), { status: 200 });
    return new Response("{}", { status: 200 });
  }));
  return state;
}
const dropped: Post = async () => { throw new TypeError("Failed to fetch"); };
/** The connection dropped after the after-pitch route's whole time had passed (review round 41). */
const droppedLate: Post = async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.now() + 10 * 60_000);
  throw new TypeError("Failed to fetch");
};
const gateway: Post = async () => new Response("<html>An error occurred</html>", { status: 504 });
/**
 * A 2xx whose body was cut off: the build answered and released its claim, so a read is trusted at once. Since review
 * round 48 a 504 is held until the build's run claim goes stale, so tests that used a 504 for "it stopped" use this.
 */
const cutOff: Post = async () => new Response('{"summary":{"hasSig', { status: 200 });
const saved: Read = async () => new Response(JSON.stringify({ summary: SUMMARY, isOwner: true }), { status: 200 });
const nothing: Read = async () => new Response(JSON.stringify({ summary: null, isOwner: true }), { status: 200 });
const readFails: Read = async () => new Response("{}", { status: 500 });

describe("After Pitch: a review build whose answer was lost", () => {
  it("no answer, and the review was saved: it is shown, and nothing is built twice", async () => {
    stubBrowserApis();
    const state = serve([dropped], [saved]);
    render(<AfterPitchPage />);
    expect(await screen.findByText(/You opened with the street/, undefined, { timeout: 8000 })).toBeTruthy();
    expect(state.posts).toBe(1);
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("a gateway timeout and a failed read: Check again reads instead of building, then shows the saved review", async () => {
    stubBrowserApis();
    const state = serve([gateway], [readFails, saved]);
    render(<AfterPitchPage />);
    expect(await screen.findByText("Your review may have been built", undefined, { timeout: 8000 })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText(/You opened with the street/)).toBeTruthy();
    expect(state.posts).toBe(1);
  });

  it("no answer, and the read shows no new review: Try again builds once more", async () => {
    stubBrowserApis();
    const state = serve([droppedLate, async () => new Response(JSON.stringify({ summary: SUMMARY, isOwner: true }), { status: 200 })], [nothing]);
    render(<AfterPitchPage />);
    const again = await screen.findByRole("button", { name: "Try again" }, { timeout: 8000 });
    expect(state.readsAfterLoad).toBe(1);
    fireEvent.click(again);
    expect(await screen.findByText(/You opened with the street/)).toBeTruthy();
    expect(state.posts).toBe(2);
  });

  it("an old blank review being rebuilt: reading back that same old review is not taken as the new one", async () => {
    stubBrowserApis();
    const BLANK = { hasSignal: false, narrative: { hasSignal: false, strengths: [], growthAreas: [], closing: "" }, moments: [], scores: [], cueLoop: [], focus: null };
    const state = serve([droppedLate], [async () => new Response(JSON.stringify({ summary: BLANK, isOwner: true }), { status: 200 })], BLANK);
    render(<AfterPitchPage />);
    expect(await screen.findByRole("button", { name: "Try again" }, { timeout: 8000 })).toBeTruthy();
    expect(state.posts).toBe(1);
    expect(state.readsAfterLoad).toBe(1);
  });

  it("a refusal that says why is not read back: the route's own failure is shown as before", async () => {
    stubBrowserApis();
    const state = serve([async () => new Response(JSON.stringify({ error: "Couldn't build the feedback for this call just now. Try again in a minute." }), { status: 500 })], [saved]);
    render(<AfterPitchPage />);
    expect(await screen.findByRole("button", { name: "Try again" }, { timeout: 8000 })).toBeTruthy();
    expect(state.readsAfterLoad).toBe(0);
  });
});

/**
 * Review round 41: the build route runs for up to 300 s, so a lost answer read straight away usually finds nothing yet.
 * That is "may still be building", held behind Check again, until a read shows the review or the route's time is up.
 * Check again compares with the review shown before the press, and the saved review's reordered keys do not make it new.
 */
describe("After Pitch: a lost build that may still be running", () => {
  const BLANK = { hasSignal: false, narrative: { hasSignal: false, strengths: [], growthAreas: [], closing: "" }, moments: [], scores: [], cueLoop: [], focus: null };
  const blankRead: Read = async () => new Response(JSON.stringify({ summary: BLANK, isOwner: true }), { status: 200 });

  it("too soon: says it may still be building, with Check again and no build; after the route's time, Try again", async () => {
    stubBrowserApis();
    vi.useFakeTimers({ toFake: ["Date"] });
    const state = serve([dropped], [nothing]);
    render(<AfterPitchPage />);
    expect(await screen.findByText("Your review may still be building", undefined, { timeout: 8000 })).toBeTruthy();
    expect(screen.getByText("Your review may still be building").closest('[role="status"]')).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText(/Nothing new yet\./)).toBeTruthy();
    vi.setSystemTime(Date.now() + 6 * 60_000);
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText("No new review was saved")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(state.posts).toBe(1);
  });

  it("a 2xx whose body was cut off: the build finished, so a read showing nothing says so at once, not that it may still be building", async () => {
    stubBrowserApis();
    vi.useFakeTimers({ toFake: ["Date"] });
    const state = serve([async () => new Response('{"summary":{"hasSig', { status: 200 })], [nothing]);
    render(<AfterPitchPage />);
    const lines = await screen.findAllByText("We couldn't build your review just now", undefined, { timeout: 8000 });
    expect(lines[0]!.closest('[role="alert"]')).toBeTruthy();
    expect(screen.queryByText("Your review may still be building")).toBeNull();
    expect(screen.queryByRole("button", { name: "Check again" })).toBeNull();
    expect(screen.getAllByRole("button", { name: "Try again" }).length).toBeGreaterThan(0);
    expect(state.posts).toBe(1);
    expect(state.readsAfterLoad).toBe(1);
  });

  it("Check again after a failed read compares with the review shown before the press, not with nothing", async () => {
    stubBrowserApis();
    const state = serve([cutOff], [readFails, blankRead], BLANK);
    render(<AfterPitchPage />);
    expect(await screen.findByText("Your review may have been built", undefined, { timeout: 8000 })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText("No new review was saved")).toBeTruthy();
    expect(state.posts).toBe(1);
  });

  it("the saved review read back with its keys reordered is the same review, not a new one", async () => {
    stubBrowserApis();
    const reordered = { focus: null, cueLoop: [], scores: [], moments: [], narrative: { closing: "", growthAreas: [], strengths: [], hasSignal: false }, hasSignal: false };
    const state = serve([cutOff], [async () => new Response(JSON.stringify({ isOwner: true, summary: reordered }), { status: 200 })], BLANK);
    render(<AfterPitchPage />);
    expect(await screen.findByRole("button", { name: "Try again" }, { timeout: 8000 })).toBeTruthy();
    expect(state.posts).toBe(1);
  });
});

/**
 * Review round 48: a 504 is the platform stopping the build at its maxDuration (300 s), so the function never released
 * its run claim and another build is refused as busy until the claim goes stale. The card says the build stopped and
 * keeps Check again (a read, never a build) until claimStaleMs(300) plus the margin has passed since the press.
 */
describe("After Pitch: a build the platform stopped", () => {
  it("is held with the stopped words past the route's time, and offers Try again once the claim is stale", async () => {
    stubBrowserApis();
    const T0 = new Date("2026-12-26T10:00:00Z").getTime();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    const state = serve([gateway], [nothing]);
    render(<AfterPitchPage />);
    const title = await screen.findByText(AFTER_PITCH_STOPPED.title, undefined, { timeout: 8000 });
    expect(title.closest('[role="status"]')).toBeTruthy();
    expect(screen.getByText(AFTER_PITCH_STOPPED.detail, { exact: false }).textContent).toContain("It comes back");
    expect(screen.queryByText("Your review may still be building")).toBeNull();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    for (const [n, t] of [300_000 + LOST_MARGIN_MS + 5_000, claimStaleMs(300) + LOST_MARGIN_MS - 1].entries()) {
      vi.setSystemTime(T0 + t);
      fireEvent.click(screen.getByRole("button", { name: "Check again" }));
      await waitFor(() => expect(state.readsAfterLoad).toBe(n + 2));
      await act(async () => {});
      expect(await screen.findByText((t) => t.startsWith(`${AFTER_PITCH_STOPPED.detail} It comes back`) && t.endsWith(" Nothing new yet."))).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    }
    vi.setSystemTime(T0 + claimStaleMs(300) + LOST_MARGIN_MS);
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText("No new review was saved")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(state.posts).toBe(1);
  });

  // Review round 49: the stopped build is kept in this tab per call, so a reload inside its hold shows it again, says when
  // building comes back, and starts no automatic build.
  it("is still held after a reload, says when it comes back, and builds nothing on opening", async () => {
    stubBrowserApis();
    const state = serve([gateway], [nothing, nothing]);
    render(<AfterPitchPage />);
    await screen.findByText(AFTER_PITCH_STOPPED.title, undefined, { timeout: 8000 });
    cleanup();
    render(<AfterPitchPage />);
    expect(await screen.findByText(AFTER_PITCH_STOPPED.title, undefined, { timeout: 8000 })).toBeTruthy();
    expect(screen.getByText(AFTER_PITCH_STOPPED.detail, { exact: false }).textContent).toContain("It comes back");
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(screen.getByRole("button", { name: "Check again" })).toBeTruthy();
    expect(state.posts).toBe(1);
  });
});

/**
 * Review round 43. A build already going answers 409 with building:true: Try again from there built (and paid for) a
 * second review once the first was stored. Its sentence now shows with Check again, which only reads. A build that could
 * not start (503 with its sentence) paid for nothing: its own sentence is the alert, and Try again builds.
 */
describe("After Pitch: a build refused before it ran", () => {
  const BUSY = "This is still being worked on. Check again in a minute.";
  it("409 busy: the sentence with Check again, which reads and shows the stored review, with no second build", async () => {
    stubBrowserApis();
    const state = serve([async () => new Response(JSON.stringify({ error: BUSY, building: true }), { status: 409 })], [nothing, saved]);
    render(<AfterPitchPage />);
    const line = await screen.findByText(BUSY, undefined, { timeout: 8000 });
    expect(line.closest('[role="status"]')).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(state.readsAfterLoad).toBe(0);
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText("Nothing new yet.", undefined, { timeout: 8000 })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText(/You opened with the street/, undefined, { timeout: 8000 })).toBeTruthy();
    expect(state.posts).toBe(1);
  });

  it("409 busy, checked after the route's time with nothing stored: its own line, and Try again builds", async () => {
    stubBrowserApis();
    const state = serve([async () => new Response(JSON.stringify({ error: BUSY, building: true }), { status: 409 })], [nothing]);
    render(<AfterPitchPage />);
    await screen.findByText(BUSY, undefined, { timeout: 8000 });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 10 * 60_000);
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    const line = await screen.findByText("Nothing new has been saved yet. You can run it again; if the earlier run is still going, you will be told, and nothing is run twice.", undefined, { timeout: 8000 });
    expect(line.closest('[role="alert"]')).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(state.posts).toBe(1);
  });

  it("503 that could not start: the route's sentence is the alert, with no read-back, and Try again builds", async () => {
    stubBrowserApis();
    const SAID = "Couldn't start this right now. Please try again.";
    const state = serve([async () => new Response(JSON.stringify({ error: SAID }), { status: 503 })], [saved]);
    render(<AfterPitchPage />);
    const line = await screen.findByText(SAID, undefined, { timeout: 8000 });
    expect(line.closest('[role="alert"]')).toBeTruthy();
    expect(screen.queryByText(/Transcription is temporarily unavailable|brief hiccup|may still be building|may have been built/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Check again" })).toBeNull();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(state.readsAfterLoad).toBe(0);
    expect(state.posts).toBe(1);
  });
});

/**
 * Review round 43: a failed read of the stored review on open was taken as "none stored", and the automatic heal built
 * (and paid for) a review that may exist. Nothing is built until a read works; Try again only reads.
 */
describe("After Pitch: the stored review could not be read on open", () => {
  it("builds nothing, says so, and Try again reads; a read that shows nothing then builds once", async () => {
    stubBrowserApis();
    let gets = 0;
    let posts = 0;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url.endsWith("/after-pitch") && method === "POST") { posts += 1; return new Response(JSON.stringify({ summary: SUMMARY, isOwner: true }), { status: 200 }); }
      if (url.endsWith("/after-pitch")) { gets += 1; return gets <= 2 ? new Response("{}", { status: 500 }) : new Response(JSON.stringify({ summary: null, isOwner: true }), { status: 200 }); }
      if (url.endsWith("/sales-session/sess-1")) return new Response(JSON.stringify({ session: SESSION }), { status: 200 });
      return new Response("{}", { status: 200 });
    }));
    render(<AfterPitchPage />);
    const line = (await screen.findByText(/Couldn.t load your review, so building one waits until it loads\./, undefined, { timeout: 8000 })).closest('[role="alert"]') as HTMLElement;
    expect(line).toBeTruthy();
    expect(posts).toBe(0);
    expect(screen.queryByRole("button", { name: "Rebuild summary" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/It still did not load\./, undefined, { timeout: 8000 })).toBeTruthy();
    expect(posts).toBe(0);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/You opened with the street/, undefined, { timeout: 8000 })).toBeTruthy();
    expect(posts).toBe(1);
  });
});

/**
 * Review round 45. A read of the stored review refused because the sign-in ended said only that it could not load, beside
 * a Try again that cannot work signed out: it now says so and offers Sign in. And a build lost after an earlier busy
 * answer was settled says the lost build's own words: the earlier busy run is not the one this press waited on.
 */
describe("After Pitch: review round 45", () => {
  it("the stored review refused for a sign-in that ended: says so, offers Sign in, and builds nothing", async () => {
    stubBrowserApis();
    let posts = 0;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url.endsWith("/after-pitch") && method === "POST") { posts += 1; return new Response(JSON.stringify({ summary: SUMMARY, isOwner: true }), { status: 200 }); }
      if (url.endsWith("/after-pitch")) return new Response(JSON.stringify({ error: "Not authenticated." }), { status: 401 });
      if (url.endsWith("/sales-session/sess-1")) return new Response(JSON.stringify({ session: SESSION }), { status: 200 });
      return new Response("{}", { status: 200 });
    }));
    render(<AfterPitchPage />);
    const said = await screen.findByText("Couldn't load your review. Your sign-in has ended. Sign in again.", undefined, { timeout: 8000 });
    const line = said.closest('[role="alert"]') as HTMLElement;
    expect(line).toBeTruthy();
    expect(line.querySelector("a")?.textContent).toBe("Sign in");
    expect(screen.queryByText(/so building one waits until it loads/)).toBeNull();
    expect(posts).toBe(0);
  });

  it("a read that failed for another reason keeps its own line, with no Sign in", async () => {
    stubBrowserApis();
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/after-pitch")) return new Response(JSON.stringify({ error: "Enter your code.", mfa: true }), { status: 401 });
      if (url.endsWith("/sales-session/sess-1")) return new Response(JSON.stringify({ session: SESSION }), { status: 200 });
      return new Response("{}", { status: 200 });
    }));
    render(<AfterPitchPage />);
    const said = await screen.findByText("Couldn't load your review, so building one waits until it loads.", undefined, { timeout: 8000 });
    expect(said.closest('[role="alert"]')?.querySelector("a")).toBeNull();
    expect(screen.queryByText(/Your sign-in has ended/)).toBeNull();
  });

  it("a build lost after a busy answer was settled says the lost build's words, not the busy run's", async () => {
    stubBrowserApis();
    const BUSY = "This is still being worked on. Check again in a minute.";
    const state = serve([async () => new Response(JSON.stringify({ error: BUSY, building: true }), { status: 409 }), dropped], [nothing, readFails]);
    render(<AfterPitchPage />);
    await screen.findByText(BUSY, undefined, { timeout: 8000 });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 10 * 60_000);
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    await screen.findByText(/^Nothing new has been saved yet\./, undefined, { timeout: 8000 });
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    const title = await screen.findByText("Your review may have been built", undefined, { timeout: 8000 });
    expect(title.closest('[role="alert"]')).toBeTruthy();
    expect(screen.queryByText(BUSY)).toBeNull();
    expect(screen.queryByText(/Couldn't check whether the run already going/)).toBeNull();
    expect(screen.getByRole("button", { name: "Check again" })).toBeTruthy();
    expect(state.posts).toBe(2);
  });
});
