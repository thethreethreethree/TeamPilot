// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
import { freedRunLine, heldRunLine } from "@/lib/http/usePaidRunHold";

/**
 * Sweep 2026-12-26: a skill's coaching guide (Learn) is a paid AI run that is never saved. A lost answer said "Couldn't
 * load a guide right now." with a Try again that asked, and paid, again while the first was still being written. Now a
 * lost answer, or the route's 409 busy answer, holds Learn and Try again with a role="status" line until the route's
 * minute plus the margin has passed, then one role="alert" sentence with Try again. A refusal with a sentence is said
 * with role="alert". A guide that came back malformed (a 200 with no guide) is a finished run: Try again pays again,
 * honestly. The Training page has no typed text.
 */
vi.mock("@/components/sales-coach/TeamTrainingBriefPanel", () => ({ TeamTrainingBriefPanel: () => null }));
afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 49): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const FOCUS = "Ask for the decision on the first visit";
const WHAT = "The guide";
const OFF = "asking for it again stays off";
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
const GUIDE = { overview: "Name the decision early.", keyMoves: ["Ask who else decides."], watchOuts: [], exampleLines: [] };
function serve(post: () => Promise<Response>) {
  const paid: unknown[] = [];
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    const url = String(u);
    if (url === "/api/coach/sales-session/coaching-material" && init?.method === "POST") {
      paid.push(JSON.parse(String(init.body)));
      return post();
    }
    if (url === "/api/coach/sales-session/coach-assessment") return json({ error: "Managers only." }, 403);
    if (url === "/api/coach/sales-session/my-training") return json({ dissectCount: 2, growthAreas: [FOCUS], strategies: [], strengths: [] });
    return json({});
  }));
  return paid;
}
async function show() {
  const { default: TrainingPage } = await import("../page");
  render(<TrainingPage />);
  return screen.findByRole("button", { name: /Learn/ }) as Promise<HTMLButtonElement>;
}
const learn = () => screen.getByRole("button", { name: /Learn/ });

describe("Training: a guide whose answer was lost", () => {
  it("no answer holds it with a status line until the route's minute plus the margin; reopening pays for nothing; then one alert with Try again", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const paid = serve(async () => { throw new TypeError("Failed to fetch"); });
    fireEvent.click(await show());
    const line = await screen.findByText(heldRunLine({ busy: false }, WHAT, OFF));
    expect(line.getAttribute("role")).toBe("status");
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    fireEvent.click(learn());
    fireEvent.click(learn());
    await act(async () => { vi.advanceTimersByTime(70_000); });
    expect(screen.queryByText(freedRunLine(WHAT))).toBeNull();
    expect(paid).toHaveLength(1);
    await act(async () => { vi.advanceTimersByTime(6_000); });
    const freed = await screen.findByText(freedRunLine(WHAT));
    expect(freed.closest('[role="alert"]')).toBeTruthy();
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(screen.queryByText(/Couldn't load a guide right now/)).toBeNull();
    vi.stubGlobal("fetch", vi.fn(async () => json({ material: GUIDE })));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Name the decision early.")).toBeTruthy();
  });
  it("a gateway's error with no sentence holds it the same way", async () => {
    serve(async () => json({}, 502));
    fireEvent.click(await show());
    expect(await screen.findByText(heldRunLine({ busy: false }, WHAT, OFF))).toBeTruthy();
  });
  it("the route's busy answer holds it with the busy line, and reopening pays for nothing more", async () => {
    const paid = serve(async () => json({ error: "This is still being worked on. Check again in a minute.", building: true }, 409));
    fireEvent.click(await show());
    expect((await screen.findByText(heldRunLine({ busy: true }, WHAT, OFF))).getAttribute("role")).toBe("status");
    fireEvent.click(learn());
    fireEvent.click(learn());
    await screen.findByText(heldRunLine({ busy: true }, WHAT, OFF));
    expect(paid).toHaveLength(1);
  });
  it("a refusal with a sentence is said as an alert with Try again", async () => {
    serve(async () => json({ error: "No company context." }, 403));
    fireEvent.click(await show());
    const said = await screen.findByText("No company context.");
    expect(said.closest('[role="alert"]')).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });
  it("a malformed guide (a 200 with none) is a finished run: Try again asks again", async () => {
    const paid = serve(async () => json({ material: null }));
    fireEvent.click(await show());
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await waitFor(() => expect(paid).toHaveLength(2));
  });
});
