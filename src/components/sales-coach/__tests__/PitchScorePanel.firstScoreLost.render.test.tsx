// @vitest-environment jsdom
/**
 * Review round 43 (fixer 11 leftover). "Score this pitch" is a paid grading run. With no answer, or a gateway page with no
 * sentence, it said "could not be scored" and Try again scored again, paying twice when the first score had been stored
 * or was still running. The score is now read first: a stored score is shown; a read too soon to tell holds the button
 * behind Check again; a read that fails holds it behind Try again; only a read after the route's time showing no score
 * offers scoring again.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import { PitchScorePanel, SCORE_LOST_STOPPED, SCORE_HOLD_SCOPE } from "../PitchScorePanel";
import { keepRun } from "@/lib/http/heldRunStore";
import { BUSY_RUN_LINE, claimStaleMs, LOST_MARGIN_MS, markLost, startLostRun } from "@/lib/http/lostAnswer";
import { PITCH_SCORE_HOLDER_MAX_S } from "@/lib/coach/v5/sessionRunWindow";

const SCORED = {
  id: "p1", repId: "rep1", sessionId: "s1", recordedAt: "2026-09-18T16:12:00.000Z", durationS: 660, audioUrl: null,
  outcome: "sold", base: 62.4, bonus: 20, violations: 2, total: 80.4, band: "Strong", qualifying: true,
  notQualifyingReason: null, deliveryScaled: false, rubricVersion: "attfiber-v1",
  sectionPoints: [{ id: "introduction", label: "Introduction", points: 9.5, maxPoints: 12 }], elements: [], events: [], disputes: [],
  scoredAt: "2026-09-18T16:20:00.000Z",
};
const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));
afterEach(() => { window.sessionStorage.clear(); cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

function serve(post: () => Promise<Response>) {
  const st = { posts: 0, pitch: null as typeof SCORED | null, readOk: true, gets: 0 };
  vi.stubGlobal("fetch", vi.fn((u: string, init?: { method?: string }) => {
    if (u.includes("/pitch-recordings")) return json({ moments: [] });
    if (u.includes("/score-visibility")) return json({ settings: { door: "rep_and_managers", remote: "rep_and_managers" } });
    if (u.includes("/element-resources")) return json({ available: true, resources: [] });
    if (init?.method === "POST") { st.posts += 1; return post(); }
    st.gets += 1;
    return st.readOk || st.gets === 1 ? json({ pitch: st.pitch }) : json({ error: "x" }, 500);
  }));
  return st;
}
const press = async () => {
  render(<PitchScorePanel sessionId="s1" />);
  fireEvent.click(await screen.findByRole("button", { name: /Score this pitch/ }));
};
const dropped = () => Promise.reject(new TypeError("Failed to fetch"));

describe("Score this pitch: an answer that was lost", () => {
  it("no answer, and the score was stored: it is shown, with one run", async () => {
    const st = serve(() => { st.pitch = SCORED; return dropped(); });
    await press();
    expect((await screen.findAllByText(/80\.4|62/)).length).toBeGreaterThan(0);
    expect(screen.queryByText(/could not be scored/)).toBeNull();
    expect(st.posts).toBe(1);
  });

  it("no answer and no score yet, too soon: held behind Check again, which reads and then shows the score", async () => {
    const st = serve(dropped);
    await press();
    const line = (await screen.findByText(/this pitch may still be being scored/)).closest('[role="status"]') as HTMLElement;
    expect(screen.queryByRole("button", { name: /Score this pitch/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    st.pitch = SCORED;
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    expect((await screen.findAllByText(/80\.4|62/)).length).toBeGreaterThan(0);
    expect(st.posts).toBe(1);
  });

  it("a gateway page and a read that fails: held behind a Try again that only reads", async () => {
    const st = serve(() => Promise.resolve(new Response("<html>502</html>", { status: 502 })));
    st.readOk = false;
    await press();
    const line = (await screen.findByText(/this pitch may have been scored, and the score could not be read/)).closest('[role="alert"]') as HTMLElement;
    st.readOk = true;
    st.pitch = SCORED;
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect((await screen.findAllByText(/80\.4|62/)).length).toBeGreaterThan(0);
    expect(st.posts).toBe(1);
  });

  // The pitch-score route takes a run claim (review round 49), so a 504 holds the button until the claim goes stale.
  it("a gateway timeout and no score: held until the run claim goes stale, then says it was not scored, and Try again scores", async () => {
    let now = 1_000_000_000;
    const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
    try {
      const st = serve(() => Promise.resolve(new Response("<html>504</html>", { status: 504 })));
      await press();
      // The platform stopped it (a 504 on a claimed route): the stopped line says when Score this pitch comes back (review round 50).
      const line = (await screen.findByText(/^Scoring this pitch stopped before it finished, so Score this pitch stays off until the server has let go of that run.* It comes back /)).closest('[role="status"]') as HTMLElement;
      expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
      // Past the route's own time and margin, but not the claim's: still held.
      now += 60_000 + LOST_MARGIN_MS + 1_000;
      fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
      await new Promise((r) => setTimeout(r, 30));
      expect(screen.queryByText("The server did not answer, and the pitch was not scored. You can score it now.")).toBeNull();
      expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
      // Past this route's claim window too, but not the server grading's (review round 50): the route clears the claim by
      // the longest holder's window, so it is still held.
      now += claimStaleMs(60) - 60_000;
      fireEvent.click(within(screen.getByText(/^Scoring this pitch stopped before it finished/).closest('[role="status"]') as HTMLElement).getByRole("button", { name: "Check again" }));
      await new Promise((r) => setTimeout(r, 30));
      expect(screen.queryByText("The server did not answer, and the pitch was not scored. You can score it now.")).toBeNull();
      now += claimStaleMs(PITCH_SCORE_HOLDER_MAX_S) - claimStaleMs(60);
      fireEvent.click(within(screen.getByText(/^Scoring this pitch stopped before it finished/).closest('[role="status"]') as HTMLElement).getByRole("button", { name: "Check again" }));
      expect((await screen.findByText("The server did not answer, and the pitch was not scored. You can score it now.")).closest('[role="alert"]')).toBeTruthy();
      expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
      expect(st.posts).toBe(1);
    } finally {
      clock.mockRestore();
    }
  });
});

/**
 * Review round 45. A 2xx whose body was cut off means the score finished: it is read back, never called a failure. A
 * score stored but hidden from this person settles the lost run too (no second score is offered). And a read refused
 * because the sign-in ended says so, with Sign in, where Try again alone could not work.
 */
