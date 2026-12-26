import { describe, it, expect, vi, afterEach } from "vitest";
import { BUSY_RUN_LINE, LOST_MARGIN_MS, busyRunSentence, claimStaleMs, holdForHolder, lossStopped, lostRunEndsAt, lostVerdict, markLost, markStreamCutOff, stableKey, startLostRun, stoppedRunLine } from "../lostAnswer";

/** Review round 41: when a lost paid run's read showing nothing may be trusted, and a key that ignores jsonb key order. */
afterEach(() => {
  vi.useRealTimers();
});

describe("lostVerdict", () => {
  const T0 = 1_000_000;

  it("a read showing nothing before the route's time plus the margin is 'running'; at or after it, 'none'", () => {
    const run = startLostRun(60, T0);
    expect(lostVerdict("none", run, T0)).toBe("running");
    expect(lostVerdict("none", run, T0 + 60_000 + LOST_MARGIN_MS - 1)).toBe("running");
    expect(lostVerdict("none", run, T0 + 60_000 + LOST_MARGIN_MS)).toBe("none");
  });

  it("uses each route's own time (300 s for the long builds)", () => {
    const run = startLostRun(300, T0);
    expect(lostVerdict("none", run, T0 + 200_000)).toBe("running");
    expect(lostVerdict("none", run, T0 + 300_000 + LOST_MARGIN_MS)).toBe("none");
  });

  it("a new copy and a failed read are never turned into 'running'", () => {
    const run = startLostRun(60, T0);
    expect(lostVerdict("new", run, T0)).toBe("new");
    expect(lostVerdict("failed", run, T0)).toBe("failed");
  });

  it("a 2xx cut off (the function answered and let go of its claim) may be read at once", () => {
    for (const status of [200, 201]) {
      expect(lostVerdict("none", markLost(startLostRun(60, T0), status), T0)).toBe("none");
    }
  });

  // Review round 48: a 504 or 408 says the platform stopped the function at maxDuration, before it released its run
  // claim, so the next press would be refused as busy until the claim goes stale. The run is held until then.
  it("a 504 or 408 on a claimed route is held until the claim goes stale, then read as nothing saved", () => {
    for (const status of [504, 408]) {
      const run = markLost(startLostRun(60, T0), status);
      expect(run.timedOut).toBe(true);
      expect(run.stopped).toBe(false);
      expect(lostRunEndsAt(run)).toBe(T0 + claimStaleMs(60) + LOST_MARGIN_MS);
      expect(lostRunEndsAt(run)).toBe(T0 + (60 + 60 + 15) * 1000);
      expect(lostVerdict("none", run, T0 + (60 + 15 + 5) * 1000)).toBe("running");
      expect(lostVerdict("none", run, lostRunEndsAt(run) - 1)).toBe("running");
      expect(lostVerdict("none", run, lostRunEndsAt(run))).toBe("none");
      expect(lostVerdict("new", run, T0)).toBe("new");
      expect(lostVerdict("failed", run, T0)).toBe("failed");
    }
  });

  it("a stream cut off after it began is held like a 504: until the claim goes stale (review round 48)", () => {
    const ends = T0 + claimStaleMs(60) + LOST_MARGIN_MS;
    const run = markStreamCutOff(startLostRun(60, T0));
    expect(run.timedOut).toBe(true);
    expect(lostRunEndsAt(run)).toBe(ends);
    expect(lostVerdict("none", run, ends - 1)).toBe("running");
    expect(lostVerdict("none", run, ends)).toBe("none");
    // Marked twice, the window grows once.
    expect(lostRunEndsAt(markLost(run, 504))).toBe(ends);
  });

  it("a second 504 on the same run does not lengthen it again", () => {
    const once = markLost(startLostRun(60, T0), 504);
    expect(markLost(once, 504)).toEqual(once);
  });

  it("a 504 on a save whose route takes no claim still says the function ended", () => {
    for (const status of [504, 408]) {
      const run = markLost(startLostRun(60, T0), status, false);
      expect(run.timedOut).toBeUndefined();
      expect(run.stopped).toBe(true);
      expect(lostVerdict("none", run, T0)).toBe("none");
    }
  });

  it("the stopped sentence names the run and what stays off", () => {
    expect(stoppedRunLine("The brief", "Write stays off")).toBe(
      "The brief stopped before it finished, so Write stays off until the server has let go of that run, and nothing is paid for twice.",
    );
  });

  it("no answer, a 502, a 503 or a 500 do not say the function stopped", () => {
    for (const status of [0, null, undefined, 500, 502, 503]) {
      expect(lossStopped(status)).toBe(false);
      expect(lostVerdict("none", markLost(startLostRun(60, T0), status), T0)).toBe("running");
    }
  });

  it("with no run recorded, the read stands as it is", () => {
    expect(lostVerdict("none", null, T0)).toBe("none");
  });

  it("defaults to the real clock", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    const run = startLostRun(60);
    expect(run.pressedAt).toBe(T0);
    expect(lostVerdict("none", run)).toBe("running");
    vi.setSystemTime(T0 + 80_000);
    expect(lostVerdict("none", run)).toBe("none");
  });
});

