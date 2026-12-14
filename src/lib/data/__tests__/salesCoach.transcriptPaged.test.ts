import { describe, it, expect, vi } from "vitest";

/**
 * A call past 1000 lines (review 2026-12-14): the transcript read used to stop at the first page, so a long call was
 * reviewed, scored, downloaded and shown from its first 1000 lines. Both helpers now page by seq then id.
 */
const row = (i: number) => ({ id: `seg-${i}`, session_id: "s1", seq: i, speaker: i % 2 ? "customer" : "agent", text: `line ${i}` });
const ALL = Array.from({ length: 1205 }, (_, i) => row(i));

function client() {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "order"]) q[m] = () => q;
  q.range = (from: number, to: number) => Promise.resolve({ data: ALL.slice(from, to + 1), error: null });
  return { from: () => q };
}
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => client()) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn(() => client()) }));

import { getSessionTranscript, getSessionTranscriptAdmin } from "../salesCoach";

describe("session transcript reads page past 1000 lines", () => {
  it("the caller-scoped read returns every line", async () => {
    const segs = await getSessionTranscript("s1");
    expect(segs).toHaveLength(1205);
    expect(segs[1204]?.text).toBe("line 1204");
  });
  it("the service-role read returns every line", async () => {
    expect(await getSessionTranscriptAdmin("s1")).toHaveLength(1205);
  });
});
