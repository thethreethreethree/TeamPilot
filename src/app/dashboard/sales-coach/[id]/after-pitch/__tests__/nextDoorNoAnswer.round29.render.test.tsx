// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { stubBrowserApis } from "@/test/visual";

/**
 * Cross-exam round 29. Start Next Door with no answer sets the page's one `error`, which REPLACES the summary panel and
 * sits over a "Try again" button wired to generate(): the person reads "the session may have started. Check your
 * sessions before starting another" directly above "Try again", the summary they were reading is gone, and the button
 * POSTs the after-pitch summary again (a second AI run), not the start. Fixed: the start has its own line next to its
 * button; a may-have-started line keeps the button off and links to the sessions list; a refusal lets them try again.
 */
const nav = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ error: vi.fn(), success: vi.fn(), info: vi.fn() }) }));
vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "sess-1" }),
  useRouter: () => ({ push: nav.push, replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/dashboard/sales-coach/sess-1/after-pitch",
}));
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children?: ReactNode }) => <>{children}</> }));
vi.mock("@/components/experience/ExperienceModeProvider", () => ({
  useExperienceMode: () => ({ isStandard: true, isExpert: false, loaded: true }),
}));
import AfterPitchPage from "../page";

afterEach(() => { window.sessionStorage.clear(); cleanup(); vi.unstubAllGlobals(); nav.push.mockReset(); });

const SESSION = {
  id: "sess-1", context: "in_person", clientLabel: "Door 17", audioDurationSeconds: 163, audioAssetUrl: null, territory: null,
  approach: null, offer: null, startedAt: "2026-09-20T15:02:00.000Z", endedAt: "2026-09-20T15:05:43.000Z", outcome: "sold", dealValue: null,
};
const SUMMARY = {
  hasSignal: true,
  narrative: { hasSignal: true, strengths: [{ point: "You opened with the street.", example: "On Maple this week." }], growthAreas: [], closing: "Attach a reason to the question." },
  moments: [], scores: [], cueLoop: [], focus: null,
};

describe("After Pitch: Start Next Door with no answer", () => {
  function serve(post: () => Promise<Response>) {
    const calls = { starts: 0 };
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url === "/api/coach/sales-session" && method === "POST") { calls.starts += 1; return post(); }
      if (url.includes("/after-pitch")) return new Response(JSON.stringify({ summary: SUMMARY, isOwner: true }), { status: 200 });
      if (url.includes("/segments")) return new Response(JSON.stringify({ segments: [] }), { status: 200 });
      if (url.endsWith("/sales-session/sess-1")) return new Response(JSON.stringify({ session: SESSION }), { status: 200 });
      return new Response("{}", { status: 200 });
    }));
    return calls;
  }

  it("keeps the summary on screen and offers no 'Try again' under 'may have started'", async () => {
    stubBrowserApis();
    serve(async () => { throw new TypeError("Failed to fetch"); });
    render(<AfterPitchPage />);
    await screen.findByText("You opened with the street.", undefined, { timeout: 8000 });
    fireEvent.click(await screen.findByRole("button", { name: /Start Next Door/ }));
    await screen.findByText(/the session may have started/);
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(screen.queryByText("You opened with the street.")).not.toBeNull();
  });

  it("a may-have-started line keeps the button off and links to the sessions list", async () => {
    stubBrowserApis();
    const calls = serve(async () => { throw new TypeError("Failed to fetch"); });
    render(<AfterPitchPage />);
    await screen.findByText("You opened with the street.", undefined, { timeout: 8000 });
    const start = await screen.findByRole("button", { name: /Start Next Door/ });
    fireEvent.click(start);
    const line = await screen.findByText(/the session may have started/);
    expect(line.closest("[role=alert]")).not.toBeNull();
    expect(screen.getByRole("link", { name: "Open your sessions" }).getAttribute("href")).toBe("/dashboard/sales-coach/sessions");
    expect((screen.getByRole("button", { name: /Start Next Door/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /Start Next Door/ }));
    expect(calls.starts).toBe(1);
  });

  it("a start whose answer was cut off links to the sessions and keeps the button off (cross-exam round 30, M29)", async () => {
    stubBrowserApis();
    const calls = serve(async () => new Response("", { status: 201 }));
    render(<AfterPitchPage />);
    await screen.findByText("You opened with the street.", undefined, { timeout: 8000 });
    fireEvent.click(await screen.findByRole("button", { name: /Start Next Door/ }));
    await screen.findByText(/the answer was cut off/);
    expect(screen.getByRole("link", { name: "Open your sessions" }).getAttribute("href")).toBe("/dashboard/sales-coach/sessions");
    expect((screen.getByRole("button", { name: /Start Next Door/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(calls.starts).toBe(1);
    expect(nav.push).not.toHaveBeenCalled();
  });

  it("a refusal says why and lets them start again", async () => {
    stubBrowserApis();
    const calls = serve(async () => new Response(JSON.stringify({ error: "You have reached today's session limit." }), { status: 429 }));
    render(<AfterPitchPage />);
    await screen.findByText("You opened with the street.", undefined, { timeout: 8000 });
    fireEvent.click(await screen.findByRole("button", { name: /Start Next Door/ }));
    await screen.findByText("You have reached today's session limit.");
    expect(screen.queryByRole("link", { name: "Open your sessions" })).toBeNull();
    expect(screen.queryByText("You opened with the street.")).not.toBeNull();
    await waitFor(() => expect((screen.getByRole("button", { name: /Start Next Door/ }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: /Start Next Door/ }));
    await waitFor(() => expect(calls.starts).toBe(2));
  });
});
