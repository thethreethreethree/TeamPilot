// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
import { CallLiveTips, LIVE_TIP_SENT, type LiveTip } from "../CallLiveTips";

/**
 * Tips on the call's page (C-CI-34, 2027-01-02): listed for whoever may read them; the rep on a live call also sees the
 * newest tip in a card until "Got it", remembered for the tab; a failed read says so with a Try again that only reads.
 */
beforeEach(() => sessionStorage.clear());
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const tip = (id: number, o: Partial<LiveTip> = {}): LiveTip => ({ id, at: "2027-01-02T10:00:00Z", text: `Tip ${id}`, key: null, you: false, name: "Mara Manager", ...o });
function stub(lists: Array<LiveTip[] | "fail">) {
  let i = 0;
  const f = vi.fn(async () => {
    const l = lists[Math.min(i, lists.length - 1)]!;
    i += 1;
    return l === "fail" ? new Response("{}", { status: 503 }) : new Response(JSON.stringify({ tips: l }));
  });
  vi.stubGlobal("fetch", f);
  return f;
}

describe("tips on the call's page", () => {
  it("shows nothing when no tip was sent", async () => {
    const f = stub([[]]);
    const { container } = render(<CallLiveTips sessionId="s1" live={false} isRep />);
    await waitFor(() => expect(f).toHaveBeenCalled());
    expect(container.textContent).toBe("");
  });
  it("lists each tip with its sender for a manager, with no card", async () => {
    stub([[tip(1), tip(2, { you: true })]]);
    render(<CallLiveTips sessionId="s1" live isRep={false} />);
    await waitFor(() => expect(screen.getByText("Tip 2")).toBeTruthy());
    expect(screen.getByText("Tips during the call")).toBeTruthy();
    expect(screen.getByText("You")).toBeTruthy();
    expect(screen.queryByRole("status", { name: "New tip" })).toBeNull();
  });
  it("the rep on a live call sees the newest tip in a card until Got it, and a newer tip shows again", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    stub([[tip(1)], [tip(1)], [tip(1), tip(2)]]);
    render(<CallLiveTips sessionId="s1" live isRep />);
    await waitFor(() => expect(screen.getByRole("status", { name: "New tip" }).textContent).toMatch(/Tip 1/));
    fireEvent.click(screen.getByRole("button", { name: "Got it" }));
    expect(screen.queryByRole("status", { name: "New tip" })).toBeNull();
    expect(sessionStorage.getItem("elostate:live-tip-dismissed:s1")).toBe("[1]");
    await act(async () => { await vi.advanceTimersByTimeAsync(11_000); });
    await waitFor(() => expect(screen.getByRole("status", { name: "New tip" }).textContent).toMatch(/Tip 2/));
  });
  it("a tip dismissed before a reload doesn't come back as new", async () => {
    sessionStorage.setItem("elostate:live-tip-dismissed:s1", "[1]");
    stub([[tip(1)]]);
    render(<CallLiveTips sessionId="s1" live isRep />);
    await waitFor(() => expect(screen.getByText("Tip 1")).toBeTruthy());
    expect(screen.queryByRole("status", { name: "New tip" })).toBeNull();
  });
  it("no card after the call has ended", async () => {
    stub([[tip(1)]]);
    render(<CallLiveTips sessionId="s1" live={false} isRep />);
    await waitFor(() => expect(screen.getByText("Tip 1")).toBeTruthy());
    expect(screen.queryByRole("status", { name: "New tip" })).toBeNull();
  });
  it("a failed read says so, and Try again only reads", async () => {
    const f = stub(["fail", [tip(1)]]);
    render(<CallLiveTips sessionId="s1" live={false} isRep={false} />);
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/Couldn't check the tips/));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByText("Tip 1")).toBeTruthy());
    const calls = f.mock.calls as unknown as Array<[string, RequestInit | undefined]>;
    expect(calls.every(([, init]) => !init?.method || init.method === "GET")).toBe(true);
  });
  it("a tip just sent from this page shows straight away", async () => {
    const f = stub([[], [tip(3, { you: true })]]);
    render(<CallLiveTips sessionId="s1" live={false} isRep={false} />);
    await waitFor(() => expect(f).toHaveBeenCalledTimes(1));
    act(() => { window.dispatchEvent(new Event(LIVE_TIP_SENT)); });
    await waitFor(() => expect(screen.getByText("Tip 3")).toBeTruthy());
  });
});

describe("supervisor round 70: two tips inside one check", () => {
  it("the card shows each unseen tip in turn, saying how many come after it", async () => {
    stub([[tip(1), tip(2)]]);
    render(<CallLiveTips sessionId="s1" live isRep />);
    await waitFor(() => expect(screen.getByRole("status", { name: "New tip" }).textContent).toMatch(/Tip 1/));
    expect(screen.getByRole("status", { name: "New tip" }).textContent).toMatch(/1 more after this/);
    fireEvent.click(screen.getByRole("button", { name: "Got it" }));
    await waitFor(() => expect(screen.getByRole("status", { name: "New tip" }).textContent).toMatch(/Tip 2/));
    expect(screen.getByRole("status", { name: "New tip" }).textContent).not.toMatch(/more after this/);
    fireEvent.click(screen.getByRole("button", { name: "Got it" }));
    expect(screen.queryByRole("status", { name: "New tip" })).toBeNull();
    expect(sessionStorage.getItem("elostate:live-tip-dismissed:s1")).toBe("[1,2]");
  });
});
