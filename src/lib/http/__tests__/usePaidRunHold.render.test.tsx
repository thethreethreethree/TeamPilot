// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, act, cleanup } from "@testing-library/react";
import { usePaidRunHold, heldRunLine, freedRunLine, backAtWords } from "../usePaidRunHold";
import { claimStaleMs, LOST_MARGIN_MS } from "../lostAnswer";
import { sseRunAnswer } from "../sseRun";
import { sseResponse } from "@/test/sse";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * usePaidRunHold (sweep 2026-12-25): one press pays for one run of a paid AI route whose answer is never saved. A second
 * send while the first is waiting, or while its key is held, sends nothing; a lost answer that says the run ended (a 2xx
 * cut off) is freed and said at once; a 504 or 408 is held until the server claim goes stale (review round 47); a held
 * key is freed at the route's maxDuration plus the margin; other keys
 * are never held.
 */
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.sessionStorage.clear();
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
  it("a cut-off 2xx says the run ended and let go of its claim: freed and said at once, never held", async () => {
    const { result } = renderHook(() => usePaidRunHold(60));
    await act(async () => { await result.current.send("k", async () => new Response("{\"dra", { status: 200 })); });
    expect(result.current.held("k")).toBe(false);
    expect(result.current.freed).toBe("k");
  });
  // review round 47: a 504/408 is the platform stopping the function, which never reaches the claim's release, so the
  // claim stays until its stale window ((maxDuration + 60) s from the press). Freed at once, the next press got a false 409.
  it.each([504, 408])("a %i holds the key until the server claim's stale window has passed since the press, and says it stopped", async (status) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { result } = renderHook(() => usePaidRunHold(60));
    const pressed = Date.now();
    const post = vi.fn(async () => json({}, status));
    await act(async () => { await result.current.send("j", post); });
    expect(result.current.holds.j).toEqual({ busy: false, stopped: true, endsAt: expect.any(Number) });
    expect(Math.abs(result.current.holds.j!.endsAt! - (pressed + claimStaleMs(60) + LOST_MARGIN_MS + 250))).toBeLessThan(500);
    expect(result.current.holds.j!.endsAt! - pressed).toBeGreaterThanOrEqual((60 + 60) * 1000);
    expect(result.current.freed).toBeNull();
    let again: unknown;
    await act(async () => { again = await result.current.send("j", post); });
    expect(again).toEqual({ kind: "skipped" });
    expect(post).toHaveBeenCalledTimes(1);
    // With when it comes back (review round 49).
    expect(heldRunLine(result.current.holds.j!, "The draft")).toBe(`The draft stopped before it finished, so the button stays off until the server has let go of that run, and nothing is paid for twice. It comes back ${backAtWords(result.current.holds.j!.endsAt)}.`);
    // Past the route's own window (when a plain lost answer is freed) it is still held.
    await act(async () => { vi.advanceTimersByTime(60_000 + LOST_MARGIN_MS + 1_000); });
    expect(result.current.held("j")).toBe(true);
    await act(async () => { vi.advanceTimersByTime(60_000); });
    expect(result.current.held("j")).toBe(false);
    expect(result.current.freed).toBe("j");
  });
  // review round 48: a stream the platform cuts off at maxDuration never reaches the finally that gives its claim back, so
  // a cut-off stream (a failed read, or an end with no done or error) is held like a 504, until the claim goes stale.
  it.each([
    ["a read that fails", { cut: true }],
    ["an end with no done or error", {}],
  ])("a stream cut off by %s holds the key until the server claim's stale window has passed, and says it stopped", async (_n, opts) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { result } = renderHook(() => usePaidRunHold(60));
    const pressed = Date.now();
    const post = vi.fn(async () => sseRunAnswer(sseResponse([["delta", { text: "part" }]], opts)));
    let out: unknown;
    await act(async () => { out = await result.current.send("s", post); });
    expect(out).toEqual({ kind: "held" });
    expect(result.current.holds.s).toEqual({ busy: false, stopped: true, endsAt: expect.any(Number) });
    expect(Math.abs(result.current.holds.s!.endsAt! - (pressed + claimStaleMs(60) + LOST_MARGIN_MS + 250))).toBeLessThan(500);
    // With when it comes back (review round 49).
    expect(heldRunLine(result.current.holds.s!, "The briefing")).toBe(`The briefing stopped before it finished, so the button stays off until the server has let go of that run, and nothing is paid for twice. It comes back ${backAtWords(result.current.holds.s!.endsAt)}.`);
    await act(async () => { vi.advanceTimersByTime(60_000 + LOST_MARGIN_MS + 1_000); });
    expect(result.current.held("s")).toBe(true);
    await act(async () => { vi.advanceTimersByTime(60_000); });
    expect(result.current.held("s")).toBe(false);
    expect(result.current.freed).toBe("s");
    expect(post).toHaveBeenCalledTimes(1);
  });
  it("no answer at all (the request itself failed) keeps the route's own window", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { result } = renderHook(() => usePaidRunHold(60));
    const pressed = Date.now();
    await act(async () => { await result.current.send("n", async () => { throw new TypeError("Failed to fetch"); }); });
    expect(result.current.holds.n).toEqual({ busy: false, endsAt: expect.any(Number) });
    expect(Math.abs(result.current.holds.n!.endsAt! - (pressed + 60_000 + LOST_MARGIN_MS + 250))).toBeLessThan(500);
  });
  it("the screens' stale window is the server's: aiRunStaleMs is claimStaleMs (review round 47)", () => {
    expect(claimStaleMs(60)).toBe((60 + 60) * 1000);
    expect(claimStaleMs(90)).toBe((90 + 60) * 1000);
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

// Review round 49: with a scope, a hold is kept in this tab, so a reload inside it holds the key again with its time.
describe("usePaidRunHold with a scope", () => {
  it("a stopped run's hold comes back on the next mount of the same scope, sends nothing, and is freed at its own time", async () => {
    vi.useFakeTimers();
    const post = vi.fn(async () => new Response("", { status: 504 }));
    const first = renderHook(() => usePaidRunHold(60, "screen-a"));
    await act(async () => { await first.result.current.send("k", post); });
    const endsAt = first.result.current.holds.k!.endsAt!;
    first.unmount();
    const again = renderHook(() => usePaidRunHold(60, "screen-a"));
    expect(again.result.current.holds.k).toEqual({ busy: false, stopped: true, endsAt });
    let out: unknown;
    await act(async () => { out = await again.result.current.send("k", post); });
    expect(out).toEqual({ kind: "skipped" });
    expect(post).toHaveBeenCalledTimes(1);
    expect(heldRunLine(again.result.current.holds.k!, "The draft")).toMatch(/^The draft stopped before it finished.* It comes back by .+\.$/);
    // Another screen's scope holds nothing.
    const other = renderHook(() => usePaidRunHold(60, "screen-b"));
    expect(other.result.current.held("k")).toBe(false);
    await act(async () => { vi.advanceTimersByTime(endsAt - Date.now() + 1); });
    expect(again.result.current.held("k")).toBe(false);
    expect(again.result.current.freed).toBe("k");
    expect(window.sessionStorage.getItem("elostate-held-run:screen-a")).toBeNull();
  });

  it("every screen that holds a paid run names its scope, so its holds outlive a reload", () => {
    const walk = (dir: string): string[] =>
      readdirSync(dir).flatMap((n) => {
        const p = join(dir, n);
        return statSync(p).isDirectory() ? (n === "__tests__" ? [] : walk(p)) : /\.tsx?$/.test(n) ? [p] : [];
      });
    const calls = walk(join(process.cwd(), "src"))
      .filter((f) => !f.endsWith("usePaidRunHold.ts"))
      .flatMap((f) => [...readFileSync(f, "utf8").matchAll(/usePaidRunHold\(([^)]*)\)/g)].map((m) => ({ f, args: m[1]! })));
    expect(calls.length).toBeGreaterThan(25);
    expect(calls.filter((c) => !c.args.includes(",")).map((c) => c.f)).toEqual([]);
  });
});
