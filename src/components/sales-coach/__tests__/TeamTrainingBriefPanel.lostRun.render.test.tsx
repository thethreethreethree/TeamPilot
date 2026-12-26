// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { TEAM_BRIEF_FREED, TEAM_BRIEF_RUNNING, TEAM_BRIEF_STOPPED, TEAM_BRIEF_UNREAD, TeamTrainingBriefPanel } from "../TeamTrainingBriefPanel";

/**
 * (sweep 2026-12-26) a lost answer to Build was shown as "Couldn't build a brief from the current signal — try again…",
 * which was untrue and invited a second paid build while the first was still going. Now a company-wide brief is read
 * back, and Build is held until it shows or the route's time is up.
 */
const PRESS = Date.parse("2026-12-26T12:00:00Z");
const UNTRUE = /Couldn.t build a brief from the current signal/;
const BRIEF = { ok: true, brief: { themes: [{ title: "Ask for the close", why: "Three reps stopped at price." }], drill: { title: "", steps: [] }, repFocus: [] }, dissectCount: 6, repCount: 3, periodLabel: "the last 7 days" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 49): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
type Answer = () => Response | Promise<Response>;
const dropped: Answer = async () => {
  throw new TypeError("Failed to fetch");
};
function serve(opts: { posts: Answer[]; reads: Answer[] }) {
  const state = { posts: 0, reads: 0 };
  let loaded = false;
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
    if (init?.method === "POST") return opts.posts[Math.min(state.posts++, opts.posts.length - 1)]!();
    if (!loaded) {
      loaded = true;
      return json({ cached: null });
    }
    return opts.reads[Math.min(state.reads++, opts.reads.length - 1)]!();
  }));
  return state;
}
// "Rebuild" once a saved brief is shown, as it is after a reload (review round 49).
const buildButton = () => screen.getByRole("button", { name: /^(Build|Rebuild)/ }) as HTMLButtonElement;

describe("a team brief build whose answer was lost", () => {
  it("is held behind a read-only Check again, and never says the signal was not enough", async () => {
    vi.spyOn(Date, "now").mockImplementation(() => PRESS);
    const st = serve({ posts: [dropped], reads: [() => json({ cached: null })] });
    render(<TeamTrainingBriefPanel />);
    fireEvent.click(await screen.findByRole("button", { name: "Build" }));
    expect((await screen.findByText(TEAM_BRIEF_RUNNING)).closest("[role=status]")).toBeTruthy();
    expect(buildButton().disabled).toBe(true);
    expect(screen.queryByText(UNTRUE)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText(/Nothing new yet\./)).toBeTruthy();
    expect(st.posts).toBe(1);
    expect(screen.queryByText(UNTRUE)).toBeNull();
  });

  it("a brief saved since the press is shown", async () => {
    vi.spyOn(Date, "now").mockImplementation(() => PRESS);
    serve({ posts: [() => new Response("<html>gateway</html>", { status: 502 })], reads: [() => json({ cached: { result: BRIEF, periodDays: 7, generatedAt: "2026-12-26T12:02:00Z" } })] });
    render(<TeamTrainingBriefPanel />);
    fireEvent.click(await screen.findByRole("button", { name: "Build" }));
    expect(await screen.findByText("Ask for the close.")).toBeTruthy();
    expect(screen.queryByText(TEAM_BRIEF_RUNNING)).toBeNull();
    expect(screen.queryByText(UNTRUE)).toBeNull();
  });

  it("past the route's time with a clean read and none saved, Build again anyway sends once more", async () => {
    let now = PRESS;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const st = serve({ posts: [dropped, () => json(BRIEF)], reads: [() => json({ cached: { result: BRIEF, periodDays: 7, generatedAt: "2026-12-20T03:00:00Z" } })] });
    render(<TeamTrainingBriefPanel />);
    fireEvent.click(await screen.findByRole("button", { name: "Build" }));
    expect(await screen.findByText(TEAM_BRIEF_RUNNING)).toBeTruthy();
    now += 315_001;
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect((await screen.findByText(TEAM_BRIEF_FREED)).closest("[role=status]")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Build again anyway" }));
    expect(await screen.findByText("Ask for the close.")).toBeTruthy();
    expect(st.posts).toBe(2);
  });

  it("a read that fails holds Build behind Try again, which only reads; a second failure says it still did not load", async () => {
    vi.spyOn(Date, "now").mockImplementation(() => PRESS + 400_000);
    const st = serve({ posts: [dropped], reads: [() => json({}, 500)] });
    render(<TeamTrainingBriefPanel />);
    fireEvent.click(await screen.findByRole("button", { name: "Build" }));
    const line = (await screen.findByText(TEAM_BRIEF_UNREAD)).closest("[role=alert]") as HTMLElement;
    expect(buildButton().disabled).toBe(true);
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/It still did not load\./)).toBeTruthy();
    await waitFor(() => expect(st.reads).toBe(2));
    expect(st.posts).toBe(1);
    expect(screen.queryByText(UNTRUE)).toBeNull();
  });

  it("a refusal the route explains says its own sentence, as an alert", async () => {
    vi.spyOn(Date, "now").mockImplementation(() => PRESS);
    serve({ posts: [() => json({ error: "Couldn't build the team training brief right now — please try again in a moment." }, 500)], reads: [() => json({ cached: null })] });
    render(<TeamTrainingBriefPanel />);
    fireEvent.click(await screen.findByRole("button", { name: "Build" }));
    const line = await screen.findByText("Couldn't build the team training brief right now — please try again in a moment.");
    expect(line.getAttribute("role")).toBe("alert");
    expect(screen.queryByText(UNTRUE)).toBeNull();
  });
});

