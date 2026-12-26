// @vitest-environment jsdom
/**
 * Cross-exam round 51 proof (B9); setup copied from PitchScorePanel.firstScoreLost.render.test.tsx. Review round 43 (fixer 11 leftover). "Score this pitch" is a paid grading run. With no answer, or a gateway page with no
 * sentence, it said "could not be scored" and Try again scored again, paying twice when the first score had been stored
 * or was still running. The score is now read first: a stored score is shown; a read too soon to tell holds the button
 * behind Check again; a read that fails holds it behind Try again; only a read after the route's time showing no score
 * offers scoring again.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import { PitchScorePanel, SCORE_HOLD_SCOPE } from "../PitchScorePanel";
import { BUSY_RUN_LINE } from "@/lib/http/lostAnswer";

const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));
afterEach(() => { window.sessionStorage.clear(); cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

function serve(post: () => Promise<Response>) {
  const st = { posts: 0, pitch: null as unknown, readOk: true, gets: 0 };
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


describe("cx51: a busy hold kept across a reload", () => {
  it("B9: Check again inside the window keeps the route's busy line and its kept busy flag", async () => {
    const st = serve(() => json({ error: BUSY_RUN_LINE, building: true }, 409));
    await press();
    await screen.findByText(BUSY_RUN_LINE);
    cleanup();
    render(<PitchScorePanel sessionId="s1" />);
    const line = (await screen.findByText(BUSY_RUN_LINE)).closest('[role="status"]') as HTMLElement;
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    await new Promise((r) => setTimeout(r, 30));
    expect(line.textContent).toContain(BUSY_RUN_LINE);
    expect(screen.queryByText(/this pitch may still be being scored/)).toBeNull();
    const kept = JSON.parse(window.sessionStorage.getItem(`elostate-held-run:${SCORE_HOLD_SCOPE}`)!) as Record<string, { busy?: boolean }>;
    expect(kept.s1?.busy).toBe(true);
    expect(st.posts).toBe(1);
  });
});
