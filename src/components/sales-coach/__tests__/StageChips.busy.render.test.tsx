// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup, act, screen } from "@testing-library/react";
import { StageChips } from "../StageChips";

/**
 * Review 2026-12-21: Recordings opens one stage read per row (up to 300) against a per-minute limit, and a refused read
 * left that row with no chip for good. A 429 is asked again after the server's Retry-After; other failures show nothing.
 */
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
const busy = { ok: false, status: 429, headers: new Headers({ "Retry-After": "5" }), json: async () => ({}) };
const ready = { ok: true, status: 200, headers: new Headers(), json: async () => ({ remote: true, state: "failed", failure: { code: "NO_SPEECH", label: "No speech heard" }, chips: [] }) };

describe("StageChips when the server is busy", () => {
  it("a refused read is asked again after the wait, and the chip appears", async () => {
    vi.useFakeTimers();
    const answers = [busy, ready];
    const f = vi.fn(async () => answers.shift() ?? ready);
    vi.stubGlobal("fetch", f);
    render(<StageChips sessionId="s1" />);
    await flush();
    expect(screen.queryByRole("status")).toBeNull();
    await act(async () => { vi.advanceTimersByTime(16_000); });
    await flush();
    expect(f).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("status").textContent).toContain("No speech heard");
  });
  it("a server error is asked again too, and the chip appears (supervisor 2026-12-21)", async () => {
    vi.useFakeTimers();
    const answers = [{ ok: false, status: 500, headers: new Headers(), json: async () => ({}) }, ready];
    const f = vi.fn(async () => answers.shift() ?? ready);
    vi.stubGlobal("fetch", f);
    render(<StageChips sessionId="s1" />);
    await flush();
    await act(async () => { vi.advanceTimersByTime(26_000); });
    await flush();
    expect(f).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("status").textContent).toContain("No speech heard");
  });
  it("a dropped connection is asked again (supervisor 2026-12-21)", async () => {
    vi.useFakeTimers();
    let n = 0;
    const f = vi.fn(async () => {
      if (++n === 1) throw new TypeError("Failed to fetch");
      return ready;
    });
    vi.stubGlobal("fetch", f);
    render(<StageChips sessionId="s1" />);
    await flush();
    await act(async () => { vi.advanceTimersByTime(26_000); });
    await flush();
    expect(f).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("status").textContent).toContain("No speech heard");
  });
  it("a refusal is not asked again", async () => {
    vi.useFakeTimers();
    const f = vi.fn(async () => ({ ok: false, status: 403, headers: new Headers(), json: async () => ({}) }));
    vi.stubGlobal("fetch", f);
    render(<StageChips sessionId="s1" />);
    await flush();
    await act(async () => { vi.advanceTimersByTime(120_000); });
    await flush();
    expect(f).toHaveBeenCalledTimes(1);
  });
  it("a good read starts the count again", async () => {
    vi.useFakeTimers();
    const processing = { ok: true, status: 200, headers: new Headers(), json: async () => ({ remote: true, state: "transcribing", failure: null, chips: [] }) };
    // Five busy answers, a good one, then five more busy answers: the sixth busy answer is still retried.
    const answers = [busy, busy, busy, busy, busy, processing, busy, busy, busy, busy, busy, ready];
    const f = vi.fn(async () => answers.shift() ?? ready);
    vi.stubGlobal("fetch", f);
    render(<StageChips sessionId="s1" />);
    for (let i = 0; i < 14; i++) {
      await flush();
      await act(async () => { vi.advanceTimersByTime(16_000); });
    }
    await flush();
    expect(f).toHaveBeenCalledTimes(12);
    expect(screen.getByRole("status").textContent).toContain("No speech heard");
  });
  it("stops asking after five refusals", async () => {
    vi.useFakeTimers();
    const f = vi.fn(async () => busy);
    vi.stubGlobal("fetch", f);
    render(<StageChips sessionId="s1" />);
    for (let i = 0; i < 8; i++) {
      await flush();
      await act(async () => { vi.advanceTimersByTime(16_000); });
    }
    await flush();
    expect(f).toHaveBeenCalledTimes(6);
  });
});