// Review round 48: a 504 says the platform stopped the run before it let go of its claim, so the button stays held,
// saying it stopped, until the claim has gone stale (maxDuration + 60 s + 15 s from the press), not just the route's time.
describe("a team training brief that the platform stopped (504)", () => {
  it("says it stopped and stays held past the route's time, until the server has let go of the run", async () => {
    let now = PRESS;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const st = serve({ posts: [() => new Response("", { status: 504 }), () => json(BRIEF)], reads: [() => json({ cached: { result: BRIEF, periodDays: 7, generatedAt: "2026-12-20T03:00:00Z" } })] });
    render(<TeamTrainingBriefPanel />);
    fireEvent.click(await screen.findByRole("button", { name: "Build" }));
    expect((await screen.findByText(TEAM_BRIEF_STOPPED, { exact: false })).closest("[role=status]")).toBeTruthy();
    expect(buildButton().disabled).toBe(true);
    // A reload inside the hold (review round 49): still held, saying when it comes back, and judged from the real press.
    expect(document.body.textContent).toContain(`${TEAM_BRIEF_STOPPED} It comes back`);
    cleanup();
    render(<TeamTrainingBriefPanel />);
    expect((await screen.findByText(TEAM_BRIEF_STOPPED, { exact: false })).closest("[role=status]")).toBeTruthy();
    expect(buildButton().disabled).toBe(true);
    now = PRESS + (300 + 15 + 5) * 1000;
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText(/Nothing new yet\./)).toBeTruthy();
    expect(document.body.textContent).toContain(TEAM_BRIEF_STOPPED);
    expect(screen.queryByText(TEAM_BRIEF_FREED)).toBeNull();
    expect(buildButton().disabled).toBe(true);
    now = PRESS + (300 + 60 + 15) * 1000 + 1;
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect((await screen.findByText(TEAM_BRIEF_FREED)).closest("[role=status]")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Build again anyway" }));
    expect(await screen.findByText("Ask for the close.")).toBeTruthy();
    expect(st.posts).toBe(2);
  });
});
