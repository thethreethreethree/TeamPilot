import { describe, it, expect } from "vitest";
import {
  shouldForceReload,
  hasTriedCommit,
  markTriedCommit,
  shouldRunCheck,
  HEALTH_CHECK_THROTTLE_MS,
  IDLE_AUTO_UPDATE_MS,
  FOREGROUND_POLL_MS,
} from "../VersionWatcher";

/**
 * shouldForceReload is the safety-critical core of the forced auto-update (founder 2026-08-13). The component
 * itself can't be unit-tested (node env), so the DECISION is extracted here. Each `false` case is a real safety
 * property; the one `true` case is the actual force. A regression that flips any of these could silently ship a
 * reload loop (guard 2) or interrupt a live call (guard 1), so they are locked.
 */
describe("shouldForceReload — the forced-update decision", () => {
  const base = { baked: "aaa", live: "bbb", alreadyTriedThisCommit: false, recordingActive: false, unsentTyping: false };

  it("reloads when stale, not recording, and not already tried (the force)", () => {
    expect(shouldForceReload(base)).toBe(true);
  });

  it("does NOT reload when the commits match (already current)", () => {
    expect(shouldForceReload({ ...base, live: "aaa" })).toBe(false);
  });

  it("does NOT reload when the baked commit is empty (local / off-Vercel build)", () => {
    expect(shouldForceReload({ ...base, baked: "" })).toBe(false);
  });

  it("does NOT reload when the live commit is empty (health didn't report one)", () => {
    expect(shouldForceReload({ ...base, live: "" })).toBe(false);
  });

  it("GUARD 1 — does NOT reload while a call is recording (never interrupt a live recording)", () => {
    expect(shouldForceReload({ ...base, recordingActive: true })).toBe(false);
  });

  it("GUARD 2 — does NOT reload if we already reloaded for THIS commit and are still stale (no loop)", () => {
    expect(shouldForceReload({ ...base, alreadyTriedThisCommit: true })).toBe(false);
  });

  it("does NOT reload while something typed and not sent is on the page (founder 2026-12-24)", () => {
    expect(shouldForceReload({ ...base, unsentTyping: true })).toBe(false);
  });

  it("a NEW deploy after a failed reload IS eligible again (alreadyTried was keyed to the old commit)", () => {
    // The component keys alreadyTried on the live commit; a different live commit → not-yet-tried → force again.
    expect(shouldForceReload({ ...base, live: "ccc", alreadyTriedThisCommit: false })).toBe(true);
  });
});

/**
 * hasTriedCommit / markTriedCommit are the EXECUTION that feeds shouldForceReload's `alreadyTriedThisCommit`
 * (the decision above is tested with that flag as an input; these test how it's actually computed from storage).
 * The load-bearing property is loop-prevention: a reload writes the live commit, so a return trip STILL stale for
 * the same commit reads back true and stops. A regression here (wrong compare, or a throw that reads as
 * not-tried) would let a persistently-drifted client reload forever, so the fail-safe (throw → tried) is locked.
 */
describe("recording/reload loop-guard execution (hasTriedCommit / markTriedCommit)", () => {
  const makeStorage = (initial: Record<string, string> = {}) => {
    const map = new Map(Object.entries(initial));
    return {
      getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
      setItem: (k: string, v: string) => void map.set(k, v),
      _map: map,
    };
  };

  it("first time for a commit → not tried (nothing stored yet)", () => {
    expect(hasTriedCommit(makeStorage(), "k", "commitA")).toBe(false);
  });

  it("after markTriedCommit, the SAME commit reads back as tried (the loop is broken on a return trip)", () => {
    const s = makeStorage();
    markTriedCommit(s, "k", "commitA");
    expect(hasTriedCommit(s, "k", "commitA")).toBe(true);
  });

  it("a DIFFERENT commit is not tried even after a prior commit was recorded (a new deploy is eligible)", () => {
    const s = makeStorage({ k: "commitA" });
    expect(hasTriedCommit(s, "k", "commitB")).toBe(false);
  });

  it("no storage → treated as tried (fail-safe: do NOT auto-reload; manual banner remains)", () => {
    expect(hasTriedCommit(undefined, "k", "commitA")).toBe(true);
    expect(hasTriedCommit(null, "k", "commitA")).toBe(true);
  });

  it("storage that THROWS on read → treated as tried (fail-safe, never a loop)", () => {
    const throwing = {
      getItem: () => {
        throw new Error("SecurityError: sessionStorage blocked");
      },
    };
    expect(hasTriedCommit(throwing, "k", "commitA")).toBe(true);
  });

  it("markTriedCommit never throws when storage is absent or write-blocked (best-effort)", () => {
    expect(() => markTriedCommit(undefined, "k", "commitA")).not.toThrow();
    const throwing = {
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    };
    expect(() => markTriedCommit(throwing, "k", "commitA")).not.toThrow();
  });
});

