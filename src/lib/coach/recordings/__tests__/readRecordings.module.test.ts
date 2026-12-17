import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

import { readPitchRecordings } from "../readRecordings";

/** Remote Sales' rep metrics board (2026-12-18) lists a rep's phone and video calls; Sales Coach stays in-person. */
function db(seen: unknown[]) {
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "eq", "is", "or", "order", "limit", "range"]) chain[m] = () => chain;
  chain.in = (col: string, v: unknown) => (col === "channel" && seen.push(v), chain);
  chain.then = (res: (v: unknown) => unknown) => res({ data: [], error: null, count: 0 });
  return { from: () => chain } as never;
}

describe("readPitchRecordings: which calls", () => {
  it("in-person by default", async () => {
    const seen: unknown[] = [];
    await readPitchRecordings({ repId: "r" }, db(seen));
    expect(seen).toEqual([["in_person"]]);
  });
  it("phone and video for Remote Sales", async () => {
    const seen: unknown[] = [];
    await readPitchRecordings({ repId: "r", module: "remote_sales" }, db(seen));
    expect([...(seen[0] as string[])].sort()).toEqual(["phone", "video"]);
  });
});