describe("stableKey", () => {
  it("is the same for the same value with its keys in another order, at every depth", () => {
    const a = { strengths: [{ point: "p", why: "w" }], overall: "o", nested: { x: 1, y: { b: 2, a: 1 } } };
    const b = { nested: { y: { a: 1, b: 2 }, x: 1 }, overall: "o", strengths: [{ why: "w", point: "p" }] };
    expect(stableKey(a)).toBe(stableKey(b));
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(b));
  });

  it("tells different values apart, and keeps array order", () => {
    expect(stableKey({ a: 1 })).not.toBe(stableKey({ a: 2 }));
    expect(stableKey([1, 2])).not.toBe(stableKey([2, 1]));
    expect(stableKey({ a: [{ k: "x" }] })).not.toBe(stableKey({ a: [{ k: "y" }] }));
  });

  it("drops undefined members as JSON does", () => {
    expect(stableKey({ a: 1, b: undefined })).toBe(stableKey({ a: 1 }));
    expect(stableKey(undefined)).toBe("null");
    expect(stableKey(null)).toBe("null");
  });
});

// Cross-exam round 45: busyRunSentence had no test. Only a 409 that says another run is going holds the paid button; any
// other refusal (not a sales call, couldn't start) is an ordinary failure and must not be held behind Check again.
describe("busyRunSentence", () => {
  it("a 409 with building: true gives the route's sentence, trimmed", () => {
    expect(busyRunSentence(409, { building: true, error: "  Still going. Check again soon.  " })).toBe("Still going. Check again soon.");
  });
  it("a 409 with building: true and no sentence gives the shared line", () => {
    expect(busyRunSentence(409, { building: true })).toBe(BUSY_RUN_LINE);
    expect(busyRunSentence(409, { building: true, error: "   " })).toBe(BUSY_RUN_LINE);
    expect(busyRunSentence(409, { building: true, error: 5 })).toBe(BUSY_RUN_LINE);
  });
  it("a 409 for any other reason is not busy", () => {
    expect(busyRunSentence(409, { error: "This is not a sales call." })).toBeNull();
    expect(busyRunSentence(409, { building: "true", error: "x" })).toBeNull();
    expect(busyRunSentence(409, null)).toBeNull();
    expect(busyRunSentence(409, "busy")).toBeNull();
  });
  it("another status is not busy, even with building: true", () => {
    for (const st of [200, 202, 400, 500, 503, 504]) expect(busyRunSentence(st, { building: true, error: "x" }), String(st)).toBeNull();
  });
});

describe("holdForHolder (review round 46)", () => {
  it("a busy hold lasts the holder's window from the press, plus the margin, never less than the route's own", () => {
    const run = startLostRun(60, 1_000_000);
    const held = holdForHolder(run, 300);
    expect(held.pressedAt).toBe(1_000_000);
    expect(lostRunEndsAt(held)).toBe(1_000_000 + 300_000 + LOST_MARGIN_MS);
    expect(lostVerdict("none", held, 1_000_000 + 80_000)).toBe("running");
    expect(lostVerdict("none", held, 1_000_000 + 315_000)).toBe("none");
    expect(holdForHolder(startLostRun(400, 0), 300).budgetMs).toBe(400_000);
  });
  it("a timed-out run on a holder's key is held until the holder's claim goes stale (review round 48)", () => {
    const run = holdForHolder(markLost(startLostRun(60, 1_000_000), 504), 300);
    expect(lostRunEndsAt(run)).toBe(1_000_000 + claimStaleMs(300) + LOST_MARGIN_MS);
    expect(holdForHolder(markLost(startLostRun(60, 0), 504), 30).budgetMs).toBe(claimStaleMs(60));
  });
});
