// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { stubBrowserApis } from "@/test/visual";

/**
 * Supervisor round 28: a 200 cut off on the way back. "Start Next Door" read `next.id` from an empty body and showed
 * "Cannot read properties of undefined (reading 'id')", inviting a second door. A rename or result set the call to
 * undefined, so the header and "Start Next Door" vanished until a reload. Now: the door says it started; the call on
 * screen is kept and read again.
 */
const toastError = vi.fn();
const nav = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ error: toastError, success: vi.fn(), info: vi.fn() }) }));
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

afterEach(() => { window.sessionStorage.clear(); cleanup(); vi.unstubAllGlobals(); toastError.mockReset(); nav.push.mockReset(); });

const SESSION = {
  id: "sess-1", context: "in_person", clientLabel: "Door 17", audioDurationSeconds: 163, audioAssetUrl: null, territory: null,
  approach: null, offer: null, startedAt: "2026-09-20T15:02:00.000Z", endedAt: "2026-09-20T15:05:43.000Z", outcome: null, dealValue: null,
};
const SUMMARY = {
  hasSignal: true,
  narrative: { hasSignal: true, strengths: [{ point: "You opened with the street.", example: "On Maple this week." }], growthAreas: [], closing: "Attach a reason to the question." },
  moments: [], scores: [], cueLoop: [], focus: null,
};

function serve(cut: "start" | "rename" | "outcome") {
  const state = { sessionReads: 0, starts: 0 };
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    if (url === "/api/coach/sales-session" && method === "POST") { state.starts += 1; return new Response(cut === "start" ? "{}" : JSON.stringify({ session: { id: "next-1" } }), { status: 200 }); }
    if (cut === "outcome" && url.includes("/outcome") && method === "POST") return new Response("{}", { status: 200 });
    if (cut === "rename" && url.endsWith("/sales-session/sess-1") && method === "PATCH") return new Response("{}", { status: 200 });
    if (url.includes("/after-pitch")) return new Response(JSON.stringify({ summary: SUMMARY, isOwner: true }), { status: 200 });
    if (url.includes("/segments")) return new Response(JSON.stringify({ segments: [] }), { status: 200 });
    if (url.endsWith("/sales-session/sess-1")) {
      state.sessionReads += 1;
      return new Response(JSON.stringify({ session: { ...SESSION, outcome: state.sessionReads > 1 ? "follow_up" : "sold", clientLabel: state.sessionReads > 1 ? "Angry customer" : "Door 17" } }), { status: 200 });
    }
    return new Response("{}", { status: 200 });
  }));
  return state;
}

describe("After Pitch: an answer cut off on the way back", () => {
  it("Start Next Door says the door started, never a raw program error, and opens nothing", async () => {
    stubBrowserApis();
    const state = serve("start");
    render(<AfterPitchPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Start Next Door/ }, { timeout: 8000 }));
    const line = await screen.findByText(/The next door started, but the answer was cut off/);
    expect(line.textContent).not.toMatch(/undefined|reading/);
    expect(state.starts).toBe(1);
    expect(nav.push).not.toHaveBeenCalled();
  });

  it("a result keeps the call on screen and reads it again", async () => {
    stubBrowserApis();
    const state = serve("outcome");
    render(<AfterPitchPage />);
    const follow = await screen.findByRole("button", { name: "Follow-up" }, { timeout: 8000 });
    const before = state.sessionReads;
    fireEvent.click(follow);
    await waitFor(() => expect(state.sessionReads).toBe(before + 1));
    expect(screen.getByRole("button", { name: /Start Next Door/ })).toBeTruthy();
    await waitFor(() => expect(screen.getByRole("button", { name: "Follow-up" }).className).toMatch(/text-brand/));
  });

  it("a rename keeps the call on screen and reads it again", async () => {
    stubBrowserApis();
    const state = serve("rename");
    render(<AfterPitchPage />);
    fireEvent.click(await screen.findByRole("button", { name: "rename" }, { timeout: 8000 }));
    fireEvent.change(screen.getByLabelText("Name this call"), { target: { value: "Angry customer" } });
    const before = state.sessionReads;
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(state.sessionReads).toBe(before + 1));
    expect(await screen.findByText(/Angry customer/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Start Next Door/ })).toBeTruthy();
  });
});
