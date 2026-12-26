// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";

/**
 * Review round 43. "Rewrite it shorter" and "Prepare my coaching" are paid runs. A run already going for the call answers
 * 409 with building:true; the screen said "Try again in a minute" and the button paid again once that run had stored its
 * result. Now the route's sentence shows with a read-only Check again, and the paid button waits. A lost answer to
 * Prepare my coaching used to say it failed and offer the run again; it now reads the stored coaching first, and holds
 * the button while the run may still be going.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false, useCurrentUserRole: () => "Member", isCompanyAdminRole: () => false }));
import { MacroCallView, COACHING_LOST_STOPPED } from "../MacroCallView";
import { claimStaleMs, LOST_MARGIN_MS } from "@/lib/http/lostAnswer";

const BUSY = "This is still being worked on. Check again in a minute.";
const LONG = "**Overview.** " + "Ben runs a gate shop and wants a second rep. ".repeat(20);
const SHORT = "Ben wants a second rep by March.";
const BRIEF = { available: true, brief: null, review: null, prospect: null, label: "Ben", isOwner: true, reason: null };
const REVIEW = { strengths: [{ point: "You asked about the fence first.", example: "" }], growthAreas: [], closing: "" };
const res = (body: unknown, status = 200) => Promise.resolve({ ok: status < 300, status, json: () => Promise.resolve(body) });

const st = { rewritePosts: 0, reviewPosts: 0, briefs: [LONG] as string[], reviews: [null] as Array<unknown>, reviewFails: false };
function serve(opts: { rewrite?: () => Promise<unknown>; review?: () => Promise<unknown> }) {
  st.rewritePosts = 0;
  st.reviewPosts = 0;
  let b = 0;
  let r = 0;
  vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
    if (url.includes("/summarize?only=summary") && init?.method === "POST") { st.rewritePosts += 1; return opts.rewrite!(); }
    if (url.includes("/summarize")) return res({ summary: st.briefs[Math.min(b++, st.briefs.length - 1)] });
    if (url.includes("/sales-session/review") && init?.method === "POST") { st.reviewPosts += 1; return opts.review!(); }
    if (url.includes("/sales-session/review")) {
      if (st.reviewFails && r > 0) return res({ error: "x" }, 500);
      return res({ review: st.reviews[Math.min(r++, st.reviews.length - 1)] });
    }
    if (url.includes("/pitch-score")) return res({ pitch: null });
    if (url.includes("/pipeline-link")) return res({ remote: true, live: false, isOwner: true, label: "Ben", prospect: null, options: [] });
    if (url.includes("/brief")) return res(BRIEF);
    if (url.includes("/followup")) return res({ drafts: [] });
    return res({}, 404);
  }));
}
beforeEach(() => {
  window.localStorage.clear();
  st.briefs = [LONG];
  st.reviews = [null];
  st.reviewFails = false;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-25T10:00:00Z"));
});
afterEach(() => { window.sessionStorage.clear(); cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });
const statusOf = async (text: string) => (await screen.findByText(text, { exact: false })).closest('[role="status"]') as HTMLElement;
/*
  Controls are found by their text, not by role (review round 45). This file timed out under a loaded machine: a role
  query works out every element's computed style in jsdom, and a findBy re-runs its query on every change to the page, so
  a render that sets state a dozen times paid for that many style walks inside one wait. A text query is a plain walk.
*/
const control = (text: string, root: HTMLElement = document.body, kind = "button") => {
  const el = within(root).getAllByText(text).map((n) => n.closest(kind)).find(Boolean);
  if (!el) throw new Error(`No ${kind} reads "${text}"`);
  return el as HTMLButtonElement;
};
const findControl = (text: string, root?: HTMLElement, kind?: string) => waitFor(() => control(text, root, kind));
const openCoaching = async () => fireEvent.click(await findControl("Coaching", undefined, '[role="tab"]'));

