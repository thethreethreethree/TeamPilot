import { describe, it, expect, beforeEach, vi } from "vitest";
import { cachedBreakdownLines, clearBreakdownCache, BREAKDOWN_TTL_MS, BREAKDOWN_CACHE_MAX } from "../skillBreakdownCache";

/** An unchanged scorecard reuses its breakdown lines instead of paying for them again (sweep 2026-12-26). */
const lines = (t: string) => new Map([["Tone", t]]);

describe("cachedBreakdownLines", () => {
  beforeEach(() => clearBreakdownCache());

  it("the same company and scores ask once", async () => {
    const ask = vi.fn(async () => lines("Keep it warm."));
    expect((await cachedBreakdownLines("co-1", "- Tone: 7/10", ask))?.get("Tone")).toBe("Keep it warm.");
    expect((await cachedBreakdownLines("co-1", "- Tone: 7/10", ask))?.get("Tone")).toBe("Keep it warm.");
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("a changed score or another company asks again", async () => {
    const ask = vi.fn(async () => lines("x"));
    await cachedBreakdownLines("co-1", "- Tone: 7/10", ask);
    await cachedBreakdownLines("co-1", "- Tone: 8/10", ask);
    await cachedBreakdownLines("co-2", "- Tone: 7/10", ask);
    expect(ask).toHaveBeenCalledTimes(3);
  });

  it("a suppressed, empty or failed run is not kept", async () => {
    const none = vi.fn(async () => null);
    expect(await cachedBreakdownLines("co-1", "s", none)).toBeNull();
    const empty = vi.fn(async () => new Map<string, string>());
    await cachedBreakdownLines("co-1", "s", empty);
    const boom = vi.fn(async () => { throw new Error("down"); });
    await expect(cachedBreakdownLines("co-1", "s", boom)).rejects.toThrow("down");
    const ok = vi.fn(async () => lines("now"));
    expect((await cachedBreakdownLines("co-1", "s", ok))?.get("Tone")).toBe("now");
    expect(ok).toHaveBeenCalledTimes(1);
  });

  it("lines older than a day are asked for again", async () => {
    let t = 1_000;
    const now = () => t;
    const ask = vi.fn(async () => lines(`at ${t}`));
    await cachedBreakdownLines("co-1", "s", ask, now);
    t += BREAKDOWN_TTL_MS - 1;
    await cachedBreakdownLines("co-1", "s", ask, now);
    expect(ask).toHaveBeenCalledTimes(1);
    t += 1;
    await cachedBreakdownLines("co-1", "s", ask, now);
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it("a caller changing the returned map does not change what is kept", async () => {
    const ask = vi.fn(async () => lines("kept"));
    (await cachedBreakdownLines("co-1", "s", ask))?.set("Tone", "changed");
    expect((await cachedBreakdownLines("co-1", "s", ask))?.get("Tone")).toBe("kept");
  });

  it("holds at most the bound, dropping the least recently used", async () => {
    const ask = vi.fn(async () => lines("x"));
    for (let i = 0; i < BREAKDOWN_CACHE_MAX; i++) await cachedBreakdownLines("co", `s${i}`, ask);
    await cachedBreakdownLines("co", "s0", ask); // s0 used again, so s1 is now the oldest
    await cachedBreakdownLines("co", "new", ask);
    const calls = ask.mock.calls.length;
    await cachedBreakdownLines("co", "s0", ask);
    expect(ask.mock.calls.length).toBe(calls);
    await cachedBreakdownLines("co", "s1", ask);
    expect(ask.mock.calls.length).toBe(calls + 1);
  });
});
