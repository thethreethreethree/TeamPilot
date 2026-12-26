// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within, act } from "@testing-library/react";

/**
 * Review round 48. When the platform stops a paid run at its maxDuration it answers 504 (or 408). The function never
 * reached the release of its run claim, so the claim stays until the press plus the claim's stale window, and a press
 * before then is refused as busy. Each paid button on this screen stays held over that window, with the sentence that
 * says the run stopped, and is freed only once the server has let go of it. Prepare it now and Rewrite it shorter press
 * routes whose claim the server's own post-call run also holds, so their window is that run's (SESSION_RUN_HOLDER_MAX_S).
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false, useCurrentUserRole: () => "Member", isCompanyAdminRole: () => false }));
import { MacroCallView, PREP_LOST_STOPPED, BRIEF_LOST_STOPPED, followupLostStopped, COACHING_LOST_STOPPED } from "../MacroCallView";
import { claimStaleMs, LOST_MARGIN_MS } from "@/lib/http/lostAnswer";
import { SESSION_RUN_HOLDER_MAX_S } from "@/lib/coach/v5/sessionRunWindow";

const LONG = "**Overview.** " + "Ben runs a gate shop and wants a second rep. ".repeat(20);
const NO_BRIEF = { available: true, remote: true, brief: null, review: null, prospect: null, label: "Ben", isOwner: true, reason: null };
const OLD_DRAFT = { id: "d0", channel: "email", subject: "Old", body: "An earlier email.", createdAt: "2026-12-20T10:00:00Z" };
const res = (body: unknown, status = 200) => Promise.resolve({ ok: status < 300, status, json: () => Promise.resolve(body) });
const timeout = () => Promise.resolve({ ok: false, status: 504, json: () => Promise.reject(new SyntaxError("html")) });

const st = { briefPosts: 0, followupPosts: 0, rewritePosts: 0, reviewPosts: 0 };
function serve() {
  vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
    if (url.includes("/summarize?only=summary") && init?.method === "POST") { st.rewritePosts += 1; return timeout(); }
    if (url.includes("/summarize")) return res({ summary: LONG });
    if (url.includes("/sales-session/review") && init?.method === "POST") { st.reviewPosts += 1; return timeout(); }
    if (url.includes("/sales-session/review")) return res({ review: null });
    if (url.includes("/pitch-score")) return res({ pitch: null });
    if (url.includes("/pipeline-link")) return res({ remote: true, live: false, isOwner: true, label: "Ben", prospect: null, options: [] });
    if (url.includes("/contacts")) return res({ contacts: [], suggestions: [] });
    if (url.includes("/followup") && init?.method === "POST") { st.followupPosts += 1; return timeout(); }
    if (url.includes("/followup")) return res({ available: true, drafts: [OLD_DRAFT] });
    if (url.includes("/brief") && init?.method === "POST") { st.briefPosts += 1; return timeout(); }
    if (url.includes("/brief")) return res(NO_BRIEF);
    return res({}, 404);
  }));
}
beforeEach(() => {
  window.localStorage.clear();
  Object.assign(st, { briefPosts: 0, followupPosts: 0, rewritePosts: 0, reviewPosts: 0 });
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"], shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-12-25T10:00:00Z"));
  serve();
});
afterEach(() => { window.sessionStorage.clear(); cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const control = (text: string, root: HTMLElement = document.body, kind = "button") => {
  const el = within(root).getAllByText(text).map((n) => n.closest(kind)).find(Boolean);
  if (!el) throw new Error(`No ${kind} reads "${text}"`);
  return el as HTMLButtonElement;
};
const findControl = (text: string, root?: HTMLElement, kind?: string) => waitFor(() => control(text, root, kind));
const statusOf = async (text: string) => (await screen.findByText(text, { exact: false })).closest('[role="status"]') as HTMLElement;
/** Move the clock (and every timer due by then) forward to `ms` after the press. */
let pressedAt = 0;
const advanceTo = async (ms: number) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(Math.max(0, pressedAt + ms - Date.now()));
  });
};
/** Let a read started by a click settle. */
const flush = () => act(async () => { await vi.advanceTimersByTimeAsync(20); });
const press = async (text: string) => {
  const btn = await findControl(text);
  pressedAt = Date.now();
  fireEvent.click(btn);
};