describe("Rewrite it shorter: a run already going", () => {
  it("shows the sentence with Check again, holds the button, and shows the new brief once it is stored", async () => {
    serve({ rewrite: () => res({ error: BUSY, building: true }, 409) });
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    fireEvent.click(await findControl("Rewrite it shorter"));
    const line = await statusOf(BUSY);
    expect(control("Rewrite it shorter").disabled).toBe(true);
    st.briefs = [SHORT];
    fireEvent.click(control("Check again", line));
    expect(await screen.findByText(SHORT)).toBeTruthy();
    expect(screen.queryByText(BUSY)).toBeNull();
    expect(st.rewritePosts).toBe(1);
  });

  // Review round 46: the server's own post-call run may hold this claim for up to 300 s, so the busy hold outlasts the
  // pressed route's minute and frees only once that window plus the margin has passed since the press.
  it("a run already going stays held past the route's minute, and frees after the holder's window with nothing new", async () => {
    serve({ rewrite: () => res({ error: BUSY, building: true }, 409) });
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    fireEvent.click(await findControl("Rewrite it shorter"));
    const line = await statusOf(BUSY);
    vi.setSystemTime(Date.now() + 80_000);
    fireEvent.click(control("Check again", line));
    await within(line).findByText(/Nothing new yet\./);
    expect(control("Rewrite it shorter").disabled).toBe(true);
    vi.setSystemTime(Date.now() + 240_000);
    fireEvent.click(control("Check again", line));
    expect((await screen.findByText("Nothing new has been saved yet. You can run it again; if the earlier run is still going, you will be told, and nothing is run twice.")).getAttribute("role")).toBe("status");
    await waitFor(() => expect(control("Rewrite it shorter").disabled).toBe(false));
    expect(st.rewritePosts).toBe(1);
  });

  it("no answer and nothing new yet, too soon to mean nothing was saved: held behind Check again", async () => {
    serve({ rewrite: () => Promise.reject(new TypeError("Failed to fetch")) });
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    fireEvent.click(await findControl("Rewrite it shorter"));
    await statusOf("The server has not answered yet, so the brief may still be being rewritten. Use Check again in a minute to read it before rewriting again, so it is not run twice.");
    expect(screen.queryByText(/the brief was not rewritten/)).toBeNull();
    expect(control("Rewrite it shorter").disabled).toBe(true);
    expect(st.rewritePosts).toBe(1);
  });
});

