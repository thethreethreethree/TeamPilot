// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, act, cleanup } from "@testing-library/react";
import { usePaidRunHold, heldRunLine, freedRunLine, backAtWords } from "../usePaidRunHold";
import { LOST_MARGIN_MS } from "../lostAnswer";

/**
 * usePaidRunHold (sweep 2026-12-25): one press pays for one run of a paid AI route whose answer is never saved. A second
 * send while the first is waiting, or while its key is held, sends nothing; a lost answer that says the run ended (a 2xx
 * cut off, a 504) is freed and said at once; a held key is freed at the route's maxDuration plus the margin; other keys
 * are never held.
 */
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });

describe("usePaidRunHold", () => {
  it("a double press while the first is waiting sends one run", async () => {
    const { result } = renderHook(() => usePaidRunHold(60));
    let resolve: (r: Response) => void = () => {};
    const post = vi.fn(() => new Promise<Response>((r) => { resolve = r; }));
    let first: Promise<unknown> = Promise.resolve();
    let second: unknown;
    await act(async () => {
      first = result.current.send("k", post);
      second = await result.current.send("k", post);
    });
    expect(second).toEqual({ kind: "skipped" });
    await act(async () => { resolve(json({ answer: "x" })); await first; });
    expect(await first).toEqual({ kind: "answer", body: { answer: "x" } });
    expect(post).toHaveBeenCalledTimes(1);
  });
  it("a cut-off 2xx or a 504 says the run ended: freed and said at once, never held", async () => {
    const { result } = renderHook(() => usePaidRunHold(60));
    await act(async () => { await result.current.send("k", async () => new Response("{\"dra", { status: 200 })); });
    expect(result.current.held("k")).toBe(false);
    expect(result.current.freed).toBe("k");
    await act(async () => { await result.current.send("j", async () => json({}, 504)); });
    expect(result.current.held("j")).toBe(false);
    expect(result.current.freed).toBe("j");
  });
  it("a held key sends nothing, other keys are free, and it is freed at the route's time plus the margin", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { result } = renderHook(() => usePaidRunHold(60));
    const post = vi.fn(async () => json({ error: "busy", building: true }, 409));
    const pressed = Date.now();
    await act(async () => { await result.current.send("k", post); });
    // endsAt (review round 46): when the key comes back, the route's time plus the margin from the press.
    expect(result.current.holds.k).toEqual({ busy: true, endsAt: expect.any(Number) });
    expect(Math.abs(result.current.holds.k!.endsAt! - (pressed + 60_000 + LOST_MARGIN_MS + 250))).toBeLessThan(500);
    let again: unknown;
    await act(async () => { again = await result.current.send("k", post); });
    expect(again).toEqual({ kind: "skipped" });
    expect(post).toHaveBeenCalledTimes(1);
    await act(async () => { await result.current.send("other", async () => json({ answer: "y" })); });
    expect(result.current.held("other")).toBe(false);
    await act(async () => { vi.advanceTimersByTime(60_000 + LOST_MARGIN_MS - 1_000); });
    expect(result.current.held("k")).toBe(true);
    await act(async () => { vi.advanceTimersByTime(2_000); });
    expect(result.current.held("k")).toBe(false);
    expect(result.current.freed).toBe("k");
  });
  it("a refusal with a sentence is the screen's: not held", async () => {
    const { result } = renderHook(() => usePaidRunHold(60));
    let out: unknown;
    await act(async () => { out = await result.current.send("k", async () => json({ error: "No call yet." }, 409)); });
    expect(out).toEqual({ kind: "refused", status: 409, body: { error: "No call yet." } });
    expect(result.current.held("k")).toBe(false);
    expect(result.current.freed).toBeNull();
  });
  it("its lines are one plain sentence each", () => {
    expect(heldRunLine({ busy: false }, "The draft")).toBe("The draft did not come back and may still be being written, so the button stays off until that run has had time to finish, and nothing is paid for twice.");
    expect(heldRunLine({ busy: true }, "The draft")).toBe("The draft is already being written, so the button stays off until that run has had time to finish, and nothing is paid for twice.");
    expect(freedRunLine("The draft")).toBe("The draft did not come back here, and that run has had time to finish, and it isn't saved, so you can ask for it again.");
  });
  it("backAtWords says \"in about a minute\" for a minute or less, else the clock time rounded up (review round 46)", () => {
    const now = Date.parse("2026-12-26T15:00:10Z");
    expect(backAtWords(now + 60_000, now)).toBe("in about a minute");
    expect(backAtWords(undefined, now)).toBe("in about a minute");
    const at = new Date(Date.parse("2026-12-26T15:02:00Z")).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
    expect(backAtWords(Date.parse("2026-12-26T15:01:55Z"), now)).toBe(`by ${at}`);
    expect(backAtWords(Date.parse("2026-12-26T15:02:00Z"), now)).toBe(`by ${at}`);
  });
});