/**
 * shouldRunCheck gates the health poll. The load-bearing property is the BYPASS: a genuine reopen/revisit must
 * check NOW even if the last check was seconds ago, so the secondary auto-update fires on the reopen itself
 * (the founder's goal) — not deferred to a later visibility change. A regression dropping the bypass would
 * silently make "update on reopen" unreliable.
 */
describe("shouldRunCheck — throttle with revisit bypass", () => {
  const T = HEALTH_CHECK_THROTTLE_MS;

  it("throttles a background/focus check that arrives within the window (bypass off)", () => {
    expect(shouldRunCheck(1000 + T - 1, 1000, false)).toBe(false);
  });

  it("allows a check once the throttle window has elapsed (bypass off)", () => {
    expect(shouldRunCheck(1000 + T, 1000, false)).toBe(true);
    expect(shouldRunCheck(1000 + T + 5000, 1000, false)).toBe(true);
  });

  it("BYPASS — a genuine revisit checks NOW even inside the throttle window (the founder's reopen goal)", () => {
    expect(shouldRunCheck(1000 + 50, 1000, true)).toBe(true);
    expect(shouldRunCheck(1000, 1000, true)).toBe(true); // zero elapsed, still runs on revisit
  });
});

/**
 * IDLE_AUTO_UPDATE_MS gates the idle auto-update (founder 2026-08-13: "auto update is a must"). The idle EFFECT
 * itself is a React timer (not node-testable), but the threshold is a footgun if mis-set: a tiny value would
 * reload-storm an idle-but-being-read screen; a huge value defeats the "catch the parked stale tab" purpose.
 * The actual reload still funnels through the already-tested shouldForceReload (recording + loop guards). Lock
 * the threshold to a sane band so a future edit can't turn it into a reload loop.
 */
describe("IDLE_AUTO_UPDATE_MS — idle auto-update threshold sanity", () => {
  it("waits >= 1 min of NO interaction (never storms an active/reading user)", () => {
    expect(IDLE_AUTO_UPDATE_MS).toBeGreaterThanOrEqual(60_000);
  });
  it("fires within <= 5 min (still catches a parked stale tab)", () => {
    expect(IDLE_AUTO_UPDATE_MS).toBeLessThanOrEqual(300_000);
  });
});

/**
 * FOREGROUND_POLL_MS (audit 2026-08-13) is the detect-only poll that lets a NEVER-BACKGROUNDED client discover a
 * new deploy — without it, `stale` only flips on mount/revisit, so a foregrounded agent never triggers the banner
 * OR the idle-update (the exact gap the audit caught). It must be comfortably above the 30s health-check throttle
 * (so the poll actually runs, not swallowed) and not so frequent it hammers /api/health.
 */
describe("FOREGROUND_POLL_MS — foreground detection poll sanity", () => {
  it("is above the health-check throttle so the poll actually fires", () => {
    expect(FOREGROUND_POLL_MS).toBeGreaterThan(HEALTH_CHECK_THROTTLE_MS);
  });
  it("polls at least every few minutes (a foregrounded agent detects a deploy promptly) but not sub-minute (load)", () => {
    expect(FOREGROUND_POLL_MS).toBeGreaterThanOrEqual(60_000);
    expect(FOREGROUND_POLL_MS).toBeLessThanOrEqual(300_000);
  });
});
