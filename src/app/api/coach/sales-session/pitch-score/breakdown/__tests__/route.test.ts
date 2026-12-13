import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * The breakdown route: the caller's own scores by default; ?module=remote_sales reads phone and video calls (the
 * Coaching Profile, 2026-12-13) and nothing else changes; sold and with-outcome counts come from the same pitches.
 */
const read = vi.hoisted(() => ({ args: [] as unknown[], result: null as unknown }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => ({ auth: { getUser: async () => ({ data: { user: { id: "rep1" } } }) } }) }));
vi.mock("@/lib/coach/pitchScore/readPitchPeriod", () => ({ readPitchPeriod: vi.fn(async (args: unknown) => (read.args.push(args), read.result)) }));
vi.mock("@/lib/coach/pitchScore/aggregate", () => ({ aggregatePitches: () => ({ counted: 3 }) }));

import { GET } from "../route";

const get = (qs: string) => GET(Object.assign(new Request(`http://x/api?${qs}`), { nextUrl: new URL(`http://x/api?${qs}`) }) as never);

beforeEach(() => {
  read.args = [];
  read.result = { pitches: [{ outcome: "sold" }, { outcome: "no_sale" }, {}, { outcome: "sold" }], skippedPreVerdict: 0, capped: false };
});

describe("pitch-score breakdown", () => {
  it("defaults to the caller's own in-person scores", async () => {
    await get("period=week");
    expect(read.args[0]).toMatchObject({ repId: "rep1" });
    expect(read.args[0]).not.toHaveProperty("module");
  });
  it("module=remote_sales reads phone and video calls; sold and with-outcome are counted", async () => {
    const j = await (await get("period=month&module=remote_sales")).json();
    expect(read.args[0]).toMatchObject({ repId: "rep1", module: "remote_sales" });
    expect(j.outcomes).toEqual({ sold: 2, withOutcome: 3 });
  });
  it("an unknown module is ignored, never passed on", async () => {
    await get("module=everything");
    expect(read.args[0]).not.toHaveProperty("module");
  });
});