describe("Score this pitch answered 409 building (review round 50)", () => {
  it("held with the route's sentence; that run's score shows on Check again, with one run", async () => {
    const st = serve(() => json({ error: "This is still being worked on. Check again in a minute.", building: true }, 409));
    await press();
    const line = (await screen.findByText("This is still being worked on. Check again in a minute.")).closest('[role="status"]') as HTMLElement;
    expect(screen.queryByRole("button", { name: /Score this pitch/ })).toBeNull();
    st.pitch = SCORED;
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    expect((await screen.findAllByText(/80\.4|62/)).length).toBeGreaterThan(0);
    expect(st.posts).toBe(1);
  });
  it("after the time with no score: freed with the busy line, not \"the server did not answer\"", async () => {
    let now = 1_000_000_000;
    const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
    try {
      serve(() => json({ error: "This is still being worked on. Check again in a minute.", building: true }, 409));
      await press();
      const line = (await screen.findByText("This is still being worked on. Check again in a minute.")).closest('[role="status"]') as HTMLElement;
      // Past the press route's own time: the run holding the claim may be the server's grading (review round 50), held.
      now += 60_000 + LOST_MARGIN_MS + 1_000;
      fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
      await new Promise((r) => setTimeout(r, 30));
      expect(line.textContent).toMatch(/^This is still being worked on\. Check again in a minute\./);
      expect(screen.queryByText(/Nothing new has been saved yet/)).toBeNull();
      now += (PITCH_SCORE_HOLDER_MAX_S - 60) * 1000;
      fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
      expect((await screen.findByText("Nothing new has been saved yet. You can run it again; if the earlier run is still going, you will be told, and nothing is run twice.")).closest('[role="alert"]')).toBeTruthy();
      expect(screen.queryByText(/The server did not answer/)).toBeNull();
    } finally {
      clock.mockRestore();
    }
  });
  it("a read that fails: held behind Try again with the busy sentence", async () => {
    const st = serve(() => json({ error: "This is still being worked on. Check again in a minute.", building: true }, 409));
    st.readOk = false;
    await press();
    expect(await screen.findByText(/Couldn't check whether the run already going has saved anything/)).toBeTruthy();
  });
});

describe("Score this pitch: review round 45", () => {
  it("a 2xx cut off on the way back: the stored score is read and shown, with one run", async () => {
    const st = serve(() => { st.pitch = SCORED; return Promise.resolve(new Response('{"ok":tr', { status: 200 })); });
    await press();
    expect((await screen.findAllByText(/80\.4|62/)).length).toBeGreaterThan(0);
    expect(screen.queryByText(/could not be scored/)).toBeNull();
    expect(st.posts).toBe(1);
  });

  it("a gateway timeout and a score stored but hidden from this person: says it is scored, and offers no second score", async () => {
    const st = { posts: 0, gets: 0 };
    vi.stubGlobal("fetch", vi.fn((u: string, init?: { method?: string }) => {
      if (u.includes("/score-visibility")) return json({ settings: { door: "rep_and_managers", remote: "rep_and_managers" } });
      if (init?.method === "POST") { st.posts += 1; return Promise.resolve(new Response("<html>504</html>", { status: 504 })); }
      st.gets += 1;
      return st.gets === 1 ? json({ pitch: null }) : json({ pitch: null, hidden: { visibility: "managers_only" } });
    }));
    await press();
    expect(await screen.findByText(/This call is scored\. Its results are shown to:/)).toBeTruthy();
    expect(screen.queryByText(/the pitch was not scored/)).toBeNull();
    expect(screen.queryByRole("button", { name: /Score this pitch|Try again/ })).toBeNull();
    expect(st.posts).toBe(1);
  });

  it("the read after a lost score refused for a sign-in that ended: says so and offers Sign in beside Try again", async () => {
    const st = { posts: 0, gets: 0 };
    vi.stubGlobal("fetch", vi.fn((u: string, init?: { method?: string }) => {
      if (u.includes("/score-visibility")) return json({ settings: { door: "rep_and_managers", remote: "rep_and_managers" } });
      if (init?.method === "POST") { st.posts += 1; return Promise.resolve(new Response("<html>502</html>", { status: 502 })); }
      st.gets += 1;
      return st.gets === 1 ? json({ pitch: null }) : json({ error: "Not authenticated." }, 401);
    }));
    await press();
    const said = await screen.findByText(/^Your sign-in has ended\. Sign in again\. This pitch may have been scored/);
    const line = said.closest('[role="alert"]') as HTMLElement;
    expect(within(line).getByRole("link", { name: "Sign in" })).toBeTruthy();
    expect(within(line).getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Score this pitch/ })).toBeNull();
    expect(st.posts).toBe(1);
  });
});

