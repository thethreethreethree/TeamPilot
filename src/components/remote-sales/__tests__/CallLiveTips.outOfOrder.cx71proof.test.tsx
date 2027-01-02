// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
import { CallLiveTips, type LiveTip } from "../CallLiveTips";

/**
 * Cross-exam round 71 (commit 769032bd0). "A rep sees every tip sent in one moment": the card's "seen" mark is the
 * highest tip id dismissed, and unseen = id > mark. live_tips.id is a bigserial, taken at insert and visible at commit,
 * so two listeners sending in the same moment can become visible out of id order (tip 11 commits, tip 10 a moment
 * later). A check that lands between them shows tip 11; the rep taps Got it (mark 11); tip 10 then arrives and is never
 * shown in the card, though it was never seen.
 */
beforeEach(() => sessionStorage.clear());
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const tip = (id: number, o: Partial<LiveTip> = {}): LiveTip => ({ id, at: "2027-01-02T10:00:00Z", text: `Tip ${id}`, key: null, you: false, name: "Mara Manager", ...o });
function stub(lists: LiveTip[][]) {
  let i = 0;
  const f = vi.fn(async () => {
    const l = lists[Math.min(i, lists.length - 1)]!;
    i += 1;
    return new Response(JSON.stringify({ tips: l }));
  });
  vi.stubGlobal("fetch", f);
  return f;
}

describe("cross-exam round 71: a tip that became visible after a higher id was dismissed", () => {
  it("is still shown in the card", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    stub([[tip(11, { name: "Sam Second" })], [tip(10), tip(11, { name: "Sam Second" })]]);
    render(<CallLiveTips sessionId="s1" live isRep />);
    await waitFor(() => expect(screen.getByRole("status", { name: "New tip" }).textContent).toMatch(/Tip 11/));
    fireEvent.click(screen.getByRole("button", { name: "Got it" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(6_000); });
    await waitFor(() => expect(screen.getAllByText("Tip 10").length).toBeGreaterThan(0));
    expect(screen.queryByRole("status", { name: "New tip" })?.textContent ?? "").toMatch(/Tip 10/);
  });
});
