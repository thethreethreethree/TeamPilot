// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { TopNotices, TOP_NOTICES_VAR } from "../TopNotices";
import { OutageNotice, OUTAGE_RECHECK_MS } from "../OutageNotice";

/**
 * cx57: tests that kill mutants which survived the round-56 tests (these PASS on the code as written).
 *   T01 the bar's height variable is removed when the bar unmounts (else a page without the bar keeps the offset);
 *   T03/T04 the variable is the bar's measured height and follows it when a line appears later (an outage read lands after
 *     mount, so the first measure is 0);
 *   O01 a failed read keeps a Hide (only a read that saw everything working ends the hidden outage).
 */
const dbDown = { backend: { supabase: { reachable: false } }, capabilities: { llmReady: true, email: true, webhooks: true } };
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.documentElement.style.removeProperty(TOP_NOTICES_VAR);
});

describe("cx57: TopNotices height variable", () => {
  it("T01: is removed when the bar unmounts", () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    const r = render(<TopNotices sandbox />);
    expect(document.documentElement.style.getPropertyValue(TOP_NOTICES_VAR)).not.toBe("");
    r.unmount();
    expect(document.documentElement.style.getPropertyValue(TOP_NOTICES_VAR)).toBe("");
  });

  it("T03/T04: is the measured height, and follows a resize", () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    let height = 0;
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(() => height);
    const observers: Array<() => void> = [];
    // Only an element actually observed reports a resize.
    vi.stubGlobal("ResizeObserver", class { cb: () => void; constructor(cb: () => void) { this.cb = cb; } observe() { observers.push(this.cb); } disconnect() {} });
    height = 28;
    render(<TopNotices sandbox />);
    expect(document.documentElement.style.getPropertyValue(TOP_NOTICES_VAR)).toBe("28px");
    height = 56; // the outage line appears under the sample-data line
    act(() => observers.forEach((cb) => cb()));
    expect(document.documentElement.style.getPropertyValue(TOP_NOTICES_VAR)).toBe("56px");
  });
});

describe("cx57: outage Hide across a failed read", () => {
  it("O01: a hidden outage stays hidden when a read fails and the next read sees the same outage", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
    const answers: Array<unknown> = [dbDown, "fail", dbDown];
    vi.stubGlobal("fetch", vi.fn(async () => {
      const body = answers.length > 1 ? answers.shift() : answers[0];
      if (body === "fail") throw new Error("offline");
      return { ok: false, status: 503, json: async () => body } as unknown as Response;
    }));
    const settle = async () => { for (let i = 0; i < 5; i++) await act(async () => {}); };
    const tick = async () => { await act(async () => { await vi.advanceTimersByTimeAsync(OUTAGE_RECHECK_MS); }); await settle(); };
    render(<OutageNotice />);
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    await tick(); // the read fails: says nothing either way
    await tick(); // the same outage, still going
    expect(screen.queryByRole("status")).toBeNull();
  });
});