describe("MacroCallView: a paid run the platform stopped (504)", () => {
  it("Prepare it now stays held with the stopped line past the server's own run's minute, and is freed only after that run's claim window", async () => {
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    await press("Prepare it now");
    expect(await statusOf(PREP_LOST_STOPPED)).toBeTruthy();
    await advanceTo(60_000 + LOST_MARGIN_MS + 5_000);
    expect(screen.getByText(PREP_LOST_STOPPED, { exact: false }).closest('[role="status"]')).toBeTruthy();
    expect(control("Prepare it now").disabled).toBe(true);
    // The route's own claim window is not enough: the post-call run's window still holds the claim.
    await advanceTo(claimStaleMs(60) + LOST_MARGIN_MS + 5_000);
    expect(control("Prepare it now").disabled).toBe(true);
    await advanceTo(claimStaleMs(SESSION_RUN_HOLDER_MAX_S) + LOST_MARGIN_MS + 1_000);
    await waitFor(() => expect(control("Prepare it again anyway").disabled).toBe(false));
    expect(screen.queryByText(PREP_LOST_STOPPED, { exact: false })).toBeNull();
    expect(st.briefPosts).toBe(1);
  });

  it("Prepare it now: a busy answer is held for the server's own run window, not the route's minute (review round 48)", async () => {
    const base = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(((url: string, init?: { method?: string }) => {
      if (url.includes("/brief") && init?.method === "POST") {
        st.briefPosts += 1;
        return res({ error: "This is still being worked on. Check again in a minute.", building: true }, 409);
      }
      return base(url, init as RequestInit);
    }) as typeof fetch);
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    await press("Prepare it now");
    // The busy answer lands first, so the hold's own timer runs from the press as it would in use.
    expect(await statusOf("This is still being worked on. Check again in a minute.")).toBeTruthy();
    await advanceTo(claimStaleMs(60) + LOST_MARGIN_MS + 5_000);
    expect(control("Prepare it now").disabled).toBe(true);
    await advanceTo(SESSION_RUN_HOLDER_MAX_S * 1000 + LOST_MARGIN_MS + 1_000);
    await waitFor(() => expect(screen.getAllByRole("button", { name: /Prepare it/ }).some((b) => !(b as HTMLButtonElement).disabled)).toBe(true));
    expect(st.briefPosts).toBe(1);
  });

  it("Rewrite it shorter stays held with the stopped line, and a Check again frees it only after the server's own run's claim window", async () => {
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    await press("Rewrite it shorter");
    const line = await statusOf(BRIEF_LOST_STOPPED);
    await advanceTo(60_000 + LOST_MARGIN_MS + 5_000);
    fireEvent.click(control("Check again", line));
    await flush();
    await waitFor(() => expect(screen.getByText(/Nothing new yet\./)).toBeTruthy());
    expect(screen.getByText(BRIEF_LOST_STOPPED, { exact: false })).toBeTruthy();
    expect(control("Rewrite it shorter").disabled).toBe(true);
    await advanceTo(claimStaleMs(60) + LOST_MARGIN_MS + 5_000);
    fireEvent.click(control("Check again", screen.getByText(BRIEF_LOST_STOPPED, { exact: false }).closest('[role="status"]') as HTMLElement));
    await flush();
    await waitFor(() => expect(screen.getByText(/Nothing new yet\./)).toBeTruthy());
    expect(control("Rewrite it shorter").disabled).toBe(true);
    await advanceTo(claimStaleMs(SESSION_RUN_HOLDER_MAX_S) + LOST_MARGIN_MS + 1_000);
    fireEvent.click(control("Check again", screen.getByText(BRIEF_LOST_STOPPED, { exact: false }).closest('[role="status"]') as HTMLElement));
    expect(await statusOf("The server did not answer, and the brief was not rewritten. Press Rewrite it shorter when you are ready.")).toBeTruthy();
    await waitFor(() => expect(control("Rewrite it shorter").disabled).toBe(false));
    expect(st.rewritePosts).toBe(1);
  });

  it("Draft an email stays held with the stopped line at the route's minute plus the margin, and is freed only after the claim window", async () => {
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    await press("Draft an email");
    expect(await statusOf(followupLostStopped("email"))).toBeTruthy();
    await advanceTo(60_000 + LOST_MARGIN_MS + 5_000);
    expect(screen.getByText(followupLostStopped("email"), { exact: false }).closest('[role="status"]')).toBeTruthy();
    expect(control("Draft an email").disabled).toBe(true);
    await advanceTo(claimStaleMs(60) + LOST_MARGIN_MS - 1_000);
    expect(control("Draft an email").disabled).toBe(true);
    await advanceTo(claimStaleMs(60) + LOST_MARGIN_MS + 1_000);
    await waitFor(() => expect(control("Draft an email again anyway").disabled).toBe(false));
    expect(st.followupPosts).toBe(1);
  });

  it("Prepare my coaching stays held with the stopped line at the route's time plus the margin, and a Check again frees it only after the claim window", async () => {
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    fireEvent.click(await findControl("Coaching", undefined, '[role="tab"]'));
    await press("Prepare my coaching");
    const line = await statusOf(COACHING_LOST_STOPPED);
    await advanceTo(300_000 + LOST_MARGIN_MS + 5_000);
    fireEvent.click(control("Check again", line));
    await flush();
    await waitFor(() => expect(screen.getByText(/Nothing new yet\./)).toBeTruthy());
    expect(control("Prepare my coaching").disabled).toBe(true);
    await advanceTo(claimStaleMs(300) + LOST_MARGIN_MS + 1_000);
    fireEvent.click(control("Check again", screen.getByText(COACHING_LOST_STOPPED, { exact: false }).closest('[role="status"]') as HTMLElement));
    expect(await screen.findByText("The server did not answer, and no coaching was saved. Prepare it again when you are ready.")).toBeTruthy();
    await waitFor(() => expect(control("Prepare my coaching").disabled).toBe(false));
    expect(st.reviewPosts).toBe(1);
  });
});

