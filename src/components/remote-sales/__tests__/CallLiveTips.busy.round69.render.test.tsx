// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, waitFor, act } from "@testing-library/react";
import { CallLiveTips, type LiveTip } from "../CallLiveTips";

/**
 * Supervisor round 69: a busy answer (429) while the call is live is not a failed check; the tips shown stay and the
 * next look reads again. After the call, a busy answer is said like any failed read.
 */
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); sessionStorage.clear(); });
const tip = (id: number): LiveTip => ({ id, at: "2027-01-02T10:00:00Z", text: `Tip ${id}`, key: null, you: false, name: "Mara Manager" });
function stub(answers: Array<LiveTip[] | 429>) {
  let i = 0;
  const f = vi.fn(async () => {
    const a = answers[Math.min(i, answers.length - 1)]!;
    i += 1;
    return a === 429 ? new Response("{}", { status: 429 }) : new Response(JSON.stringify({ tips: a }));
  });
  vi.stubGlobal("fetch", f);
  return f;
}

describe("supervisor round 69: a busy answer during a live call", () => {
  it("keeps the tips shown, says nothing failed, and the next look reads again", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const f = stub([[tip(1)], 429, [tip(1), tip(2)]]);
    render(<CallLiveTips sessionId="s1" live isRep={false} />);
    await waitFor(() => expect(screen.getByText("Tip 1")).toBeTruthy());
    await act(async () => { await vi.advanceTimersByTimeAsync(5_500); });
    expect(f.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("Tip 1")).toBeTruthy();
    expect(screen.queryByText(/Couldn.t check/)).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(5_500); });
    await waitFor(() => expect(screen.getByText("Tip 2")).toBeTruthy());
  });
  it("after the call, a busy answer is said as a failed read", async () => {
    stub([429]);
    render(<CallLiveTips sessionId="s1" live={false} isRep={false} />);
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/Couldn.t check the tips sent on this call/));
  });
});
