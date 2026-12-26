import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * runCallBriefOnce (sweep 2026-12-26): the post-call generation's brief, under the run claim Prepare it now takes. Pinned:
 * the key and the window; a run a press holds is skipped when the transcript has not changed (skipIfHeld) and run anyway
 * when it has; a won claim is given back after the run, whatever it found.
 */
vi.mock("server-only", () => ({}));
vi.mock("@/lib/claude", () => ({ callBriefCoach: vi.fn() }));
vi.mock("@/lib/care/toolPrompts", () => ({ CONVERSATION_IS_DATA: "" }));
const st = vi.hoisted(() => ({ reads: 0, claims: [] as Array<{ key: string; staleMs: number }>, held: false, released: 0 }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => {
      st.reads++;
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq"]) q[m] = () => q;
      // No such call: runCallBrief stops after this read, before any AI.
      q.maybeSingle = async () => ({ data: null, error: null });
      return q;
    },
  }),
}));
vi.mock("@/lib/api/aiRunClaim", () => ({
  aiRunStaleMs: (s: number) => (s + 60) * 1000,
  claimServerRun: vi.fn(async (a: { key: string; staleMs: number }) => {
    st.claims.push({ key: a.key, staleMs: a.staleMs });
    return st.held ? null : async () => void st.released++;
  }),
}));

import { runCallBriefOnce } from "../callBrief";

beforeEach(() => {
  st.reads = 0;
  st.claims = [];
  st.held = false;
  st.released = 0;
});

describe("runCallBriefOnce", () => {
  it("claims call_brief:<call> with the post-call window, runs, and gives the claim back", async () => {
    expect(await runCallBriefOnce("s1", "co1", false)).toBeNull();
    expect(st.claims).toEqual([{ key: "call_brief:s1", staleMs: 360_000 }]);
    expect(st.reads).toBe(1);
    expect(st.released).toBe(1);
  });
  it("a run a press holds is skipped when the transcript has not changed: nothing read, nothing paid", async () => {
    st.held = true;
    expect(await runCallBriefOnce("s1", "co1", true)).toBeNull();
    expect(st.reads).toBe(0);
  });
  it("a run a press holds is run anyway when the transcript changed (the press read the old words)", async () => {
    st.held = true;
    await runCallBriefOnce("s1", "co1", false);
    expect(st.reads).toBe(1);
    expect(st.released).toBe(0);
  });
});