// Review round 49: each stopped hold is kept in this tab per call, so a reload inside its window keeps the button off and
// says when it comes back, instead of offering a press the server would refuse while it still holds the claim.
describe("MacroCallView: a stopped run is still held after a reload (review round 49)", () => {
  const cases: Array<{ name: string; button: string; line: string; tab?: string; posts: () => number }> = [
    { name: "Prepare it now", button: "Prepare it now", line: PREP_LOST_STOPPED, posts: () => st.briefPosts },
    { name: "Rewrite it shorter", button: "Rewrite it shorter", line: BRIEF_LOST_STOPPED, posts: () => st.rewritePosts },
    { name: "Draft an email", button: "Draft an email", line: followupLostStopped("email"), posts: () => st.followupPosts },
    { name: "Prepare my coaching (the 300 s route)", button: "Prepare my coaching", line: COACHING_LOST_STOPPED, tab: "Coaching", posts: () => st.reviewPosts },
  ];
  it.each(cases)("$name", async ({ button, line, tab, posts }) => {
    const open = async () => {
      render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
      if (tab) fireEvent.click(await findControl(tab, undefined, '[role="tab"]'));
    };
    await open();
    await press(button);
    expect(await statusOf(line)).toBeTruthy();
    cleanup();
    await open();
    const again = await statusOf(line);
    expect(again.textContent).toContain("It comes back");
    await waitFor(() => expect(control(button).disabled).toBe(true));
    expect(posts()).toBe(1);
  });

  it("a stopped hold on one call does not hold the same button on another call", async () => {
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    await press("Draft an email");
    expect(await statusOf(followupLostStopped("email"))).toBeTruthy();
    cleanup();
    render(<MacroCallView sessionId="s2" onFullView={() => {}} />);
    await waitFor(() => expect(control("Draft an email").disabled).toBe(false));
    expect(screen.queryByText(followupLostStopped("email"), { exact: false })).toBeNull();
  });
});
