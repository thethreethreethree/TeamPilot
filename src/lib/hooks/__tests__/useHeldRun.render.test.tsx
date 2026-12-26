// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { useHeldRun } from "../useHeldRun";
import { BUSY_RUN_LINE, LOST_MARGIN_MS, claimStaleMs } from "@/lib/http/lostAnswer";

/**
 * Review round 48. useHeldRun holds a lost paid run's button: a run with no answer until the route's time plus the margin
 * has passed, freed then by its own timer; a 504 or 408 (the platform stopped the function before it let go of its
 * claim) until the claim goes stale, marked timedOut so the panel can say it stopped.
 */
const MAX = 60;
const FREED = "Nothing new was saved, so you can run it again.";

afterEach(() => {
  window.sessionStorage.clear();
  cleanup();
  vi.useRealTimers();
});

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

describe("useHeldRun", () => {
  it("a run with no answer is held until the route's time is up, then frees itself with the freed line", async () => {
    vi.useFakeTimers();
    const read = vi.fn(async () => true as const);
    const { result } = renderHook(() => useHeldRun({ maxDurationS: MAX, freedLine: FREED, read }));
    const run = result.current.start();
    await act(async () => {
      await result.current.lose(run, null, null);
    });
    expect(result.current.held?.state).toBe("running");
    expect(result.current.held?.run.timedOut).toBeUndefined();
    expect(result.current.freed).toBeNull();

    await advance(MAX * 1000 + LOST_MARGIN_MS - 1000);
    expect(result.current.held?.state).toBe("running");

    // Nobody presses Check again: the hook's own timer reads at the end of the window and frees the button.
    await advance(2000);
    expect(result.current.held).toBeNull();
    expect(result.current.freed).toBe(FREED);
  });

  it("a 504 is held past the route's time, marked timedOut, and freed only once the claim has gone stale", async () => {
    vi.useFakeTimers();
    const read = vi.fn(async () => true as const);
    const { result } = renderHook(() => useHeldRun({ maxDurationS: MAX, freedLine: FREED, read }));
    const run = result.current.start();
    await act(async () => {
      await result.current.lose(run, 504, null);
    });
    expect(result.current.held?.state).toBe("running");
    expect(result.current.held?.run.timedOut).toBe(true);
    expect(result.current.freed).toBeNull();

    await advance(MAX * 1000 + LOST_MARGIN_MS + 5000);
    expect(result.current.held?.run.timedOut).toBe(true);
    expect(result.current.freed).toBeNull();

    await advance(claimStaleMs(MAX) - MAX * 1000);
    expect(result.current.held).toBeNull();
    expect(result.current.freed).toBe(FREED);
  });

  it("a 2xx cut off (the function answered) frees at once after a read that worked", async () => {
    const read = vi.fn(async () => true as const);
    const { result } = renderHook(() => useHeldRun({ maxDurationS: MAX, freedLine: FREED, read }));
    const run = result.current.start();
    await act(async () => {
      await result.current.lose(run, 200, null);
    });
    expect(result.current.held).toBeNull();
    expect(result.current.freed).toBe(FREED);
  });

  it("a 504 whose read fails stays held behind Try again", async () => {
    const read = vi.fn(async () => false);
    const { result } = renderHook(() => useHeldRun({ maxDurationS: MAX, freedLine: FREED, read }));
    const run = result.current.start();
    await act(async () => {
      await result.current.lose(run, 504, null);
    });
    expect(result.current.held?.state).toBe("failed");
    expect(result.current.freed).toBeNull();
  });

  // Review round 50 (cross-exam H5): a busy hold kept across a reload comes back busy, so the panel says another run is
  // going rather than "did not come back".
  it("a busy hold comes back busy after a reload; a lost one comes back not busy", async () => {
    const store = { scope: "h5-test", key: "k1" };
    const read = vi.fn(async () => true as const);
    const first = renderHook(() => useHeldRun({ maxDurationS: MAX, freedLine: FREED, read, store }));
    const run = first.result.current.start();
    await act(async () => {
      await first.result.current.lose(run, null, "Another run is going.");
    });
    expect(first.result.current.held?.busy).toBe("Another run is going.");
    first.unmount();
    const again = renderHook(() => useHeldRun({ maxDurationS: MAX, freedLine: FREED, read, store }));
    expect(again.result.current.held?.state).toBe("running");
    expect(again.result.current.held?.busy).toBe(BUSY_RUN_LINE);
    again.unmount();

    const lostStore = { scope: "h5-test", key: "k2" };
    const lost = renderHook(() => useHeldRun({ maxDurationS: MAX, freedLine: FREED, read, store: lostStore }));
    const run2 = lost.result.current.start();
    await act(async () => {
      await lost.result.current.lose(run2, null, null);
    });
    lost.unmount();
    const lostAgain = renderHook(() => useHeldRun({ maxDurationS: MAX, freedLine: FREED, read, store: lostStore }));
    expect(lostAgain.result.current.held?.state).toBe("running");
    expect(lostAgain.result.current.held?.busy).toBeNull();
  });
});
