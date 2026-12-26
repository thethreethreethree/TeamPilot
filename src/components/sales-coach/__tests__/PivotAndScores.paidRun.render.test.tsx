// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
import { PivotAndScores, SCORES_FREED, SCORES_HELD_BUSY, SCORES_HELD_LOST, SCORES_HELD_STOPPED, SCORES_HOLD_SCOPE } from "../PivotAndScores";
import { readHold, saveHold } from "@/lib/http/heldRunStore";
import { claimStaleMs, LOST_MARGIN_MS } from "@/lib/http/lostAnswer";

/**
 * Sweep 2026-12-26: a call's private scores are scored fresh, a paid AI run, and never stored when the call has no After
 * Pitch. The panel asks on mount, and an error was evicted from its cache, so a remount (or the second instance) while
 * the first run was still on its way paid for it again, and the loss said nothing. Now a lost answer, or the route's 409
 * busy answer, shows a role="status" line and no mount asks again until the route's minute plus the margin has passed;
 * then one role="alert" sentence and Score this call. A refusal with a sentence is said with role="alert". This panel
 * has no typed text. Each test uses its own call id, because the cache is the module's.
 */
afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 49): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
function serve(post: () => Promise<Response>) {
  const paid: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    if (init?.method === "POST" && String(u).endsWith("/summary-scores")) {
      paid.push(String(u));
      return post();
    }
    return json({});
  }));
  return paid;
}
const show = (id: string) => render(<PivotAndScores sessionId={id} pivot={null} />);
const SCORES = { scores: [{ key: "open", label: "Opening", display: "4/5", rationale: "Named the street." }], hasSignal: true };

describe("PivotAndScores: scores whose answer was lost", () => {
  it("no answer shows a status line, a remount asks for nothing until the route's minute plus the margin, then one alert and Score this call", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const paid = serve(async () => { throw new TypeError("Failed to fetch"); });
    const first = show("lost-1");
    expect((await screen.findByText(SCORES_HELD_LOST)).getAttribute("role")).toBe("status");
    first.unmount();
    show("lost-1");
    expect(await screen.findByText(SCORES_HELD_LOST)).toBeTruthy();
    await act(async () => { vi.advanceTimersByTime(70_000); });
    expect(screen.queryByText(SCORES_FREED)).toBeNull();
    expect(paid).toHaveLength(1);
    await act(async () => { vi.advanceTimersByTime(6_000); });
    const freed = await screen.findByText(SCORES_FREED);
    expect(freed.getAttribute("role")).toBe("alert");
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(paid).toHaveLength(1);
    vi.stubGlobal("fetch", vi.fn(async () => json(SCORES)));
    fireEvent.click(screen.getByRole("button", { name: "Score this call" }));
    expect(await screen.findByText("4/5")).toBeTruthy();
  });
  it("a remount after the window asks again", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const paid = serve(async () => json({}, 502));
    const first = show("lost-2");
    expect(await screen.findByText(SCORES_HELD_LOST)).toBeTruthy();
    first.unmount();
    await act(async () => { vi.advanceTimersByTime(76_000); });
    show("lost-2");
    await waitFor(() => expect(paid).toHaveLength(2));
  });
  it("the route's busy answer shows the busy line, and a remount pays for nothing more", async () => {
    const paid = serve(async () => json({ error: "This is still being worked on. Check again in a minute.", building: true }, 409));
    const first = show("busy-1");
    expect((await screen.findByText(SCORES_HELD_BUSY)).getAttribute("role")).toBe("status");
    first.unmount();
    show("busy-1");
    expect(await screen.findByText(SCORES_HELD_BUSY)).toBeTruthy();
    expect(paid).toHaveLength(1);
  });
  // Review round 47: the platform stopped the run before it let go of its claim, so a remount asks for nothing until
  // that claim goes stale (60 s + 60 s from the press, plus the margin), then one alert and Score this call.
  it("a 504 says the run stopped: held, a remount pays for nothing, then the alert and Score this call", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const paid = serve(async () => json({}, 504));
    const first = show("stopped-1");
    expect((await screen.findByText(SCORES_HELD_STOPPED, { exact: false })).getAttribute("role")).toBe("status");
    expect(screen.queryByText(SCORES_FREED)).toBeNull();
    first.unmount();
    await act(async () => { vi.advanceTimersByTime(80_000); });
    show("stopped-1");
    expect(await screen.findByText(SCORES_HELD_STOPPED, { exact: false })).toBeTruthy();
    expect(paid).toHaveLength(1);
    await act(async () => { vi.advanceTimersByTime(claimStaleMs(60) + LOST_MARGIN_MS - 80_000 + 2000); });
    expect((await screen.findByText(SCORES_FREED)).getAttribute("role")).toBe("alert");
    expect(screen.getByRole("button", { name: "Score this call" })).toBeTruthy();
    expect(paid).toHaveLength(1);
  });
  // Review round 49: the hold is kept in this tab's sessionStorage, so a reload (which empties the module's map) inside the
  // hold still pays for nothing, and a stopped run's line says when Score this call comes back.
  it("a hold kept from before a reload is shown and pays for nothing; a stopped one says when it comes back", async () => {
    const paid = serve(async () => json({}, 504));
    show("stopped-2");
    await screen.findByText(SCORES_HELD_STOPPED, { exact: false });
    expect(readHold(SCORES_HOLD_SCOPE, "stopped-2")?.stopped).toBe(true);
    cleanup();
    saveHold(SCORES_HOLD_SCOPE, "kept-1", { endsAt: Date.now() + 90_000, stopped: true });
    show("kept-1");
    const line = await screen.findByText(SCORES_HELD_STOPPED, { exact: false });
    expect(line.textContent).toContain("It comes back");
    expect(paid).toHaveLength(1);
  });
  it("a refusal with a sentence is said as an alert with Try again; a manager's 403 and a meeting show nothing", async () => {
    serve(async () => json({ error: "Couldn't load the scores. Try again." }, 500));
    show("refused-1");
    expect((await screen.findByText("Couldn't load the scores. Try again.")).getAttribute("role")).toBe("alert");
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    cleanup();
    serve(async () => json({ error: "Scores are private to the rep who ran this call." }, 403));
    const { container } = show("manager-1");
    await waitFor(() => expect(container.textContent).not.toMatch(/Loading/));
    expect(screen.queryByRole("alert")).toBeNull();
    cleanup();
    serve(async () => json({ status: "not-a-sales-call", error: "This is a sales-call feature. Meetings and huddles have their own review." }, 409));
    const meeting = show("meeting-1");
    await waitFor(() => expect(meeting.container.textContent).not.toMatch(/Loading/));
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
