// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, cleanup, act } from "@testing-library/react";

/**
 * cx57 proof: the idle auto-update (founder 2026-08-13) is for a stale tab left in the foreground with nobody touching it.
 * Round 56 refuses the reload while health answers 503. The idle timer then fires once during the outage, is refused,
 * and is never armed again: it re-arms only on a tap/scroll/key or when `stale` changes, and `stale` is already true.
 * When health answers 200 again, the foreground poll sees it but only detects (autoReload=false). So a parked tab that
 * went stale during an outage stays on the old build after the database is back, until someone touches it or it is
 * hidden and shown again. Before round 56 the same tab updated after 90 s idle. FAILS today.
 */
const reload = vi.fn();
let VersionWatcher: typeof import("../VersionWatcher").VersionWatcher;
let IDLE: number;
let POLL: number;
let health: { status: number; body: unknown };

beforeEach(async () => {
  vi.useFakeTimers({ shouldAdvanceTime: false });
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_BUILD_COMMIT", "old");
  const m = await import("../VersionWatcher");
  ({ VersionWatcher } = m);
  IDLE = m.IDLE_AUTO_UPDATE_MS;
  POLL = m.FOREGROUND_POLL_MS;
  health = { status: 503, body: { status: "down", build: { commit: "new" } } };
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(health.body), { status: health.status })));
  Object.defineProperty(window, "location", { value: { ...window.location, reload }, configurable: true });
  window.sessionStorage.clear();
  reload.mockClear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

describe("VersionWatcher: a parked tab that went stale during an outage", () => {
  it("updates by itself once the database is back and the tab stays idle", async () => {
    render(<VersionWatcher />);
    await advance(10); // mount check: 503 with a new build -> banner, no reload
    await advance(IDLE + 10); // idle fires during the outage -> refused (correct)
    expect(reload).not.toHaveBeenCalled();
    health = { status: 200, body: { status: "ok", build: { commit: "new" } } };
    await advance(POLL); // the foreground poll sees the database back
    await advance(IDLE + 2_000); // nobody touches the tab for another idle span (+ the 1.5 s beat)
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("cause check: one tap after the database is back re-arms the idle timer, and then it updates", async () => {
    render(<VersionWatcher />);
    await advance(10);
    await advance(IDLE + 10);
    health = { status: 200, body: { status: "ok", build: { commit: "new" } } };
    await advance(POLL);
    act(() => { window.dispatchEvent(new Event("pointerdown")); });
    await advance(IDLE + 2_000);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("control: the same parked tab with no outage updates after one idle span", async () => {
    health = { status: 200, body: { status: "ok", build: { commit: "new" } } };
    render(<VersionWatcher />);
    await advance(10);
    await advance(IDLE + 2_000);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
