// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/**
 * "Rewrite it shorter" is a paid AI run that stores a new brief. A lost answer said "The server could not be reached"
 * (untrue for a cut-off answer) and the next press ran it again. Now a lost answer reads the stored brief: a new one is
 * shown, a read that worked and shows nothing new says so and leaves the button free, and a failed read holds the
 * button behind a Try again that only reads.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({
  useIsSalesCoachManager: () => false,
  useCurrentUserRole: () => "Member",
  isCompanyAdminRole: () => false,
}));

import { MacroCallView, BRIEF_LOST_STOPPED } from "../MacroCallView";

const LONG = "**Overview.** " + "Ben runs a gate shop and wants a second rep. ".repeat(20);
const SHORT = "Ben wants a second rep by March.";
const BRIEF = { available: true, brief: null, review: null, prospect: null, label: "Ben", isOwner: true, reason: null };
const res = (body: unknown, status = 200) => Promise.resolve({ ok: status < 300, status, json: () => (body === undefined ? Promise.reject(new SyntaxError("cut off")) : Promise.resolve(body)) });

let posts = 0;
function serve(post: () => Promise<unknown>, reads: Array<"fail" | string>) {
  posts = 0;
  let r = 0;
  vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
    if (url.includes("/summarize?only=summary") && init?.method === "POST") { posts += 1; return post(); }
    if (url.includes("/summarize")) {
      const l = reads[Math.min(r++, reads.length - 1)]!;
      return l === "fail" ? res({ error: "x" }, 500) : res({ summary: l });
    }
    if (url.includes("/pipeline-link")) return res({ remote: true, live: false, isOwner: true, label: "Ben", prospect: null, options: [] });
    if (url.includes("/brief")) return res(BRIEF);
    if (url.includes("/followup")) return res({ drafts: [] });
    return res({}, 404);
  }));
}
beforeEach(() => window.localStorage.clear());
afterEach(() => { window.sessionStorage.clear(); cleanup(); vi.unstubAllGlobals(); });

async function press() {
  render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
  fireEvent.click(await screen.findByRole("button", { name: "Rewrite it shorter" }));
}

describe("MacroCallView: a rewrite whose answer was lost", () => {
  it("no answer, and the read shows a new brief: it is shown, with no second run", async () => {
    serve(() => Promise.reject(new TypeError("Failed to fetch")), [LONG, SHORT]);
    await press();
    expect(await screen.findByText(SHORT)).toBeTruthy();
    expect(screen.queryByText(/could not be reached/)).toBeNull();
    expect(posts).toBe(1);
  });

  it("a 2xx with no body reads the brief instead of saying it failed", async () => {
    serve(() => res(undefined), [LONG, SHORT]);
    await press();
    expect(await screen.findByText(SHORT)).toBeTruthy();
  });

  // Review round 48: a gateway timeout means the platform stopped the run before it let go of its claim, so the button
  // stays held with the stopped line until the claim's window is up (MacroCallView.timedOut covers the clock).
  it("a gateway timeout with no sentence, and a read that shows the same brief: held with the stopped line, not freed", async () => {
    serve(() => res(null, 504), [LONG, LONG]);
    await press();
    const line = await screen.findByText(BRIEF_LOST_STOPPED, { exact: false });
    expect(line.closest('[role="status"]')).toBeTruthy();
    expect((screen.getByRole("button", { name: "Rewrite it shorter" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByText(/the brief was not rewritten/)).toBeNull();
    expect(posts).toBe(1);
  });

  it("a failed read holds the button; Try again only reads, and a new brief is then shown", async () => {
    serve(() => Promise.reject(new TypeError("Failed to fetch")), [LONG, "fail", SHORT]);
    await press();
    expect(await screen.findByText(/the brief may have been rewritten, and it could not be read\. Rewrite it shorter waits/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Rewrite it shorter" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(SHORT)).toBeTruthy();
    expect(posts).toBe(1);
  });

  it("a refusal with a sentence shows that sentence and reads nothing", async () => {
    serve(() => res({ error: "Writing the brief took too long." }, 502), [LONG]);
    await press();
    expect((await screen.findByText("Writing the brief took too long.")).getAttribute("role")).toBe("alert");
    expect(screen.queryByText(/did not answer/)).toBeNull();
  });
});