describe("Prepare my coaching", () => {
  it("a run already going: the sentence with Check again, the button held, and the coaching once it is stored", async () => {
    serve({ review: () => res({ error: BUSY, building: true }, 409) });
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    await openCoaching();
    const btn = await findControl("Prepare my coaching");
    fireEvent.click(btn);
    const line = await statusOf(BUSY);
    expect(control("Prepare my coaching").disabled).toBe(true);
    expect(screen.queryByText(/Couldn't prepare your coaching/)).toBeNull();
    fireEvent.click(control("Check again", line));
    await within(line).findByText(/Nothing new yet\./);
    st.reviews = [REVIEW];
    fireEvent.click(control("Check again", line));
    expect(await screen.findByText("You asked about the fence first.")).toBeTruthy();
    expect(st.reviewPosts).toBe(1);
  });

  it("a run already going, checked after its time with nothing stored: the button comes back with its own line", async () => {
    serve({ review: () => res({ error: BUSY, building: true }, 409) });
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    await openCoaching();
    fireEvent.click(await findControl("Prepare my coaching"));
    const line = await statusOf(BUSY);
    vi.setSystemTime(Date.now() + 10 * 60_000);
    fireEvent.click(control("Check again", line));
    expect((await screen.findByText("Nothing new has been saved yet. You can run it again; if the earlier run is still going, you will be told, and nothing is run twice.")).getAttribute("role")).toBe("alert");
    await waitFor(() => expect(control("Prepare my coaching").disabled).toBe(false));
  });

  it("no answer: the stored coaching is read first and shown, with no second run", async () => {
    serve({ review: () => Promise.reject(new TypeError("Failed to fetch")) });
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    await openCoaching();
    const btn = await findControl("Prepare my coaching");
    st.reviews = [null, REVIEW];
    fireEvent.click(btn);
    expect(await screen.findByText("You asked about the fence first.")).toBeTruthy();
    expect(screen.queryByText(/Couldn't prepare your coaching/)).toBeNull();
    expect(st.reviewPosts).toBe(1);
  });

  it("no answer and a read that fails: held behind a Try again that only reads", async () => {
    serve({ review: () => Promise.reject(new TypeError("Failed to fetch")) });
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    await openCoaching();
    const btn = await findControl("Prepare my coaching");
    st.reviewFails = true;
    fireEvent.click(btn);
    const line = (await screen.findByText(/your coaching may have been written, and it could not be read/)).closest('[role="alert"]') as HTMLElement;
    expect(control("Prepare my coaching").disabled).toBe(true);
    st.reviewFails = false;
    st.reviews = [REVIEW];
    fireEvent.click(control("Try again", line));
    expect(await screen.findByText("You asked about the fence first.")).toBeTruthy();
    expect(st.reviewPosts).toBe(1);
  });

  it("no answer and nothing stored, too soon: held behind Check again", async () => {
    serve({ review: () => Promise.reject(new TypeError("Failed to fetch")) });
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    await openCoaching();
    fireEvent.click(await findControl("Prepare my coaching"));
    await statusOf("The server has not answered yet, so your coaching may still be being written. Use Check again in a minute to read it before preparing it again, so it is not run twice.");
    expect(control("Prepare my coaching").disabled).toBe(true);
  });
});

/*
  Review round 45 (mutation survivors). A busy rewrite checked after its time says the busy line's own words, not the lost
  answer's; a gateway timeout (the run has stopped) is read once and settled at once; a 2xx cut off is read back rather
  than called too thin to coach from.
*/
describe("Review round 45: what a settled busy or lost run says", () => {
  it("Rewrite it shorter, busy, checked after its time with nothing new: the busy line's words, and the button free", async () => {
    serve({ rewrite: () => res({ error: BUSY, building: true }, 409) });
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    fireEvent.click(await findControl("Rewrite it shorter"));
    const line = await statusOf(BUSY);
    vi.setSystemTime(Date.now() + 10 * 60_000);
    fireEvent.click(control("Check again", line));
    const said = await screen.findByText("Nothing new has been saved yet. You can run it again; if the earlier run is still going, you will be told, and nothing is run twice.");
    expect(said.getAttribute("role")).toBe("status");
    expect(screen.queryByText(/the brief was not rewritten/)).toBeNull();
    await waitFor(() => expect(control("Rewrite it shorter").disabled).toBe(false));
    expect(st.rewritePosts).toBe(1);
  });

  // Review round 48: a gateway timeout leaves the run's claim in place until its window is up, so the button is not freed
  // at once any more; it is held with the stopped line, and a Check again after that window says no coaching was saved.
  it("Prepare my coaching, a gateway timeout and nothing stored: held with the stopped line, then freed after the claim's window", async () => {
    serve({ review: () => Promise.resolve({ ok: false, status: 504, json: () => Promise.reject(new SyntaxError("html")) }) });
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    await openCoaching();
    fireEvent.click(await findControl("Prepare my coaching"));
    const line = await statusOf(COACHING_LOST_STOPPED);
    expect(control("Prepare my coaching").disabled).toBe(true);
    expect(screen.queryByText(/may still be being written/)).toBeNull();
    vi.setSystemTime(Date.now() + claimStaleMs(300) + LOST_MARGIN_MS + 1_000);
    fireEvent.click(control("Check again", line));
    const said = await screen.findByText("The server did not answer, and no coaching was saved. Prepare it again when you are ready.");
    expect(said.closest('[role="alert"]')).toBeTruthy();
    await waitFor(() => expect(control("Prepare my coaching").disabled).toBe(false));
    expect(st.reviewPosts).toBe(1);
  });

  it("Prepare my coaching, a 2xx whose body was cut off: the stored coaching is read and shown, not called too thin", async () => {
    serve({ review: () => Promise.resolve({ ok: true, status: 200, json: () => Promise.reject(new SyntaxError("cut off")) }) });
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    await openCoaching();
    const btn = await findControl("Prepare my coaching");
    st.reviews = [null, REVIEW];
    fireEvent.click(btn);
    expect(await screen.findByText("You asked about the fence first.")).toBeTruthy();
    expect(screen.queryByText(/There isn't enough of your side/)).toBeNull();
    expect(st.reviewPosts).toBe(1);
  });
});
