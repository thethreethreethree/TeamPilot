// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import type { ReactNode } from "react";
import { stubBrowserApis } from "@/test/visual";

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

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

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
const gateway: Post = async () => new Response("<html>An error occurred</html>", { status: 504 });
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
    const state = serve([dropped, async () => new Response(JSON.stringify({ summary: SUMMARY, isOwner: true }), { status: 200 })], [nothing]);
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
    const state = serve([dropped], [async () => new Response(JSON.stringify({ summary: BLANK, isOwner: true }), { status: 200 })], BLANK);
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
