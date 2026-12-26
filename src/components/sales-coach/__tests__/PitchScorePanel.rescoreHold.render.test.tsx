// @vitest-environment jsdom
/**
 * Re-score (sweep 2026-12-25, review round 41). A re-score is a paid grading run. With no answer it may have run, or may
 * still be running, so the score is read first: its stored time (scoredAt) changes when a re-score lands. A read that
 * fails holds Re-score behind Try again; a read too soon to tell holds it behind Check again; only a read that works and
 * shows it did not land, after the route's time is up (or after a 504), offers "Re-score again anyway". The hold stays
 * when a read fails. The reason box takes no typing while it is sent.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, act, within, waitFor } from "@testing-library/react";

vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => true }));
import { PitchScorePanel, RESCORE_LOST_STOPPED, RESCORE_HOLD_SCOPE } from "../PitchScorePanel";
import { keepRun } from "@/lib/http/heldRunStore";
import { BUSY_RUN_LINE, claimStaleMs, LOST_MARGIN_MS, markLost, startLostRun } from "@/lib/http/lostAnswer";
import { PITCH_SCORE_HOLDER_MAX_S } from "@/lib/coach/v5/sessionRunWindow";

const SCORED = {
  id: "p1", repId: "rep1", sessionId: "sess1", recordedAt: "2026-09-18T16:12:00.000Z", durationS: 660, audioUrl: null,
  outcome: "sold", base: 62.4, bonus: 20, violations: 2, total: 80.4, band: "Strong", qualifying: true,
  notQualifyingReason: null, deliveryScaled: false, rubricVersion: "attfiber-v1",
  sectionPoints: [{ id: "introduction", label: "Introduction", points: 9.5, maxPoints: 12 }], elements: [], events: [], disputes: [],
  scoredAt: "2026-09-18T16:20:00.000Z",
};
const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));

afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 49): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function serve(post: () => Promise<Response>) {
  const st = { posts: 0, gets: 0, readOk: true, pitch: { ...SCORED } as typeof SCORED, release: () => {} };
  vi.stubGlobal("fetch", vi.fn((u: string, init?: { method?: string }) => {
    if (u.includes("/pitch-recordings")) return json({ moments: [] });
    if (u.includes("/score-visibility")) return json({ settings: { door: "rep_and_managers", remote: "rep_and_managers" } });
    if (u.includes("/element-resources")) return json({ available: true, resources: [] });
    if (init?.method === "POST") {
      st.posts += 1;
      return new Promise<Response>((resolve, reject) => {
        st.release = () => post().then(resolve, reject);
      });
    }
    st.gets += 1;
    return st.readOk ? json({ pitch: st.pitch }) : json({ error: "Couldn't read this pitch's score right now." }, 500);
  }));
  return st;
}

const box = () => screen.getByLabelText(/Why does it need re-scoring/) as HTMLTextAreaElement;
const go = () => screen.getByRole("button", { name: /^Re-score( again anyway)?$/ }) as HTMLButtonElement;
const dropped = () => Promise.reject(new TypeError("Failed to fetch"));
const later = (ms: number) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.now() + ms);
};

async function open() {
  render(<PitchScorePanel sessionId="s1" />);
  fireEvent.click(await screen.findByRole("button", { name: /Re-score this pitch/ }));
  fireEvent.change(box(), { target: { value: "Wrong call graded" } });
}

describe("Re-score whose answer was lost", () => {
  it("too soon to tell: held behind Check again, whatever the reason; once the time is up it offers again anyway, once", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const st = serve(dropped);
    await open();
    fireEvent.click(go());
    await act(async () => { st.release(); });
    const line = (await screen.findByText(/the re-score may still be running\. Use Check again/)).closest('[role="status"]') as HTMLElement;
    expect(line).toBeTruthy();
    expect(go().disabled).toBe(true);
    expect(go().textContent).toBe("Re-score");
    fireEvent.change(box(), { target: { value: "Wrong call graded, again" } });
    expect(go().disabled).toBe(true);
    expect(box().value).toBe("Wrong call graded, again");
    fireEvent.change(box(), { target: { value: "Wrong call graded" } });
    // Still inside the route's time: a check that shows nothing new keeps the hold and says so.
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    await within(line).findByText(/Nothing new yet\./);
    expect(go().disabled).toBe(true);
    // The route's time is up and the score is unchanged: it did not land.
    later(5 * 60_000);
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    expect(await screen.findByText(/it was not re-scored\. Re-score again anyway/)).toBeTruthy();
    const again = screen.getByRole("button", { name: "Re-score again anyway" }) as HTMLButtonElement;
    expect(again.disabled).toBe(false);
    fireEvent.click(again);
    fireEvent.click(again);
    expect(st.posts).toBe(2);
    const posts = vi.mocked(fetch).mock.calls.filter(([, i]) => (i as RequestInit | undefined)?.method === "POST");
    expect(posts[1]![1]?.body).toBe(posts[0]![1]?.body);
  });

  it("a read showing a new stored time settles it as re-scored, with no second run", async () => {
    const st = serve(() => {
      st.pitch = { ...SCORED, total: 71.2, scoredAt: "2026-12-25T09:00:00.000Z" };
      return dropped();
    });
    await open();
    fireEvent.click(go());
    await act(async () => { st.release(); });
    expect(await screen.findByText(/Re-scored\. The new score is shown above/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Re-score$/ })).toBeNull();
    expect(st.posts).toBe(1);
  });

  it("a read that fails holds Re-score behind Try again; Try again only reads and shows the re-score", async () => {
    const st = serve(() => {
      st.readOk = false;
      return dropped();
    });
    await open();
    fireEvent.click(go());
    await act(async () => { st.release(); });
    const line = (await screen.findByText(/may have been re-scored, and the score could not be read to check/)).closest('[role="alert"]') as HTMLElement;
    expect(go().disabled).toBe(true);
    // The score on screen stays: a failed read does not replace it with "Could not load".
    expect(screen.queryByText(/Could not load this pitch's score/)).toBeNull();
    st.readOk = true;
    st.pitch = { ...SCORED, scoredAt: "2026-12-25T09:00:00.000Z" };
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/Re-scored\. The new score is shown above/)).toBeTruthy();
    expect(st.posts).toBe(1);
  });

  // The pitch-score route takes a run claim (review round 49), so a 504 holds Re-score until the claim goes stale.
  it("a 504 (the platform stopped it): held until the run claim goes stale, then unchanged means not re-scored", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const t0 = Date.now();
    const st = serve(() => Promise.resolve(new Response("<html>timeout</html>", { status: 504 })));
    await open();
    fireEvent.click(go());
    await act(async () => { st.release(); });
    const line = (await screen.findByText(/^The re-score stopped before it finished, so Re-score this pitch stays off until the server has let go of that run.* It comes back /)).closest('[role="status"]') as HTMLElement;
    expect(go().disabled).toBe(true);
    // Past the route's own time and margin, but not the claim's: still held.
    vi.setSystemTime(t0 + 60_000 + LOST_MARGIN_MS + 1_000);
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    await within(line).findByText(/Nothing new yet\./);
    expect(go().disabled).toBe(true);
    // Past this route's claim window too, but not the server grading's (review round 50): still held.
    vi.setSystemTime(t0 + claimStaleMs(60) + LOST_MARGIN_MS + 1_000);
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    await new Promise((r) => setTimeout(r, 30));
    expect(go().disabled).toBe(true);
    expect(screen.queryByText(/it was not re-scored/)).toBeNull();
    vi.setSystemTime(t0 + claimStaleMs(PITCH_SCORE_HOLDER_MAX_S) + LOST_MARGIN_MS + 1_000);
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    expect(await screen.findByText(/it was not re-scored/)).toBeTruthy();
    expect(go().textContent).toBe("Re-score again anyway");
    expect(st.posts).toBe(1);
  });
});

describe("Re-score answered 409 building (review round 50)", () => {
  it("held with the route's sentence; once the time is up, unchanged frees it with the busy line, nothing run twice", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const st = serve(() => json({ error: "This is still being worked on. Check again in a minute.", building: true }, 409));
    await open();
    fireEvent.click(go());
    await act(async () => { st.release(); });
    const line = (await screen.findByText("This is still being worked on. Check again in a minute.")).closest('[role="status"]') as HTMLElement;
    expect(go().disabled).toBe(true);
    expect(screen.queryByText(/The server did not answer/)).toBeNull();
    // Past the press route's own time: the run holding the claim may be the server's grading (review round 50), held.
    const t0 = Date.now();
    later(60_000 + LOST_MARGIN_MS + 1_000);
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    await within(line).findByText(/Nothing new yet\./);
    expect(go().disabled).toBe(true);
    vi.setSystemTime(t0 + PITCH_SCORE_HOLDER_MAX_S * 1000 + LOST_MARGIN_MS + 1_000);
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    expect(await screen.findByText("Nothing new has been saved yet. You can run it again; if the earlier run is still going, you will be told, and nothing is run twice.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Re-score again anyway" }) as HTMLButtonElement).disabled).toBe(false);
    expect(st.posts).toBe(1);
  });
  it("a read that fails holds Re-score behind Try again with the busy sentence", async () => {
    const st = serve(() => json({ error: "This is still being worked on. Check again in a minute.", building: true }, 409));
    await open();
    fireEvent.click(go());
    st.readOk = false;
    await act(async () => { st.release(); });
    expect(await screen.findByText(/Couldn't check whether the run already going has saved anything/)).toBeTruthy();
    expect(go().disabled).toBe(true);
  });
});

describe("Re-score answered", () => {
  it("the reason box takes no typing while it is sent", async () => {
    const st = serve(() => json({ earlierOverrides: 0 }));
    await open();
    fireEvent.click(go());
    expect(box().readOnly).toBe(true);
    await act(async () => { st.release(); });
    expect(await screen.findByText(/Re-scored\. The previous score is kept/)).toBeTruthy();
  });

  it("a re-score whose reload fails keeps the score on screen and says so, with Try again", async () => {
    const st = serve(() => {
      st.readOk = false;
      return json({ earlierOverrides: 0 });
    });
    await open();
    fireEvent.click(go());
    await act(async () => { st.release(); });
    const line = (await screen.findByText(/The new score could not be loaded/)).closest('[role="alert"]') as HTMLElement;
    expect(screen.queryByText(/Could not load this pitch's score/)).toBeNull();
    st.readOk = true;
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByText(/The new score could not be loaded/)).toBeNull());
    expect(st.posts).toBe(1);
  });
});

describe("A score that could not be read", () => {
  it("Try again reads the score again; it never runs a paid scoring", async () => {
    const st = serve(() => json({}));
    st.readOk = false;
    render(<PitchScorePanel sessionId="s1" />);
    const again = await screen.findByRole("button", { name: "Try again" });
    st.readOk = true;
    fireEvent.click(again);
    expect(await screen.findByRole("button", { name: /Re-score this pitch/ })).toBeTruthy();
    expect(st.posts).toBe(0);
  });
});

// Review round 49: a stopped re-score is kept in this tab per call, so a reload inside its hold keeps Re-score off and says
// when it comes back.
describe("Re-score: a stopped re-score after a reload (review round 49)", () => {
  it("is held with the stopped line, and the score on screen then is the one a new score is told apart from", async () => {
    const st = serve(dropped);
    keepRun(RESCORE_HOLD_SCOPE, "s1", markLost(startLostRun(60), 504));
    render(<PitchScorePanel sessionId="s1" />);
    const line = (await screen.findByText(RESCORE_LOST_STOPPED, { exact: false })).closest('[role="status"]') as HTMLElement;
    expect(line.textContent).toContain("It comes back");
    expect((screen.getByRole("button", { name: /Re-score this pitch/ }) as HTMLButtonElement).disabled).toBe(true);
    st.pitch = { ...SCORED, scoredAt: "2026-09-18T17:00:00.000Z" };
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    expect(await screen.findByText(/Re-scored\. The new score is shown above/)).toBeTruthy();
    expect(st.posts).toBe(0);
  });
});

describe("Re-score: a busy re-score after a reload (review round 50)", () => {
  it("is held with the busy line, not as one that did not answer, and nothing is run", async () => {
    const st = serve(() => json({ error: BUSY_RUN_LINE, building: true }, 409));
    await open();
    fireEvent.click(go());
    await act(async () => { st.release(); });
    await screen.findByText(BUSY_RUN_LINE);
    cleanup();
    render(<PitchScorePanel sessionId="s1" />);
    expect(await screen.findByText(BUSY_RUN_LINE)).toBeTruthy();
    expect(screen.queryByText(/The server has not answered yet/)).toBeNull();
    expect((screen.getByRole("button", { name: /Re-score this pitch/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(st.posts).toBe(1);
  });
  it("is not held when the score on screen after the reload was stored after its press", async () => {
    const st = serve(() => json({ error: BUSY_RUN_LINE, building: true }, 409));
    await open();
    fireEvent.click(go());
    await act(async () => { st.release(); });
    await screen.findByText(BUSY_RUN_LINE);
    cleanup();
    st.pitch = { ...SCORED, scoredAt: new Date(Date.now() + 5_000).toISOString() };
    render(<PitchScorePanel sessionId="s1" />);
    expect((await screen.findByRole("button", { name: /Re-score this pitch/ }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByText(BUSY_RUN_LINE)).toBeNull();
    expect(window.sessionStorage.getItem("elostate-held-run:pitch-rescore")).toBeNull();
  });
});
