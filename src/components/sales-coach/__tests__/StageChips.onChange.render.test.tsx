// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup, act } from "@testing-library/react";
import { StageChips } from "../StageChips";

/**
 * Pre-Zoom review 2026-12-01: a manager who opened a call during it (or while it processed) saw a page that never
 * moved on. With a listener the chips keep checking through "live" and report each change of stage — never the first.
 */
const wire = (state: string) => ({ remote: true, state, failure: null, chips: [] });

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe("StageChips onChange", () => {
  it("live → processing → scored: reported twice, the first read never", async () => {
    vi.useFakeTimers();
    const states = ["live", "processing", "scored"];
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => wire(states.shift() ?? "scored") })));
    const onChange = vi.fn();
    render(<StageChips sessionId="s1" onChange={onChange} />);
    await flush();
    expect(onChange).not.toHaveBeenCalled(); // the first read is the page's own load
    await act(async () => { vi.advanceTimersByTime(15_000); });
    await flush();
    expect(onChange).toHaveBeenLastCalledWith("processing");
    await act(async () => { vi.advanceTimersByTime(10_000); });
    await flush();
    expect(onChange).toHaveBeenLastCalledWith("scored");
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it("without a listener a live call isn't polled (the rep's own page)", async () => {
    vi.useFakeTimers();
    const f = vi.fn(async () => ({ ok: true, json: async () => wire("live") }));
    vi.stubGlobal("fetch", f);
    render(<StageChips sessionId="s1" />);
    await flush();
    await act(async () => { vi.advanceTimersByTime(60_000); });
    await flush();
    expect(f).toHaveBeenCalledTimes(1);
  });
});
