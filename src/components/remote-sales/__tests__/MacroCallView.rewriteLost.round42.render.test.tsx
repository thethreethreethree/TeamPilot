// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";

/**
 * Review round 42: "Rewrite it shorter" is a paid run. M5: after one rewrite, a second whose answer was lost must tell
 * a new brief from the brief as it was before THAT press, not before the first. M8: two clicks in one tick start one run.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false, useCurrentUserRole: () => "Member", isCompanyAdminRole: () => false }));
import { MacroCallView } from "../MacroCallView";

const LONG = "**Overview.** " + "Ben runs a gate shop and wants a second rep. ".repeat(20);
const LONG2 = "**Overview.** " + "Ben wants a second rep and asked about pricing. ".repeat(18);
const BRIEF = { available: true, brief: null, review: null, prospect: null, label: "Ben", isOwner: true, reason: null };
const res = (body: unknown, status = 200) => Promise.resolve({ ok: status < 300, status, json: () => Promise.resolve(body) });

let posts = 0;
function serve(postAnswers: Array<() => Promise<unknown>>, reads: string[]) {
  posts = 0;
  let r = 0;
  vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
    if (url.includes("/summarize?only=summary") && init?.method === "POST") return postAnswers[Math.min(posts++, postAnswers.length - 1)]!();
    if (url.includes("/summarize")) return res({ summary: reads[Math.min(r++, reads.length - 1)] });
    if (url.includes("/pipeline-link")) return res({ remote: true, live: false, isOwner: true, label: "Ben", prospect: null, options: [] });
    if (url.includes("/brief")) return res(BRIEF);
    if (url.includes("/followup")) return res({ drafts: [] });
    return res({}, 404);
  }));
}
beforeEach(() => window.localStorage.clear());
afterEach(() => { window.sessionStorage.clear(); cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("MacroCallView: a second rewrite (review round 42)", () => {
  it("M5: after one rewrite, a second with no answer whose read shows the same brief says it was not rewritten", async () => {
    // The first press answers with LONG2; the second gets no answer, and the read shows LONG2 still.
    // The second answer is lost after the route's whole time has passed, so a read showing nothing new means nothing was
    // saved (review round 43: sooner, the rewrite may still be running and the button is held).
    vi.useFakeTimers({ toFake: ["Date"] });
    serve([() => res({ summary: LONG2 }), () => { vi.setSystemTime(Date.now() + 5 * 60_000); return Promise.reject(new TypeError("Failed to fetch")); }], [LONG, LONG2]);
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "Rewrite it shorter" }));
    await screen.findByText(/asked about pricing/);
    await waitFor(() => expect((screen.getByRole("button", { name: "Rewrite it shorter" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Rewrite it shorter" }));
    expect(await screen.findByText("The server did not answer, and the brief was not rewritten. Press Rewrite it shorter when you are ready.")).toBeTruthy();
    expect(screen.queryByText("The brief was rewritten.")).toBeNull();
    expect(posts).toBe(2);
  });

  it("M8: two clicks in one tick start one paid rewrite", async () => {
    serve([() => new Promise(() => {})], [LONG]);
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    const btn = await screen.findByRole("button", { name: "Rewrite it shorter" });
    // Both clicks land before React re-renders the button as disabled.
    act(() => {
      btn.click();
      btn.click();
    });
    await waitFor(() => expect(screen.getByRole("button", { name: "Rewriting…" })).toBeTruthy());
    expect(posts).toBe(1);
  });
});