// Review round 49: a held first score is kept in this tab per call, so a reload inside the hold keeps Score this pitch off.
describe("Score this pitch: a held score after a reload (review round 49)", () => {
  it("a score whose answer was lost is still held after a reload, and pays for nothing more", async () => {
    const st = serve(dropped);
    await press();
    await screen.findByText(/this pitch may still be being scored/);
    cleanup();
    render(<PitchScorePanel sessionId="s1" />);
    expect(await screen.findByText(/this pitch may still be being scored/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Score this pitch/ })).toBeNull();
    expect(st.posts).toBe(1);
  });

  it("a kept stopped run says when the button comes back; another call is not held", async () => {
    serve(dropped);
    keepRun(SCORE_HOLD_SCOPE, "s1", markLost(startLostRun(60), 504));
    render(<PitchScorePanel sessionId="s1" />);
    const line = (await screen.findByText(SCORE_LOST_STOPPED, { exact: false })).closest('[role="status"]') as HTMLElement;
    expect(line.textContent).toContain("It comes back");
    cleanup();
    render(<PitchScorePanel sessionId="s2" />);
    expect(await screen.findByRole("button", { name: /Score this pitch/ })).toBeTruthy();
  });
});

describe("Score this pitch: review round 50", () => {
  it("H8: a reload after the held score landed shows the score, not the hold", async () => {
    const st = serve(dropped);
    await press();
    await screen.findByText(/this pitch may still be being scored/);
    cleanup();
    st.pitch = SCORED;
    render(<PitchScorePanel sessionId="s1" />);
    expect((await screen.findAllByText(/80\.4|62/)).length).toBeGreaterThan(0);
    expect(screen.queryByText(/this pitch may still be being scored/)).toBeNull();
  });
  it("B1: a busy press, then (after the window) a press with no answer, says the lost line, not the busy sentence", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let n = 0;
    serve(() => (++n === 1 ? json({ error: "BUSY-SENTENCE", building: true }, 409) : dropped()));
    await press();
    await screen.findByText("BUSY-SENTENCE");
    vi.advanceTimersByTime(PITCH_SCORE_HOLDER_MAX_S * 1000 + LOST_MARGIN_MS + 5_000);
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    fireEvent.click(await screen.findByRole("button", { name: /Try again|Score this pitch/ }));
    expect(await screen.findByText(/this pitch may still be being scored/)).toBeTruthy();
    expect(screen.queryByText("BUSY-SENTENCE")).toBeNull();
  });
  it("a reload inside a busy hold keeps the route's busy line, not \"the server has not answered yet\"", async () => {
    const st = serve(() => json({ error: BUSY_RUN_LINE, building: true }, 409));
    await press();
    await screen.findByText(BUSY_RUN_LINE);
    cleanup();
    render(<PitchScorePanel sessionId="s1" />);
    expect(await screen.findByText(BUSY_RUN_LINE)).toBeTruthy();
    expect(screen.queryByText(/The server has not answered yet/)).toBeNull();
    expect(screen.queryByRole("button", { name: /Score this pitch/ })).toBeNull();
    expect(st.posts).toBe(1);
  });
});
