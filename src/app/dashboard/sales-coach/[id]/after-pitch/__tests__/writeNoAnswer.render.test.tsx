// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { stubBrowserApis } from "@/test/visual";
import { MAY_HAVE_GONE_THROUGH, UNSURE_TITLE } from "@/lib/http/fetchJson";

/**
 * Batch I (2026-12-24): on After Pitch, a rename or a result whose answer was lost said "wasn't saved" (and "the call
 * keeps its old name"). Either may have landed, and the result log is append-only. Each now says it may have gone
 * through and reads the call again.
 */
const toastError = vi.fn();
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ error: toastError, success: vi.fn(), info: vi.fn() }) }));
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

afterEach(() => { window.sessionStorage.clear(); cleanup(); vi.unstubAllGlobals(); toastError.mockReset(); });

const SESSION = {
  id: "sess-1", context: "in_person", clientLabel: "Door 17", audioDurationSeconds: 163, audioAssetUrl: null, territory: null,
  approach: null, offer: null, startedAt: "2026-09-20T15:02:00.000Z", endedAt: "2026-09-20T15:05:43.000Z", outcome: null, dealValue: null,
};
const SUMMARY = {
  hasSignal: true,
  narrative: { hasSignal: true, strengths: [{ point: "You opened with the street.", example: "On Maple this week." }], growthAreas: [], closing: "Attach a reason to the question." },
  moments: [], scores: [], cueLoop: [], focus: null,
};

function serve(write: "rename" | "outcome") {
  // Once the write has been tried, the call reads back with the change in it: the write landed and only its answer was lost.
  const state = { sessionReads: 0, written: false };
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    if (write === "outcome" && url.includes("/outcome") && method === "POST") { state.written = true; throw new TypeError("Failed to fetch"); }
    if (write === "rename" && url.endsWith("/sales-session/sess-1") && method === "PATCH") { state.written = true; throw new TypeError("Failed to fetch"); }
    if (url.includes("/after-pitch")) return new Response(JSON.stringify({ summary: SUMMARY, isOwner: true }), { status: 200 });
    if (url.includes("/segments")) return new Response(JSON.stringify({ segments: [] }), { status: 200 });
    if (url.endsWith("/sales-session/sess-1")) { state.sessionReads += 1; const landed = !state.written ? {} : write === "rename" ? { clientLabel: "Angry customer" } : { outcome: "follow_up" };
      return new Response(JSON.stringify({ session: { ...SESSION, ...landed } }), { status: 200 }); }
    return new Response("{}", { status: 200 });
  }));
  return state;
}

describe("After Pitch writes with no answer", () => {
  it("a result with no answer says it may have been saved and reads the call again", async () => {
    stubBrowserApis();
    const state = serve("outcome");
    render(<AfterPitchPage />);
    const sold = await screen.findByRole("button", { name: "Follow-up" }, { timeout: 8000 });
    const before = state.sessionReads;
    fireEvent.click(sold);
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(UNSURE_TITLE, MAY_HAVE_GONE_THROUGH));
    await waitFor(() => expect(state.sessionReads).toBe(before + 1));
    expect(toastError).not.toHaveBeenCalledWith("The result wasn't saved", expect.anything());
    // The result read back from the server is the one shown as chosen.
    await waitFor(() => expect(screen.getByRole("button", { name: "Follow-up" }).className).toMatch(/text-brand/));
  });

  it("a rename with no answer says it may have been saved and reads the call again", async () => {
    stubBrowserApis();
    const state = serve("rename");
    render(<AfterPitchPage />);
    fireEvent.click(await screen.findByRole("button", { name: "rename" }, { timeout: 8000 }));
    fireEvent.change(screen.getByLabelText("Name this call"), { target: { value: "Angry customer" } });
    const before = state.sessionReads;
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(UNSURE_TITLE, MAY_HAVE_GONE_THROUGH));
    await waitFor(() => expect(state.sessionReads).toBe(before + 1));
    expect(toastError).not.toHaveBeenCalledWith("The new name wasn't saved", expect.anything());
    // The name read back from the server is the one shown.
    expect(await screen.findByText(/Angry customer/)).toBeTruthy();
  });
});
